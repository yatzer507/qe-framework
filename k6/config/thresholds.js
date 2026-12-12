/**
 * Criterios de aceptación (SLO). Si se incumplen, k6 termina con código de salida distinto de 0
 * y el pipeline falla. Ajusta los valores a los acuerdos de tu sistema.
 */
export const baseThresholds = {
  http_req_failed: ['rate<0.01'], // menos del 1% de errores HTTP
  http_req_duration: ['p(95)<800', 'p(99)<1500'], // latencia general
  checks: ['rate>0.99'], // más del 99% de validaciones correctas
  'http_req_duration{name:login}': ['p(95)<1000'],
  'http_req_duration{name:products_list}': ['p(95)<800'],
  'http_req_duration{name:product_detail}': ['p(95)<600'],
  'http_req_duration{name:search}': ['p(95)<800'],
  flow_errors: ['rate<0.02'],
};

/** Bajo estrés y picos se tolera más latencia, pero no muchos más errores. */
export const relaxedThresholds = {
  ...baseThresholds,
  http_req_failed: ['rate<0.05'],
  http_req_duration: ['p(95)<2000', 'p(99)<4000'],
  checks: ['rate>0.95'],
  flow_errors: ['rate<0.05'],
};

/** Para el punto de quiebre: se corta la prueba en cuanto el sistema se degrada. */
export const breakpointThresholds = {
  http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '30s' }],
  http_req_duration: [{ threshold: 'p(95)<3000', abortOnFail: true, delayAbortEval: '30s' }],
};
