import users from './users.json';
import messages from './messages.json';

/**
 * Datos de la app nativa por alias, igual que en las pruebas web: las pruebas piden "estandar" o
 * "claveCorta" y nunca escriben correos ni claves. Los valores admiten ${VARIABLE} y ${VARIABLE:-defecto}.
 */
export interface NativeUser {
  email: string;
  password: string;
}

const PLACEHOLDER = /\$\{(\w+)(?::-([^}]*))?\}/g;

export function resolvePlaceholders(value: string, source: NodeJS.ProcessEnv = process.env): string {
  return value.replace(PLACEHOLDER, (_match, name: string, fallback?: string) => {
    const found = source[name];
    if (found) return found;
    if (fallback !== undefined) return fallback;
    throw new Error(`Falta la variable de entorno ${name} para los datos de la app nativa`);
  });
}

export type UserAlias = Exclude<keyof typeof users, '$comment'>;

export function nativeUser(alias: UserAlias): NativeUser {
  const raw = users[alias];
  return { email: resolvePlaceholders(raw.email), password: resolvePlaceholders(raw.password) };
}

export { messages };
