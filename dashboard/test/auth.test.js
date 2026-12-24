/* eslint-disable sonarjs/no-hardcoded-passwords -- credenciales falsas de prueba */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoryStore,
  handleAccess,
  hashPassword,
  readSession,
  signSession,
  verifyPassword,
  SESSION_SECONDS,
} from '../cloudflare/auth.js';

const SECRET = 'secreto-de-prueba-secreto-de-prueba';
const BASE = 'https://qe.example';

function env(over = {}) {
  return { SESSION_SECRET: SECRET, ADMIN_USER: 'root', ADMIN_PASSWORD: 'clave-inicial-1', ...over };
}

// eslint-disable-next-line max-params -- ayudante de prueba: cada parámetro es una parte de la petición
async function call(e, store, method, path, body, cookie, now) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const req = new Request(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return handleAccess(req, e, new URL(req.url), { store, now });
}

const cookieOf = (res) => res.headers.get('Set-Cookie').split(';')[0];

async function loginAs(e, store, username, password, now) {
  const res = await call(e, store, 'POST', '/api/auth/login', { username, password }, undefined, now);
  return { res, cookie: res.status === 200 ? cookieOf(res) : null };
}

describe('contraseñas y sesiones', () => {
  test('el hash verifica solo la contraseña correcta y no la guarda en claro', async () => {
    const hash = await hashPassword('una-clave-larga');
    assert.ok(!hash.includes('una-clave-larga'));
    assert.equal(await verifyPassword('una-clave-larga', hash), true);
    assert.equal(await verifyPassword('otra-clave-larga', hash), false);
    assert.equal(await verifyPassword('x', 'texto-sin-formato'), false);
  });
  test('dos hashes de la misma clave son distintos (sal)', async () => {
    assert.notEqual(await hashPassword('misma-clave-123'), await hashPassword('misma-clave-123'));
  });
  test('la sesión caduca, y una firma alterada se rechaza', async () => {
    const now = 1_700_000_000_000;
    const token = await signSession({ username: 'ana', sessionVersion: 1 }, SECRET, now);
    assert.equal((await readSession(token, SECRET, now + 1000)).u, 'ana');
    assert.equal(await readSession(token, SECRET, now + (SESSION_SECONDS + 1) * 1000), null);
    assert.equal(await readSession(token, 'otro-secreto', now), null);
    assert.equal(await readSession(`${token.split('.')[0]}.firma-falsa`, SECRET, now), null);
  });
});

