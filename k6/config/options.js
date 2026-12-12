/**
 * Perfiles de carga reutilizables para k6. Los scripts del paso 3 importan desde aquí.
 * Uso: import { profiles, defaultThresholds } from '../config/options.js';
 */
export const defaultThresholds = {
  http_req_failed: ['rate<0.01'], // menos de 1% de errores
  http_req_duration: ['p(95)<800'], // 95% de las peticiones bajo 800 ms
};

export const profiles = {
  smoke: { vus: 1, duration: '30s' },
  load: {
    stages: [
      { duration: '2m', target: 20 },
      { duration: '5m', target: 20 },
      { duration: '1m', target: 0 },
    ],
  },
  stress: {
    stages: [
      { duration: '2m', target: 50 },
      { duration: '3m', target: 100 },
      { duration: '3m', target: 200 },
      { duration: '2m', target: 0 },
    ],
  },
  spike: {
    stages: [
      { duration: '30s', target: 10 },
      { duration: '10s', target: 300 },
      { duration: '1m', target: 300 },
      { duration: '10s', target: 10 },
      { duration: '30s', target: 0 },
    ],
  },
  soak: {
    stages: [
      { duration: '5m', target: 30 },
      { duration: '2h', target: 30 },
      { duration: '5m', target: 0 },
    ],
  },
};

/** Elige el perfil con la variable PROFILE (por defecto smoke). */
export function pickProfile() {
  const name = __ENV.PROFILE || 'smoke';
  const profile = profiles[name];
  if (!profile) throw new Error(`PROFILE="${name}" no existe. Usa: ${Object.keys(profiles).join(', ')}`);
  return profile;
}
