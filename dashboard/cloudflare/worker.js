/**
 * Worker de Cloudflare del dashboard.
 *  - Sirve la página (dashboard/public) como assets estáticos.
 *  - /api/*  lanza ejecuciones en GitHub Actions con un token que vive SOLO aquí (secret GITHUB_TOKEN).
 *  - /data/* y /runs/*  sirven el historial y los reportes desde la rama de datos del repo.
 *
 *  - /api/qa/* y /qa/*  hacen lo mismo para el repo de pruebas generado desde Jira (TESTS_REPO).
 *  - /api/qa/tree y /api/qa/source  leen los .feature, pasos y page objects de ese repo (solo carpetas permitidas).
 *  - /api/live y /api/live/log  muestran las ejecuciones de GitHub Actions en curso (jobs y pasos) y el log de cada job.
 *
 * Variables (wrangler.jsonc): GITHUB_REPO, WORKFLOW, WORKFLOW_REF, DATA_BRANCH,
 *   TESTS_REPO, TESTS_WORKFLOW, TESTS_GENERATE_WORKFLOW
 * Secrets: GITHUB_TOKEN (Actions: read/write), DASHBOARD_PASSWORD (opcional, clave para lanzar)
 */
import { normalizeRequest, findSuite, K6_SCENARIOS } from '../public/js/catalog.js';
import { normalizeQaRun, normalizeGenerate } from '../public/js/qa-catalog.js';
import { isAllowedSourcePath } from '../public/js/code-model.js';
import { can, visibleTeams } from '../public/js/access.js';
import { authEnabled, currentUser, handleAccess, requirePermission, storeFor } from './auth.js';
import { teamList } from '../lib/teams.js';

const API = 'https://api.github.com';
const TRACE_VIEWER = 'https://trace.playwright.dev';
const MIME = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webm: 'video/webm',
  zip: 'application/zip',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (authEnabled(env)) {
        const access = await handleAccess(request, env, url);
        if (access) return access;
      }
      if (url.pathname.startsWith('/api/') || /^\/(data|runs|qa)\//.test(url.pathname)) {
        const gate = await gateAccess(request, env, url);
        if (gate instanceof Response) return gate;
        env = gate;
      }
      if (url.pathname.startsWith('/api/')) return await api(request, env, url);
      if (url.pathname.startsWith('/qa/')) {
        if (request.method !== 'GET' && request.method !== 'HEAD')
          return json(405, { error: 'Método no permitido' });
        if (!env.TESTS_REPO) return json(404, { error: 'Sin repo de pruebas configurado' });
        return await fromDataBranch(env, url.pathname, undefined, env.TESTS_REPO);
      }
      if (url.pathname.startsWith('/data/') || url.pathname.startsWith('/runs/')) {
        if (request.method !== 'GET' && request.method !== 'HEAD')
          return json(405, { error: 'Método no permitido' });
        return await fromDataBranch(env, url.pathname);
      }
      return env.ASSETS.fetch(request);
    } catch (err) {
      return json(500, { error: err.message || 'Error inesperado' });
    }
  },
};

// ---------------------------------------------------------------- acceso (usuarios, roles y equipos)

const GET_RULES = [
  [/^\/api\/qa\/(tree|source)$/, 'ver.codigo'],
  [/^\/api\/live\/log$/, 'ver.codigo'],
  [/^\/(api\/(runs|live|qa\/config|teams)|data|runs|qa)(\/|$)/, 'ver.metricas'],
];
const POST_RULES = {
  '/api/runs': 'lanzar.ejecucion',
  '/api/qa/runs': 'lanzar.ejecucion',
  '/api/qa/generate': 'lanzar.generacion',
};

/**
 * Con control de acceso activo (D1 + SESSION_SECRET) exige sesión y permiso en cada ruta de datos y de lanzamiento,
 * y limita las rutas del repo de pruebas al equipo pedido (?team= o campo team). Devuelve el env que deben usar
 * los handlers (con el repo del equipo) o una Response de error.
 * Sin control de acceso (modo local o sin D1) todo sigue como antes.
 */
