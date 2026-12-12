/** Entornos para k6. Se elige con -e TEST_ENV=qa (por defecto qa). */
const environments = {
  dev: { apiBaseUrl: 'https://dummyjson.com' },
  qa: { apiBaseUrl: 'https://dummyjson.com' },
  staging: { apiBaseUrl: 'https://dummyjson.com' },
};

export const envName = __ENV.TEST_ENV || 'qa';
export const env = {
  ...environments[envName],
  apiBaseUrl: __ENV.API_BASE_URL || environments[envName].apiBaseUrl,
};
