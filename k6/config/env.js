/**
 * Entornos para k6. Se elige con -e TEST_ENV=qa (por defecto qa).
 * Cualquier valor se puede sobrescribir con -e API_BASE_URL=...
 */
const environments = {
  dev: { apiBaseUrl: 'https://dummyjson.com' },
  qa: { apiBaseUrl: 'https://dummyjson.com' },
  staging: { apiBaseUrl: 'https://dummyjson.com' },
};

export const envName = __ENV.TEST_ENV || 'qa';
if (!environments[envName]) {
  throw new Error(`TEST_ENV="${envName}" no es válido. Usa: ${Object.keys(environments).join(', ')}`);
}

export const env = {
  ...environments[envName],
  apiBaseUrl: __ENV.API_BASE_URL || environments[envName].apiBaseUrl,
  username: __ENV.API_USER || 'emilys',
  password: __ENV.API_PASSWORD || 'emilyspass',
};

/** Hosts públicos de demostración: no se les debe aplicar carga pesada. */
const PUBLIC_DEMO_HOSTS = ['dummyjson.com'];

/**
 * Los escenarios pesados (estrés, picos, resistencia, punto de quiebre) solo corren contra
 * un sistema propio. Contra la API pública de demo se bloquean para no saturar un servicio ajeno.
 */
export function assertHeavyLoadAllowed(scenarioName) {
  const host = env.apiBaseUrl.replace(/^https?:\/\//, '').split('/')[0];
  if (PUBLIC_DEMO_HOSTS.includes(host)) {
    throw new Error(
      `El escenario "${scenarioName}" genera carga alta y ${host} es una API pública de demostración. ` +
        'Apunta a tu propio sistema con -e API_BASE_URL=https://tu-api',
    );
  }
}