async function gateAccess(request, env, url) {
  const path = url.pathname;
  if (path === '/api/config') return env;
  const teams = teamList();
  if (!authEnabled(env)) {
    if (path === '/api/teams') return json(200, { teams, user: null });
    return env;
  }
  const user = await currentUser(request, env);
  const rule = request.method === 'POST' ? POST_RULES[path] : GET_RULES.find(([re]) => re.test(path))?.[1];
  if (!rule)
    return request.method === 'GET' || request.method === 'HEAD'
      ? requirePermission(user, 'ver.metricas') || env
      : json(404, { error: 'Ruta no encontrada' });
  const denied = requirePermission(user, rule);
  if (denied) return denied;
  if (path === '/api/teams') return json(200, { teams: visibleTeams(user, teams) });
  const team = isTeamScoped(url) ? await teamOf(request, url, user, teams) : null;
  if (!team)
    return isTeamScoped(url)
      ? json(404, { error: 'Equipo no encontrado' })
      : audited(env, user, request, path, env);
  if (!can(user, rule, team.id)) return json(403, { error: 'No tienes acceso a este equipo' });
  if (!team.testsRepo)
    return json(404, { error: 'Este equipo aún no tiene repositorio de pruebas (datos de muestra)' });
  return audited(env, user, request, path, { ...env, TESTS_REPO: team.testsRepo });
}

/** Rutas del repo de pruebas de un equipo. Lo en vivo también lo es, salvo lo del framework base (repo=framework). */
function isTeamScoped(url) {
  if (url.pathname.startsWith('/api/live')) return url.searchParams.get('repo') !== 'framework';
  return url.pathname.startsWith('/qa/') || url.pathname.startsWith('/api/qa/');
}

/** Equipo pedido (?team= o campo team del cuerpo); sin pedirlo, el primero de la persona que tenga repo. */
async function teamOf(request, url, user, teams) {
  const readTeam = async () => {
    const body = await request
      .clone()
      .json()
      .catch(() => ({}));
    return body?.team;
  };
  const wanted = url.searchParams.get('team') || (request.method === 'POST' ? await readTeam() : null);
  return wanted ? teams.find((t) => t.id === wanted) : visibleTeams(user, teams).find((t) => t.testsRepo);
}

async function audited(env, user, request, path, next) {
  if (request.method === 'POST') {
    await storeFor(env).log({
      actor: user.username,
      action: 'lanzar',
      target: path,
      detail: next.TESTS_REPO || '',
    });
  }
  return next;
}

// ---------------------------------------------------------------- API

/** Controles comunes de las rutas que lanzan trabajo: origen, JSON, clave del dashboard y token. */
async function guard(request, env, url) {
  // Solo peticiones de la propia página (evita CSRF desde otros sitios)
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json(403, { error: 'Origen no permitido' });
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) {
    return json(415, { error: 'Se esperaba JSON' });
  }
  if (
    !authEnabled(env) &&
    env.DASHBOARD_PASSWORD &&
    !(await safeEqual(request.headers.get('X-Dashboard-Key') || '', env.DASHBOARD_PASSWORD))
  ) {
    return json(401, { error: 'Clave del dashboard incorrecta' });
  }
  if (!env.GITHUB_TOKEN) return json(503, { error: 'Falta el secret GITHUB_TOKEN en el Worker' });
  return null;
}

