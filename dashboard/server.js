/**
 * Servidor local del dashboard: sirve la página y ejecuta el framework en esta máquina.
 *   npm run dashboard          -> http://localhost:4173
 * Solo escucha en 127.0.0.1. Sin dependencias: usa los módulos de Node.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalizeRequest, playwrightArgs, k6Args, findSuite } from './public/js/catalog.js';
import { summarizePlaywright, summarizeK6, readJson, stripAnsi } from './lib/summarize.js';
import { isAllowedSourcePath } from './public/js/code-model.js';
import { teamList } from './lib/teams.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC_DIR = path.join(HERE, 'public');
const DATA_DIR = path.resolve(ROOT, process.env.DASHBOARD_DATA_DIR || 'dashboard-data');
const RUNS_DIR = path.join(DATA_DIR, 'runs');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
// Vista "Historias de Jira": lee la cobertura que deja `npm run coverage` / `npm run results` en el repo de pruebas
const QA_REPO_DIR = path.resolve(ROOT, process.env.QA_REPO_DIR || '../qalidai-tests');
const QA_DATA_DIR = path.join(QA_REPO_DIR, 'reports', 'coverage');
const PORT = Number(process.env.DASHBOARD_PORT || process.env.PORT || 4173);
const HOST = '127.0.0.1';
const MAX_HISTORY = 200;
const MAX_LOG_BYTES = 5 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webm': 'video/webm',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

fs.mkdirSync(RUNS_DIR, { recursive: true });

// ---------------------------------------------------------------- historial

let history = loadHistory();

function loadHistory() {
  const list = readJson(HISTORY_FILE) || [];
  // Una ejecución que quedó "running" es de un servidor que se detuvo a la mitad
  for (const run of list) {
    if (run.status === 'running') {
      run.status = 'error';
      run.message = 'El servidor del dashboard se detuvo durante la ejecución';
    }
  }
  return list;
}

function saveHistory() {
  history = history.slice(0, MAX_HISTORY);
  const tmp = `${HISTORY_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(history, null, 2));
  fs.renameSync(tmp, HISTORY_FILE);
}

// ---------------------------------------------------------------- ejecuciones

/** Ejecución en curso: { run, child, log: string[], logBytes, clients: Set<res>, cancelled } */
let current = null;

function binOf(pkg, name) {
  // Se lee directo de node_modules: algunos paquetes (allure) no exportan package.json
  const pkgJson = path.join(ROOT, 'node_modules', ...pkg.split('/'), 'package.json');
  if (!fs.existsSync(pkgJson)) throw new Error(`Falta el paquete ${pkg}: ejecuta npm install`);
  const { bin } = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
  const rel = typeof bin === 'string' ? bin : bin[name];
  return path.join(path.dirname(pkgJson), rel);
}

const k6Available = () => spawnSync('k6', ['version'], { stdio: 'ignore' }).status === 0;

function newRunId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function emit(event, data) {
  for (const res of current?.clients || []) sse(res, event, data);
}

function appendLog(chunk) {
  const text = stripAnsi(chunk.toString());
  if (current.logBytes < MAX_LOG_BYTES) {
    current.log.push(text);
    current.logBytes += text.length;
  }
  emit('log', text);
}

function runProcess(cmd, args, env, display = `${cmd} ${args.join(' ')}`) {
  return new Promise((resolve) => {
    appendLog(`$ ${display}\n`);
    const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env, FORCE_COLOR: '0' } });
    current.child = child;
    child.stdout.on('data', appendLog);
    child.stderr.on('data', appendLog);
    child.on('error', (err) => {
      appendLog(
        `\n${err.code === 'ENOENT' ? `No se encontró "${cmd}". ¿Está instalado y en el PATH?` : err.message}\n`,
      );
      resolve(-1);
    });
    child.on('close', (code) => resolve(code ?? -1));
  });
}

function rm(p) {
  fs.rmSync(path.join(ROOT, p), { recursive: true, force: true });
}

