/**
 * Worker de Cloudflare del dashboard.
 *  - Sirve la página (dashboard/public) como assets estáticos.
 *  - /api/*  lanza ejecuciones en GitHub Actions con un token que vive SOLO aquí (secret GITHUB_TOKEN).
 *  - /data/* y /runs/*  sirven el historial y los reportes desde la rama de datos del repo.
 *
 *  - /api/qa/* y /qa/*  hacen lo mismo para el repo de pruebas generado desde Jira (TESTS_REPO).
 *
 * Variables (wrangler.jsonc): GITHUB_REPO, WORKFLOW, WORKFLOW_REF, DATA_BRANCH,
 *   TESTS_REPO, TESTS_WORKFLOW, TESTS_GENERATE_WORKFLOW
 * Secrets: GITHUB_TOKEN (Actions: read/write), DASHBOARD_PASSWORD (opcional, clave para lanzar)
 */
import { normalizeRequest, findSuite, K6_SCENARIOS } from '../public/js/catalog.js';
import { normalizeQaRun, normalizeGenerate } from '../public/js/qa-catalog.js';

const API = 'https://api.github.com';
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
      protected: !!env.DASHBOARD_PASSWORD,
      canRun: !!env.GITHUB_TOKEN,
    });
  }
  if (route === 'GET /api/runs') return json(200, await listRuns(env));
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

  const isData = path.startsWith('data/') || path.startsWith('qa/');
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
    },
  });
}

// ---------------------------------------------------------------- utilidades

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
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
