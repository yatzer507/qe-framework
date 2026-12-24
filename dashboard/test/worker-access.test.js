/* eslint-disable sonarjs/no-hardcoded-passwords -- credenciales falsas de prueba */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/worker.js';
import { createMemoryStore } from '../cloudflare/auth.js';

const BASE = 'https://qe.example';
const store = createMemoryStore();
const env = {
  DB: {},
  __store: store,
  SESSION_SECRET: 'secreto-de-prueba-secreto-de-prueba',
  ADMIN_USER: 'root',
  ADMIN_PASSWORD: 'clave-inicial-1',
  GITHUB_TOKEN: '',
  TESTS_REPO: 'yatzer507/qalidai-tests',
  ASSETS: { fetch: async () => new Response('estático') },
};

const send = (method, path, body, cookie) =>
  worker.fetch(
    new Request(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );

async function login(username, password) {
  const res = await send('POST', '/api/auth/login', { username, password });
  return res.headers.get('Set-Cookie')?.split(';')[0];
}

describe('el Worker con control de acceso', () => {
  let admin;
  let qe;
  let lider;
  test('prepara usuarios', async () => {
    admin = await login('root', 'clave-inicial-1');
    for (const u of [
      { username: 'qe.pagos', name: 'QE', role: 'qe', teams: ['pagos'], password: 'clave-qe-pagos-1' },
      { username: 'lider', name: 'Líder', role: 'lider', teams: ['*'], password: 'clave-lider-123' },
    ]) {
      assert.equal((await send('POST', '/api/admin/users', u, admin)).status, 201);
    }
    qe = await login('qe.pagos', 'clave-qe-pagos-1');
    lider = await login('lider', 'clave-lider-123');
    assert.ok(qe && lider);
  });
  test('/api/config es público y avisa que hay login', async () => {
    const body = await (await send('GET', '/api/config')).json();
    assert.equal(body.auth, true);
  });
  test('sin sesión no se leen datos ni se lanza nada', async () => {
    assert.equal((await send('GET', '/api/runs')).status, 401);
    assert.equal((await send('GET', '/qa/coverage.json')).status, 401);
    assert.equal((await send('GET', '/api/teams')).status, 401);
    assert.equal((await send('POST', '/api/qa/runs', { team: 'qalidai' })).status, 401);
  });
  test('/api/teams entrega solo los equipos de la persona', async () => {
    const mine = await (await send('GET', '/api/teams', undefined, qe)).json();
    assert.deepEqual(
      mine.teams.map((t) => t.id),
      ['pagos'],
    );
    const all = await (await send('GET', '/api/teams', undefined, lider)).json();
    assert.equal(all.teams.length, 3);
  });
  test('un QE no lanza en un equipo ajeno y liderazgo no lanza en ninguno', async () => {
    assert.equal((await send('POST', '/api/qa/runs', { team: 'qalidai' }, qe)).status, 403);
    assert.equal((await send('POST', '/api/qa/runs', { team: 'qalidai' }, lider)).status, 403);
  });
  test('un equipo de muestra no tiene repositorio que consultar', async () => {
    assert.equal((await send('GET', '/qa/coverage.json?team=pagos', undefined, qe)).status, 404);
  });
  test('un QE no lee el código de un equipo que no es suyo', async () => {
    assert.equal((await send('GET', '/api/qa/tree?team=qalidai', undefined, qe)).status, 403);
  });
  test('las ejecuciones en vivo y sus logs también se limitan al equipo', async () => {
    assert.equal((await send('GET', '/api/live?repo=tests&team=qalidai', undefined, qe)).status, 403);
    assert.equal(
      (await send('GET', '/api/live/log?repo=tests&job=1&team=qalidai', undefined, qe)).status,
      403,
    );
    // Con permiso pasa el control de acceso y se detiene después, por falta de GITHUB_TOKEN en la prueba.
    assert.equal((await send('GET', '/api/live?repo=tests&team=qalidai', undefined, lider)).status, 503);
  });
  test('los estáticos de la página siguen siendo públicos', async () => {
    assert.equal(await (await send('GET', '/index.html')).text(), 'estático');
  });
});
