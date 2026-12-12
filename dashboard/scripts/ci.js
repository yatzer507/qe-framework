/**
 * Pasos del workflow .github/workflows/dashboard.yml (GitHub Actions).
 *   node dashboard/scripts/ci.js plan              -> escribe type y engines en GITHUB_OUTPUT
 *   node dashboard/scripts/ci.js run               -> ejecuta Playwright o k6 y guarda el código de salida
 *   node dashboard/scripts/ci.js publish <sitio>   -> copia la página, los reportes y actualiza el historial
 * Los valores del formulario llegan como variables de entorno (INPUT_*), nunca interpolados en el shell.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalizeRequest, playwrightArgs, k6Args, enginesFor, findSuite } from '../public/js/catalog.js';
import { summarizePlaywright, summarizeK6, readJson } from '../lib/summarize.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC_DIR = path.join(ROOT, 'dashboard', 'public');
const STATE_FILE = path.join(ROOT, 'reports', 'dashboard-state.json');
const MAX_HISTORY = 200;
/** Ejecuciones que conservan sus reportes en gh-pages (las más viejas quedan solo en el historial). */
const KEEP_REPORTS = 30;

const req = normalizeRequest({
  suite: process.env.INPUT_SUITE,
  env: process.env.INPUT_TEST_ENV,
  browser: process.env.INPUT_BROWSER,
  grep: process.env.INPUT_GREP,
  k6Scenario: process.env.INPUT_K6_SCENARIO,
  apiBaseUrl: process.env.INPUT_API_BASE_URL,
});
const suite = findSuite(req.suite);

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  console.log(`${name}=${value}`);
}

function plan() {
  output('type', suite.type);
  output('engines', enginesFor(req).join(' '));
}

function run() {
  const startedAt = new Date().toISOString();
  let result;
  if (suite.type === 'k6') {
    result = spawnSync('k6', k6Args(req, 'k6/results'), { cwd: ROOT, stdio: 'inherit' });
  } else {
    const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
    result = spawnSync(process.execPath, [cli, ...playwrightArgs(req)], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, TEST_ENV: req.env },
    });
  }
  const code = result.status ?? 1;
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), code }));
  // El código de salida se aplica al final del workflow, después de publicar
  output('exit_code', code);
}

function copyIfExists(from, to) {
  if (!fs.existsSync(from)) return false;
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  return true;
}

function publish(siteDir) {
  const site = path.resolve(siteDir);
  const runId = process.env.GITHUB_RUN_ID || `manual-${Date.now()}`;
  const repo = process.env.GITHUB_REPOSITORY || '';
  const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const state = readJson(STATE_FILE) || {};

  // 1) La aplicación (siempre la versión de esta rama)
  for (const entry of fs.readdirSync(PUBLIC_DIR)) {
    copyIfExists(path.join(PUBLIC_DIR, entry), path.join(site, entry));
  }
  fs.writeFileSync(path.join(site, '.nojekyll'), '');
  fs.mkdirSync(path.join(site, 'data'), { recursive: true });
  fs.writeFileSync(
    path.join(site, 'data', 'config.json'),
    JSON.stringify({ repo, workflow: 'dashboard.yml', ref: process.env.GITHUB_REF_NAME || 'main' }, null, 2),
  );

  // 2) Reportes de esta ejecución
  const runDir = path.join(site, 'runs', String(runId));
  fs.mkdirSync(runDir, { recursive: true });
  const links = { actions: `${server}/${repo}/actions/runs/${runId}` };
  let summary;
  if (suite.type === 'k6') {
    summary = summarizeK6(readJson(path.join(ROOT, 'k6/results', `${req.k6Scenario}.json`)), req.k6Scenario);
    if (copyIfExists(path.join(ROOT, 'k6/results', `${req.k6Scenario}.html`), path.join(runDir, 'k6.html'))) {
      links.k6 = `runs/${runId}/k6.html`;
    }
  } else {
    summary = summarizePlaywright(readJson(path.join(ROOT, 'reports/json/results.json')));
    if (copyIfExists(path.join(ROOT, 'reports/html'), path.join(runDir, 'html')))
      links.html = `runs/${runId}/html/index.html`;
    if (copyIfExists(path.join(ROOT, 'reports/allure'), path.join(runDir, 'allure'))) {
      links.allure = `runs/${runId}/allure/index.html`;
    }
  }

  const record = {
    id: String(runId),
    source: 'github',
    ...req,
    ...(summary || {}),
    status: summary ? summary.status : 'error',
    message: summary ? undefined : 'La ejecución no generó resultados (revisa el log en Actions)',
    startedAt: state.startedAt,
    finishedAt: state.finishedAt || new Date().toISOString(),
    actor: process.env.GITHUB_ACTOR,
    sha: (process.env.GITHUB_SHA || '').slice(0, 7),
    links,
  };
  if (!record.durationMs && record.startedAt)
    record.durationMs = Date.parse(record.finishedAt) - Date.parse(record.startedAt);

  // 3) Historial: se reemplaza si ya existía (reintento de publicación) y se recorta
  const historyFile = path.join(site, 'data', 'history.json');
  let history = (readJson(historyFile) || []).filter((r) => r.id !== record.id);
  history.unshift(record);
  history.sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)));
  history = history.slice(0, MAX_HISTORY);

  const keep = new Set(history.slice(0, KEEP_REPORTS).map((r) => r.id));
  const runsRoot = path.join(site, 'runs');
  for (const dir of fs.readdirSync(runsRoot)) {
    if (!keep.has(dir)) fs.rmSync(path.join(runsRoot, dir), { recursive: true, force: true });
  }
  for (const r of history) {
    if (!keep.has(r.id)) r.links = { actions: r.links?.actions };
  }
  fs.writeFileSync(historyFile, JSON.stringify(history, null, 2));
  console.log(`Publicada la ejecución ${runId}: ${record.status}`);
}

const [command, arg] = process.argv.slice(2);
if (command === 'plan') plan();
else if (command === 'run') run();
else if (command === 'publish') publish(arg || 'site');
else {
  console.error('Uso: node dashboard/scripts/ci.js plan | run | publish <carpeta>');
  process.exit(2);
}