async function startRun(input) {
  const req = normalizeRequest(input);
  const suite = findSuite(req.suite);
  const id = newRunId();
  const runDir = path.join(RUNS_DIR, id);
  fs.mkdirSync(runDir, { recursive: true });

  const run = {
    id,
    source: 'local',
    ...req,
    status: 'running',
    startedAt: new Date().toISOString(),
    links: {},
  };
  history.unshift(run);
  saveHistory();
  current = { run, child: null, log: [], logBytes: 0, clients: new Set(), cancelled: false };

  // Corre en segundo plano; la respuesta HTTP vuelve de inmediato
  // eslint-disable-next-line sonarjs/cognitive-complexity -- deuda técnica (docs/CALIDAD.md) (dividir en handlers por ruta)
  (async () => {
    let summary = null;
    try {
      if (suite.type === 'k6') {
        const rel = path.relative(ROOT, path.join(runDir, 'k6')).split(path.sep).join('/');
        fs.mkdirSync(path.join(runDir, 'k6'), { recursive: true });
        const code = await runProcess('k6', k6Args(req, rel), {});
        summary = summarizeK6(readJson(path.join(runDir, 'k6', `${req.k6Scenario}.json`)), req.k6Scenario);
        if (fs.existsSync(path.join(runDir, 'k6', `${req.k6Scenario}.html`))) {
          run.links.k6 = `runs/${id}/k6/${req.k6Scenario}.html`;
        }
        if (!summary) run.message = code === -1 ? 'k6 no se pudo ejecutar' : 'k6 terminó sin generar resumen';
      } else {
        // Resultados limpios para que el reporte sea solo de esta ejecución
        rm('allure-results');
        rm('reports/json');
        rm('reports/html');
        const code = await runProcess(
          process.execPath,
          [binOf('@playwright/test', 'playwright'), ...playwrightArgs(req)],
          {
            TEST_ENV: req.env,
          },
        );
        summary = summarizePlaywright(readJson(path.join(ROOT, 'reports/json/results.json')));
        if (!summary) run.message = `Playwright terminó con código ${code} sin generar resultados`;

        if (fs.existsSync(path.join(ROOT, 'reports/html/index.html'))) {
          fs.cpSync(path.join(ROOT, 'reports/html'), path.join(runDir, 'html'), { recursive: true });
          run.links.html = `runs/${id}/html/index.html`;
        }
        if (!current.cancelled && fs.existsSync(path.join(ROOT, 'allure-results'))) {
          appendLog('\nGenerando reporte Allure...\n');
          const out = path.join(runDir, 'allure');
          const allureCode = await runProcess(
            process.execPath,
            [binOf('allure', 'allure'), 'generate', 'allure-results', '-o', out, '--clean'],
            {},
            'npx allure generate allure-results',
          );
          if (allureCode === 0 && fs.existsSync(path.join(out, 'index.html'))) {
            run.links.allure = `runs/${id}/allure/index.html`;
          }
        }
      }
    } catch (err) {
      appendLog(`\nError del dashboard: ${err.message}\n`);
      run.message = err.message;
    }

    Object.assign(run, summary || {});
    run.status = current.cancelled ? 'cancelled' : summary ? summary.status : 'error';
    run.finishedAt = new Date().toISOString();
    run.durationMs ||= Date.parse(run.finishedAt) - Date.parse(run.startedAt);
    fs.writeFileSync(path.join(runDir, 'log.txt'), current.log.join(''));
    run.links.log = `runs/${id}/log.txt`;
    saveHistory();
    emit('end', run);
    for (const res of current.clients) res.end();
    current = null;
  })();

  return run;
}

// ---------------------------------------------------------------- HTTP

function sse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 10_000) reject(new Error('Petición demasiado grande'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('JSON no válido'));
      }
    });
  });
}

/** Solo se aceptan peticiones dirigidas a este servidor local (evita DNS rebinding y CSRF). */
function isTrusted(req) {
  const allowedHosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  if (!allowedHosts.includes(req.headers.host)) return false;
  if (req.method === 'GET') return true;
  const origin = req.headers.origin;
  if (origin && !allowedHosts.map((h) => `http://${h}`).includes(origin)) return false;
  return (req.headers['content-type'] || '').startsWith('application/json');
}

/** Archivos del repo de pruebas que el explorador puede mostrar (mismas reglas que el Worker). */
function qaTree() {
  const files = [];
  const walk = (rel) => {
    const abs = path.join(QA_REPO_DIR, rel);
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') walk(p);
      else if (e.isFile() && isAllowedSourcePath(p))
        files.push({ path: p, size: fs.statSync(path.join(abs, e.name)).size });
    }
  };
  for (const dir of ['features', 'src', 'perf', 'requirements']) walk(dir);
  return { repo: null, ref: 'local', files };
}

/** Evidencia local: solo archivos dentro de test-results/ o reports/ del repo de pruebas. */
function serveEvidence(res, absPath) {
  const file = path.resolve(String(absPath || ''));
  const allowed = ['test-results', 'reports'].map((d) => path.join(QA_REPO_DIR, d) + path.sep);
  if (!allowed.some((dir) => file.startsWith(dir)) || !fs.existsSync(file)) {
    return json(res, 404, { error: 'No encontrado' });
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    ...(ext === '.zip' ? { 'Access-Control-Allow-Origin': 'https://trace.playwright.dev' } : {}),
  });
  fs.createReadStream(file).pipe(res);
}

function serveStatic(res, baseDir, relPath) {
  const file = path.resolve(baseDir, `.${path.posix.normalize(`/${relPath}`)}`);
  if (!file.startsWith(baseDir + path.sep) && file !== baseDir) return json(res, 403, { error: 'Prohibido' });
  let target = file;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
  if (!fs.existsSync(target)) return json(res, 404, { error: 'No encontrado' });
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(target).pipe(res);
}

