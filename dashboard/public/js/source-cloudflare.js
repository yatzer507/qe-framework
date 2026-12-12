/**
 * Fuente de datos "Cloudflare": la página la sirve el Worker (dashboard/cloudflare/worker.js).
 * El Worker lanza las ejecuciones en GitHub Actions con su propio token (el navegador nunca lo ve)
 * y sirve el historial y los reportes desde la rama de datos del repo.
 */

const KEY_STORAGE = 'qe-dashboard.key';

export function getKey() {
  return localStorage.getItem(KEY_STORAGE) || '';
}
export function setKey(key) {
  if (key) localStorage.setItem(KEY_STORAGE, key.trim());
  else localStorage.removeItem(KEY_STORAGE);
}

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    cache: 'no-store',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(getKey() ? { 'X-Dashboard-Key': getKey() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function createCloudflareSource(config) {
  return {
    mode: 'cloudflare',
    label: config.repo ? `Cloudflare · GitHub Actions · ${config.repo}` : 'Cloudflare · GitHub Actions',
    canRun: config.canRun,
    canDelete: false,
    liveLog: false,
    k6Available: true,
    running: null,
    needsKey: config.protected,
    getRuns: () => call('GET', 'api/runs'),
    startRun: (req) => call('POST', 'api/runs', req),
  };
}
