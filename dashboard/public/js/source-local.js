/** Fuente de datos "local": habla con dashboard/server.js, que ejecuta el framework en esta máquina. */

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

export async function createLocalSource(config) {
  return {
    mode: 'local',
    label: 'Local · ejecuta en esta máquina',
    canRun: true,
    canDelete: true,
    liveLog: true,
    k6Available: config.k6,
    running: config.running,
    getRuns: () => call('GET', 'api/runs'),
    startRun: (req) => call('POST', 'api/runs', req),
    cancel: (id) => call('POST', `api/runs/${encodeURIComponent(id)}/cancel`, {}),
    remove: (id) => call('DELETE', `api/runs/${encodeURIComponent(id)}`),
    /** Sigue la salida de una ejecución. Devuelve una función para dejar de escuchar. */
    follow(id, { onLog, onEnd }) {
      const es = new EventSource(`api/runs/${encodeURIComponent(id)}/stream`);
      es.addEventListener('log', (e) => onLog(JSON.parse(e.data)));
      es.addEventListener('end', (e) => {
        es.close();
        onEnd(JSON.parse(e.data));
      });
      es.onerror = () => {
        es.close();
        onEnd(null);
      };
      return () => es.close();
    },
  };
}

/** true si la página la sirve el servidor local (npm run dashboard). */
export async function detectLocal() {
  try {
    const res = await fetch('api/config', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data.mode === 'local' ? data : null;
  } catch {
    return null;
  }
}
