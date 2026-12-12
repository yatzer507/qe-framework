import path from 'node:path';
import dotenv from 'dotenv';

/**
 * Carga la configuración del entorno indicado en TEST_ENV (dev | qa | staging).
 * Orden de prioridad: variables del sistema/CI > .env (local, no versionado) > config/env/<entorno>.env
 */
export type EnvName = 'dev' | 'qa' | 'staging';

const ENV_NAMES: EnvName[] = ['dev', 'qa', 'staging'];

const requested = (process.env.TEST_ENV ?? 'qa').toLowerCase() as EnvName;
if (!ENV_NAMES.includes(requested)) {
  throw new Error(`TEST_ENV="${requested}" no es válido. Usa uno de: ${ENV_NAMES.join(', ')}`);
}

// En CI un secret no definido llega como cadena vacía; se trata como "no definido" para usar el del archivo.
for (const [key, value] of Object.entries(process.env)) {
  if (value === '') delete process.env[key];
}

// dotenv no sobrescribe variables ya definidas, así que el primero que se carga gana.
dotenv.config({ path: path.resolve(__dirname, '..', '.env'), quiet: true });
dotenv.config({ path: path.resolve(__dirname, 'env', `${requested}.env`), quiet: true });

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name} (entorno: ${requested})`);
  return value;
}

function optional(name: string, fallback = ''): string {
  return process.env[name] ?? fallback;
}

export const env = {
  name: requested,
  baseUrl: required('BASE_URL'),
  apiBaseUrl: required('API_BASE_URL'),
  users: {
    standard: { username: required('STANDARD_USER'), password: required('USER_PASSWORD') },
    locked: { username: optional('LOCKED_USER', 'locked_out_user'), password: required('USER_PASSWORD') },
  },
  timeouts: {
    test: Number(optional('TEST_TIMEOUT', '30000')),
    expect: Number(optional('EXPECT_TIMEOUT', '5000')),
  },
  isCI: !!process.env.CI,
} as const;
