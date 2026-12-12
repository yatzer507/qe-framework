import { check } from 'k6';

/** Validaciones comunes para respuestas HTTP. */
export function expectOk(res, name = 'request') {
  return check(res, {
    [`${name}: status 2xx`]: (r) => r.status >= 200 && r.status < 300,
  });
}