/* eslint-disable complexity, sonarjs/cognitive-complexity, max-depth -- deuda técnica (docs/CALIDAD.md) (dividir en handlers por ruta) */
const server = http.createServer(async (req, res) => {
  try {
    if (!isTrusted(req)) return json(res, 403, { error: 'Origen no permitido' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    const parts = url.pathname.split('/').filter(Boolean);

    if (parts[0] === 'api') {
      if (req.method === 'GET' && url.pathname === '/api/config') {
        return json(res, 200, { mode: 'local', running: current?.run.id || null, k6: k6Available() });
      }
      if (req.method === 'GET' && url.pathname === '/api/runs') return json(res, 200, history);
      if (req.method === 'GET' && url.pathname === '/api/teams') {
        return json(res, 200, { teams: teamList() });
      }
      if (req.method === 'GET' && url.pathname === '/api/qa/config') {
        return json(res, 200, {
          repo: null,
          canRun: false,
          reason: `En modo local ejecuta las pruebas en ${QA_REPO_DIR} (npm test && npm run results); esta vista lee sus reportes. Para lanzarlas desde aquí usa el dashboard de Cloudflare.`,
        });
      }
      if (req.method === 'GET' && url.pathname === '/api/qa/tree') return json(res, 200, qaTree());
      if (req.method === 'GET' && url.pathname === '/api/qa/source') {
        const rel = url.searchParams.get('path');
        if (!isAllowedSourcePath(rel)) return json(res, 400, { error: 'Ruta no permitida' });
        const file = path.join(QA_REPO_DIR, rel);
        if (!fs.existsSync(file)) return json(res, 404, { error: 'No encontrado' });
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
        return fs.createReadStream(file).pipe(res);
      }
      if (req.method === 'GET' && url.pathname === '/api/qa/file') {
        return serveEvidence(res, url.searchParams.get('path'));
      }
      if (req.method === 'GET' && url.pathname === '/api/live') {
        return json(res, 200, {
          repo: null,
          runs: [],
          unsupported:
            'En modo local las ejecuciones del framework se siguen en vivo desde la vista Framework. El CI en vivo está en el dashboard de Cloudflare.',
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/runs') {
        if (current)
          return json(res, 409, { error: 'Ya hay una ejecución en curso', running: current.run.id });
        try {
          return json(res, 201, await startRun(await readBody(req)));
        } catch (err) {
          return json(res, 400, { error: err.message });
        }
      }
      const [, , id, action] = parts;
      if (parts[1] === 'runs' && id && action === 'stream' && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
        });
        if (current && current.run.id === id) {
          sse(res, 'log', current.log.join(''));
          current.clients.add(res);
          req.on('close', () => current?.clients.delete(res));
        } else {
          const logFile = path.join(RUNS_DIR, path.basename(id), 'log.txt');
          if (fs.existsSync(logFile)) sse(res, 'log', fs.readFileSync(logFile, 'utf8'));
          sse(res, 'end', history.find((r) => r.id === id) || null);
          res.end();
        }
        return;
      }
      if (parts[1] === 'runs' && id && action === 'cancel' && req.method === 'POST') {
        if (!current || current.run.id !== id)
          return json(res, 404, { error: 'Esa ejecución no está en curso' });
        current.cancelled = true;
        current.child?.kill();
        appendLog('\nEjecución cancelada desde el dashboard.\n');
        return json(res, 202, { ok: true });
      }
      if (parts[1] === 'runs' && id && !action && req.method === 'DELETE') {
        if (current?.run.id === id)
          return json(res, 409, { error: 'No se puede borrar una ejecución en curso' });
        history = history.filter((r) => r.id !== id);
        saveHistory();
        fs.rmSync(path.join(RUNS_DIR, path.basename(id)), { recursive: true, force: true });
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Ruta no encontrada' });
    }

    if (req.method !== 'GET') return json(res, 405, { error: 'Método no permitido' });
    if (parts[0] === 'runs') return serveStatic(res, RUNS_DIR, parts.slice(1).join('/'));
    if (parts[0] === 'data') return json(res, 404, { error: 'No encontrado' });
    if (parts[0] === 'qa' && parts[1] === 'jira.json')
      return serveStatic(res, path.join(QA_REPO_DIR, 'reports', 'jira'), 'jira.json');
    // Flujo del agente (npm run flujo:generar en el repo de pruebas): vista "Flujo QA".
    if (parts[0] === 'qa' && /^flujo\.(?:html|json)$/.test(parts[1] || ''))
      return serveStatic(res, path.join(QA_REPO_DIR, 'reports', 'flujo'), parts[1]);
    if (parts[0] === 'qa') return serveStatic(res, QA_DATA_DIR, parts.slice(1).join('/'));
    return serveStatic(res, PUBLIC_DIR, parts.join('/'));
  } catch (err) {
    if (!res.headersSent) json(res, 500, { error: err.message });
    else res.end();
  }
});
/* eslint-enable complexity, sonarjs/cognitive-complexity, max-depth */

server.listen(PORT, HOST, () => {
  console.log(`Dashboard QA en http://localhost:${PORT}`);
  console.log(`Historial y reportes en ${path.relative(ROOT, DATA_DIR) || '.'}${path.sep}`);
});