describe('inicio de sesión', () => {
  test('el primer administrador sale de los secrets y la cookie es HttpOnly', async () => {
    const store = createMemoryStore();
    const { res } = await loginAs(env(), store, 'root', 'clave-inicial-1');
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('Set-Cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.equal((await res.json()).user.role, 'admin');
  });
  test('credenciales incorrectas dan el mismo error exista o no el usuario', async () => {
    const store = createMemoryStore();
    const e = env();
    await loginAs(e, store, 'root', 'clave-inicial-1');
    const a = await loginAs(e, store, 'root', 'mala');
    const b = await loginAs(e, store, 'nadie', 'mala');
    assert.equal(a.res.status, 401);
    assert.deepEqual(await a.res.json(), await b.res.json());
  });
  test('tras 5 fallos la cuenta se bloquea aunque luego llegue la clave buena', async () => {
    const store = createMemoryStore();
    const e = env();
    await loginAs(e, store, 'root', 'clave-inicial-1');
    for (let i = 0; i < 5; i += 1) await loginAs(e, store, 'root', 'mala');
    const { res } = await loginAs(e, store, 'root', 'clave-inicial-1');
    assert.equal(res.status, 429);
  });
  test('sin sesión, /me responde 401', async () => {
    const res = await call(env(), createMemoryStore(), 'GET', '/api/auth/me');
    assert.equal(res.status, 401);
  });
});

describe('administración de usuarios', () => {
  async function setup() {
    const store = createMemoryStore();
    const e = env();
    const admin = (await loginAs(e, store, 'root', 'clave-inicial-1')).cookie;
    return { store, e, admin };
  }
  const nuevo = { username: 'ana', name: 'Ana', role: 'qe', teams: ['pagos'], password: 'clave-de-ana-1' };

  test('el admin crea un usuario y este entra con su rol', async () => {
    const { store, e, admin } = await setup();
    assert.equal((await call(e, store, 'POST', '/api/admin/users', nuevo, admin)).status, 201);
    const { res, cookie } = await loginAs(e, store, 'ana', 'clave-de-ana-1');
    assert.equal(res.status, 200);
    assert.equal((await call(e, store, 'GET', '/api/auth/me', undefined, cookie)).status, 200);
  });
  test('un QE no puede gestionar usuarios ni ver la auditoría de otros', async () => {
    const { store, e, admin } = await setup();
    await call(e, store, 'POST', '/api/admin/users', nuevo, admin);
    const { cookie } = await loginAs(e, store, 'ana', 'clave-de-ana-1');
    assert.equal((await call(e, store, 'GET', '/api/admin/users', undefined, cookie)).status, 403);
    assert.equal((await call(e, store, 'POST', '/api/admin/users', nuevo, cookie)).status, 403);
    assert.equal((await call(e, store, 'GET', '/api/admin/audit', undefined, cookie)).status, 403);
  });
  test('sin sesión nada de /api/admin responde', async () => {
    const { store, e } = await setup();
    assert.equal((await call(e, store, 'GET', '/api/admin/users')).status, 401);
  });
  test('desactivar a un usuario invalida su sesión abierta', async () => {
    const { store, e, admin } = await setup();
    await call(e, store, 'POST', '/api/admin/users', nuevo, admin);
    const { cookie } = await loginAs(e, store, 'ana', 'clave-de-ana-1');
    await call(e, store, 'PATCH', '/api/admin/users', { username: 'ana', active: false }, admin);
    assert.equal((await call(e, store, 'GET', '/api/auth/me', undefined, cookie)).status, 401);
  });
  test('cambiar el rol invalida la sesión y se queda en la auditoría', async () => {
    const { store, e, admin } = await setup();
    await call(e, store, 'POST', '/api/admin/users', nuevo, admin);
    const { cookie } = await loginAs(e, store, 'ana', 'clave-de-ana-1');
    await call(e, store, 'PATCH', '/api/admin/users', { username: 'ana', role: 'lider' }, admin);
    assert.equal((await call(e, store, 'GET', '/api/auth/me', undefined, cookie)).status, 401);
    const audit = await (await call(e, store, 'GET', '/api/admin/audit', undefined, admin)).json();
    assert.ok(audit.entries.some((x) => x.action === 'usuario.editar' && x.target === 'ana'));
  });
  test('no se puede quitar al último administrador', async () => {
    const { store, e, admin } = await setup();
    const res = await call(e, store, 'PATCH', '/api/admin/users', { username: 'root', role: 'qe' }, admin);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /al menos un administrador/);
  });
  test('rechaza usuarios repetidos y contraseñas cortas', async () => {
    const { store, e, admin } = await setup();
    await call(e, store, 'POST', '/api/admin/users', nuevo, admin);
    assert.equal((await call(e, store, 'POST', '/api/admin/users', nuevo, admin)).status, 400);
    assert.equal(
      (
        await call(
          e,
          store,
          'POST',
          '/api/admin/users',
          { ...nuevo, username: 'bea', password: 'corta' },
          admin,
        )
      ).status,
      400,
    );
  });
  test('rechaza peticiones de otro origen', async () => {
    const { store, e, admin } = await setup();
    const req = new Request(`${BASE}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://malo.example', Cookie: admin },
      body: JSON.stringify(nuevo),
    });
    assert.equal((await handleAccess(req, e, new URL(req.url), { store })).status, 403);
  });
  test('cambiar la propia contraseña exige la actual y renueva la sesión', async () => {
    const { store, e, admin } = await setup();
    await call(e, store, 'POST', '/api/admin/users', nuevo, admin);
    const { cookie } = await loginAs(e, store, 'ana', 'clave-de-ana-1');
    const bad = await call(
      e,
      store,
      'POST',
      '/api/auth/password',
      { actual: 'mala', nueva: 'otra-clave-larga-2' },
      cookie,
    );
    assert.equal(bad.status, 400);
    const good = await call(
      e,
      store,
      'POST',
      '/api/auth/password',
      { actual: 'clave-de-ana-1', nueva: 'otra-clave-larga-2' },
      cookie,
    );
    assert.equal(good.status, 200);
    assert.equal((await call(e, store, 'GET', '/api/auth/me', undefined, cookie)).status, 401);
    assert.equal((await loginAs(e, store, 'ana', 'otra-clave-larga-2')).res.status, 200);
  });
});
