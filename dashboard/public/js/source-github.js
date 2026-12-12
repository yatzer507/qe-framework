/**
 * Fuente de datos "GitHub": la página está publicada en GitHub Pages (rama gh-pages).
 *  - El historial lo escribe el workflow Dashboard en data/history.json.
 *  - Las ejecuciones se lanzan con la API de GitHub (workflow_dispatch) usando un token del usuario.
 */
import { SUITES } from './catalog.js';

const TOKEN_KEY = 'qe-dashboard.github-token';
const API = 'https://api.github.com';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}
export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token.trim());
  else localStorage.removeItem(TOKEN_KEY);
}

async function loadConfig() {
  try {
    const res = await fetch('data/config.json', { cache: 'no-store' });
    if (res.ok) return await res.json();
  } catch {
    /* sin config publicada todavía */
  }
  // Respaldo: https://<owner>.github.io/<repo>/
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const repo = location.pathname.split('/').filter(Boolean)[0] || '';
  return { repo: owner && repo ? `${owner}/${repo}` : '', workflow: 'dashboard.yml', ref: 'main' };
}

async function gh(method, path, body) {
  const token = getToken();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return {};
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint =
      res.status === 401
        ? 'El token no es válido o expiró.'
        : res.status === 403 || res.status === 404
          ? 'El token no tiene permiso de Actions (lectura y escritura) sobre el repositorio.'
          : '';
    throw new Error([data.message || `Error ${res.status} de GitHub`, hint].filter(Boolean).join('. '));
  }
  return data;
}

/** "Dashboard · smoke · qa" (run-name del workflow) -> { suite, env } */
function parseRunName(name = '') {
  const [, suite = '', env = ''] = name.split(' · ');
  return { suite: SUITES.some((s) => s.id === suite) ? suite : 'all', env };
}

export async function createGithubSource() {
  const config = await loadConfig();
  const workflowPath = `/repos/${config.repo}/actions/workflows/${config.workflow}`;

  async function activeRuns(known) {
    // Ejecuciones en cola o en curso que todavía no están en el historial publicado
    try {
      const data = await gh('GET', `${workflowPath}/runs?per_page=15`);
      return (data.workflow_runs || [])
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
      return [];
    }
  }

  return {
    mode: 'github',
    label: config.repo ? `GitHub Actions · ${config.repo}` : 'GitHub Actions',
    repo: config.repo,
    canRun: true,
    canDelete: false,
    liveLog: false,
    k6Available: true,
    running: null,
    hasToken: () => !!getToken(),
    async getRuns() {
      let history = [];
      try {
        const res = await fetch(`data/history.json?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) history = await res.json();
      } catch {
        /* todavía no hay historial */
      }
      const active = await activeRuns(new Set(history.map((r) => String(r.id))));
      return [...active, ...history];
    },
    async startRun(req) {
      if (!config.repo) throw new Error('No se pudo determinar el repositorio (falta data/config.json).');
      if (!getToken()) throw new Error('Conecta GitHub con un token para lanzar ejecuciones.');
      const inputs = {
        suite: req.suite,
        browser: req.browser,
        test_env: req.env,
        grep: req.grep || '',
        k6_scenario: req.k6Scenario || 'smoke',
        api_base_url: req.apiBaseUrl || '',
      };
      const data = await gh('POST', `${workflowPath}/dispatches`, {
        ref: config.ref || 'main',
        inputs,
        return_run_details: true,
      });
      return {
        id: data.workflow_run_id ? String(data.workflow_run_id) : `pending-${Date.now()}`,
        source: 'github',
        ...req,
        status: 'running',
        message: 'En cola en GitHub Actions',
        startedAt: new Date().toISOString(),
        links: {
          actions: data.html_url || `https://github.com/${config.repo}/actions/workflows/${config.workflow}`,
        },
      };
    },
  };
}