// eslint-disable-next-line complexity, sonarjs/cognitive-complexity -- deuda técnica registrada en docs/CALIDAD.md (dividir en handlers por ruta)
async function api(request, env, url) {
  const route = `${request.method} ${url.pathname}`;
  if (route === 'GET /api/config') {
    return json(200, {
      mode: 'cloudflare',
      repo: env.GITHUB_REPO,
      protected: !authEnabled(env) && !!env.DASHBOARD_PASSWORD,
      auth: authEnabled(env),
      canRun: !!env.GITHUB_TOKEN,
    });
  }
  if (route === 'GET /api/runs') return json(200, await listRuns(env));
  if (route === 'GET /api/qa/tree') return qaTree(env);
  if (route === 'GET /api/qa/source') return qaSource(env, url.searchParams.get('path'));
  if (route === 'GET /api/live') return live(env, url.searchParams);
  if (route === 'GET /api/live/log') return jobLog(env, url.searchParams);
  if (route === 'GET /api/qa/config') {
    return json(200, {
      repo: env.TESTS_REPO || null,
      canRun: !!(env.TESTS_REPO && env.GITHUB_TOKEN),
      reason: !env.TESTS_REPO
        ? 'Falta la variable TESTS_REPO en el Worker'
        : !env.GITHUB_TOKEN
          ? 'Falta el secret GITHUB_TOKEN en el Worker'
          : '',
    });
  }
  if (request.method === 'POST' && url.pathname.startsWith('/api/')) {
    const denied = await guard(request, env, url);
    if (denied) return denied;
  }
  if (route === 'POST /api/qa/runs' || route === 'POST /api/qa/generate') {
    if (!env.TESTS_REPO) return json(503, { error: 'Falta la variable TESTS_REPO en el Worker' });
    let req;
    try {
      req = route.endsWith('/runs')
        ? normalizeQaRun(await request.json())
        : normalizeGenerate(await request.json());
    } catch (err) {
      return json(400, { error: err.message });
    }
    const isRun = route.endsWith('/runs');
    const workflow = isRun
      ? env.TESTS_WORKFLOW || 'ci.yml'
      : env.TESTS_GENERATE_WORKFLOW || 'generate-from-jira.yml';
    const inputs = isRun
      ? {
          test_env: req.env,
          projects: req.projects,
          grep: req.grep,
          base_url: req.baseUrl,
          api_base_url: '',
          perf_profile: 'ci',
          publish_jira: true,
        }
      : { issue_keys: req.keys, test_types: req.types, phase: req.phase, test_env: req.env };
    const data = await gh(env, 'POST', `/repos/${env.TESTS_REPO}/actions/workflows/${workflow}/dispatches`, {
      ref: 'main',
      inputs,
      return_run_details: true,
    });
    return json(201, {
      url: data.html_url || `https://github.com/${env.TESTS_REPO}/actions/workflows/${workflow}`,
      ...req,
    });
  }
  if (route === 'POST /api/runs') {
    let req;
    try {
      req = normalizeRequest(await request.json());
      const scenario = K6_SCENARIOS.find((s) => s.id === req.k6Scenario);
      if (findSuite(req.suite).type === 'k6' && scenario?.heavy && !req.apiBaseUrl) {
        throw new Error('Los escenarios pesados necesitan la URL de tu propia API');
      }
    } catch (err) {
      return json(400, { error: err.message });
    }
    return json(201, await dispatch(env, req));
  }
  return json(404, { error: 'Ruta no encontrada' });
}

async function gh(env, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'qe-dashboard-worker',
      ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return {};
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint =
      res.status === 401
        ? 'El GITHUB_TOKEN del Worker no es válido o expiró'
        : res.status === 403 || res.status === 404
          ? 'El GITHUB_TOKEN del Worker no tiene permiso de Actions (lectura y escritura) sobre el repositorio'
          : '';
    throw new Error([data.message || `Error ${res.status} de GitHub`, hint].filter(Boolean).join('. '));
  }
  return data;
}

async function dispatch(env, req) {
  const data = await gh(
    env,
    'POST',
    `/repos/${env.GITHUB_REPO}/actions/workflows/${env.WORKFLOW}/dispatches`,
    {
      ref: env.WORKFLOW_REF || 'main',
      inputs: {
        suite: req.suite,
        browser: req.browser,
        test_env: req.env,
        grep: req.grep || '',
        k6_scenario: req.k6Scenario || 'smoke',
        api_base_url: req.apiBaseUrl || '',
      },
      return_run_details: true,
    },
  );
  return {
    id: data.workflow_run_id ? String(data.workflow_run_id) : `pending-${Date.now()}`,
    source: 'github',
    ...req,
    status: 'running',
    message: 'En cola en GitHub Actions',
    startedAt: new Date().toISOString(),
    links: {
      actions: data.html_url || `https://github.com/${env.GITHUB_REPO}/actions/workflows/${env.WORKFLOW}`,
    },
  };
}

/** "Dashboard · smoke · qa" (run-name del workflow) -> { suite, env } */
function parseRunName(name = '') {
  const [, suite = '', env = ''] = name.split(' · ');
  return { suite: findSuite(suite) ? suite : 'all', env };
}

