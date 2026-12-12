/**
 * Perfiles de carga. Cada escenario importa el suyo; se pueden escalar con -e VUS_FACTOR=2.
 */
const factor = Number(__ENV.VUS_FACTOR || 1);
const vus = (n) => Math.max(1, Math.round(n * factor));

export const profiles = {
  // Verifica que el script y el sistema funcionan con carga mínima
  smoke: { vus: 1, duration: '30s' },

  // Carga normal esperada: rampa, meseta y bajada
  load: {
    stages: [
      { duration: '2m', target: vus(20) },
      { duration: '5m', target: vus(20) },
      { duration: '1m', target: 0 },
    ],
  },

  // Por encima de lo normal, en escalones, para ver cómo se degrada
  stress: {
    stages: [
      { duration: '2m', target: vus(50) },
      { duration: '3m', target: vus(50) },
      { duration: '2m', target: vus(100) },
      { duration: '3m', target: vus(100) },
      { duration: '2m', target: vus(200) },
      { duration: '3m', target: vus(200) },
      { duration: '2m', target: 0 },
    ],
  },

  // Subida brusca y corta, y recuperación
  spike: {
    stages: [
      { duration: '1m', target: vus(10) },
      { duration: '10s', target: vus(300) },
      { duration: '1m', target: vus(300) },
      { duration: '10s', target: vus(10) },
      { duration: '2m', target: vus(10) },
      { duration: '10s', target: 0 },
    ],
  },

  // Carga moderada sostenida por horas para detectar fugas de memoria o degradación
  soak: {
    stages: [
      { duration: '5m', target: vus(30) },
      { duration: __ENV.SOAK_DURATION || '2h', target: vus(30) },
      { duration: '5m', target: 0 },
    ],
  },

  // Tasa de llegada creciente hasta que el sistema falla (modelo abierto)
  breakpoint: {
    scenarios: {
      breakpoint: {
        executor: 'ramping-arrival-rate',
        startRate: 10,
        timeUnit: '1s',
        preAllocatedVUs: 50,
        maxVUs: vus(1000),
        stages: [{ duration: __ENV.BREAKPOINT_DURATION || '20m', target: vus(1000) }],
      },
    },
  },
};
