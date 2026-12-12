import { check } from 'k6';

/** Valida status esperado y, opcionalmente, condiciones sobre el cuerpo JSON. */
export function expectStatus(res, expected, name, bodyChecks = {}) {
  const checks = { [`${name}: status ${expected}`]: (r) => r.status === expected };
  for (const [label, fn] of Object.entries(bodyChecks)) {
    checks[`${name}: ${label}`] = (r) => {
      try {
        return fn(r.json());
      } catch {
        return false;
      }
    };
  }
  return check(res, checks);
}

/** Compatibilidad con la plantilla anterior. */
export function expectOk(res, name = 'request') {
  return check(res, { [`${name}: status 2xx`]: (r) => r.status >= 200 && r.status < 300 });
}