async function listRuns(env) {
  let history = [];
  const res = await fromDataBranch(env, '/data/history.json', 0);
  if (res.ok) history = await res.json().catch(() => []);
  const known = new Set(history.map((r) => String(r.id)));

  // Ejecuciones en cola o en curso que todavía no están en el historial publicado
  let active = [];
  try {
    const data = await gh(
      env,
      'GET',
      `/repos/${env.GITHUB_REPO}/actions/workflows/${env.WORKFLOW}/runs?per_page=15`,
    );
    active = (data.workflow_runs || [])
      .filter((r) => r.status !== 'completed' && !known.has(String(r.id)))
      .map((r) => ({
        id: String(r.id),
        source: 'github',
        ...parseRunName(r.display_title || r.name),
        status: 'running',
        message: r.status === 'queued' ? 'En cola en GitHub Actions' : 'Ejecutándose en GitHub Actions',
        startedAt: r.run_started_at || r.created_at,
        actor: r.actor?.login,
        links: { actions: r.html_url },
      }));
  } catch {
    /* sin acceso a la API: se muestra solo el historial */
  }
  return [...active, ...history];
}

// ---------------------------------------------------------------- código y CI en vivo (solo lectura)

/** Repo permitido por nombre corto: nunca se acepta un repo arbitrario desde el navegador. */
function repoOf(env, which) {
  if (which === 'framework') return env.GITHUB_REPO;
  if (which === 'tests' || !which) return env.TESTS_REPO;
  return null;
}

/** Archivos del repo de pruebas que el explorador puede mostrar (features, src, perf, requirements). */
async function qaTree(env) {
  if (!env.TESTS_REPO) return json(404, { error: 'Sin repo de pruebas configurado' });
  const data = await gh(env, 'GET', `/repos/${env.TESTS_REPO}/git/trees/main?recursive=1`);
  const files = (data.tree || [])
    .filter((f) => f.type === 'blob' && isAllowedSourcePath(f.path))
    .map((f) => ({ path: f.path, size: f.size }));
  return json(200, { repo: env.TESTS_REPO, ref: 'main', files }, 60);
}

async function qaSource(env, path) {
  if (!env.TESTS_REPO) return json(404, { error: 'Sin repo de pruebas configurado' });
  if (!isAllowedSourcePath(path)) return json(400, { error: 'Ruta no permitida' });
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${API}/repos/${env.TESTS_REPO}/contents/${encoded}?ref=main`, {
    headers: {
      'User-Agent': 'qe-dashboard-worker',
      Accept: 'application/vnd.github.raw+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
    },
    cf: { cacheTtl: 60, cacheEverything: true },
  });
  if (!res.ok) return json(res.status === 404 ? 404 : 502, { error: 'No encontrado' });
  return new Response(res.body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const pickStep = (s) => ({
  number: s.number,
  name: s.name,
  status: s.status,
  conclusion: s.conclusion,
  startedAt: s.started_at,
  completedAt: s.completed_at,
});

/**
 * Ejecuciones recientes de Actions (de todos los workflows del repo) con jobs y pasos de las que están en curso
 * y de la más reciente terminada, o de `run` si se pide una concreta. Pocas llamadas: el plan gratis de Workers
 * limita las subpeticiones.
 */
async function live(env, params) {
  const repo = repoOf(env, params.get('repo'));
  if (!repo) return json(400, { error: 'Repo no válido' });
  if (!env.GITHUB_TOKEN) return json(503, { error: 'Falta el secret GITHUB_TOKEN en el Worker' });
  const wanted = params.get('run');
  if (wanted && !/^\d{1,20}$/.test(wanted)) return json(400, { error: 'Ejecución no válida' });
  const data = await gh(env, 'GET', `/repos/${repo}/actions/runs?per_page=12`);
  const runs = (data.workflow_runs || []).map((r) => ({
    id: String(r.id),
    workflow: r.name,
    title: r.display_title,
    status: r.status,
    conclusion: r.conclusion,
    event: r.event,
    branch: r.head_branch,
    sha: (r.head_sha || '').slice(0, 7),
    actor: r.actor?.login,
    createdAt: r.created_at,
    startedAt: r.run_started_at,
    updatedAt: r.updated_at,
    url: r.html_url,
  }));
  const withJobs = new Set(
    runs
      .filter((r) => r.status !== 'completed')
      .map((r) => r.id)
      .slice(0, 4),
  );
  const lastDone = runs.find((r) => r.status === 'completed');
  if (lastDone && withJobs.size < 4) withJobs.add(lastDone.id);
  if (wanted) withJobs.add(wanted);
  await Promise.all(
    runs
      .filter((r) => withJobs.has(r.id))
      .map(async (r) => {
        try {
          const j = await gh(env, 'GET', `/repos/${repo}/actions/runs/${r.id}/jobs?per_page=50`);
          r.jobs = (j.jobs || []).map((job) => ({
            id: String(job.id),
            name: job.name,
            status: job.status,
            conclusion: job.conclusion,
            startedAt: job.started_at,
            completedAt: job.completed_at,
            url: job.html_url,
            steps: (job.steps || []).map(pickStep),
          }));
        } catch {
          r.jobs = null;
        }
      }),
  );
  return json(200, { repo, runs, fetchedAt: new Date().toISOString() });
}

/** Log de un job (GitHub solo lo entrega al terminar el job). Se devuelve el final si es muy largo. */
async function jobLog(env, params) {
  const repo = repoOf(env, params.get('repo'));
  const job = params.get('job') || '';
  if (!repo || !/^\d{1,20}$/.test(job)) return json(400, { error: 'Parámetros no válidos' });
  if (!env.GITHUB_TOKEN) return json(503, { error: 'Falta el secret GITHUB_TOKEN en el Worker' });
  const res = await fetch(`${API}/repos/${repo}/actions/jobs/${job}/logs`, {
    redirect: 'manual',
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'qe-dashboard-worker',
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    },
  });
  const location = res.headers.get('Location');
  if (res.status < 300 || res.status >= 400 || !location) {
    return json(res.status === 404 ? 404 : 502, {
      error:
        res.status === 404
          ? 'El log está disponible cuando el job termina (mientras corre, se ven sus pasos en vivo).'
          : `GitHub respondió ${res.status}`,
    });
  }
  // La URL firmada no lleva el token de GitHub.
  const blob = await fetch(location);
  if (!blob.ok) return json(502, { error: 'No se pudo descargar el log' });
  const text = await blob.text();
  const MAX = 400_000;
  const body =
    text.length > MAX
      ? `[… recortado: se muestran los últimos ${MAX} caracteres …]\n${text.slice(-MAX)}`
      : text;
  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'private, max-age=30',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// ---------------------------------------------------------------- datos y reportes

/**
 * Lee un archivo de la rama de datos (raw.githubusercontent.com) y lo sirve con el tipo correcto.
 * Los reportes de una ejecución no cambian, así que se cachean más tiempo que el historial.
 */
async function fromDataBranch(env, pathname, ttl, repo = env.GITHUB_REPO) {
  let path = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (path.split('/').some((seg) => seg === '..' || seg === '.'))
    return json(400, { error: 'Ruta no válida' });
  if (path.endsWith('/') || /^runs\/[^/]+\/(html|allure)$/.test(path))
    path = `${path.replace(/\/$/, '')}/index.html`;

  // Datos que cambian en cada ejecución (historial, cobertura…); la evidencia de qa/runs/<id>/ no cambia.
  const isData = path.startsWith('data/') || (path.startsWith('qa/') && !path.startsWith('qa/runs/'));
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  // El historial cambia en cada ejecución: se lee con la API de contenidos (sin la caché de ~5 min de raw).
  // Los reportes de una ejecución no cambian: se leen de raw y se cachean una hora.
  const upstreamUrl = isData
    ? `${API}/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(env.DATA_BRANCH)}`
    : `https://raw.githubusercontent.com/${repo}/${env.DATA_BRANCH}/${encoded}`;
  const upstream = await fetch(upstreamUrl, {
    headers: {
      'User-Agent': 'qe-dashboard-worker',
      ...(isData ? { Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' } : {}),
      ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
    },
    cf: { cacheTtl: ttl ?? (isData ? 15 : 3600), cacheEverything: true },
  });
  if (!upstream.ok) return json(upstream.status === 404 ? 404 : 502, { error: 'No encontrado' });
  const ext = path.split('.').pop().toLowerCase();
  return new Response(upstream.body, {
    headers: {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': isData ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      // El visor oficial de traces (trace.playwright.dev) descarga el .zip desde el navegador.
      ...(ext === 'zip' ? { 'Access-Control-Allow-Origin': TRACE_VIEWER } : {}),
    },
  });
}

// ---------------------------------------------------------------- utilidades

function json(status, body, maxAge = 0) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    },
  });
}

/** Comparación en tiempo constante (sobre los hash) para la clave del dashboard. */
async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
