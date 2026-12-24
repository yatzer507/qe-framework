/**
 * Inicio de sesión, sesiones y administración de usuarios del Worker.
 *
 * - Contraseñas con PBKDF2-SHA256 (100 000 iteraciones, el máximo que permite Workers) y sal propia.
 * - Sesión en una cookie HttpOnly firmada con HMAC (SESSION_SECRET); caduca a las 8 horas y se invalida
 *   al cambiar la contraseña, el rol o al desactivar al usuario (session_version).
 * - Bloqueo temporal tras 5 intentos fallidos. Todo cambio de usuarios queda en el registro de auditoría.
 * - El almacén es un adaptador (D1 hoy; en AWS bastaría otro con la misma interfaz).
 */
import {
  can,
  effectivePermissions,
  normalizeUserInput,
  publicUser,
  ROLES,
  teamsOf,
} from '../public/js/access.js';

export const COOKIE = 'qe_session';
export const SESSION_SECONDS = 8 * 60 * 60;
const PBKDF2_ITERATIONS = 100_000;
const MAX_FAILED = 5;
const LOCK_SECONDS = 15 * 60;

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (s) => s.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

// ---------------------------------------------------------------- contraseñas

async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(await derive(password, salt))}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, iterations, salt, hash] = String(stored || '').split('$');
  if (scheme !== 'pbkdf2' || Number(iterations) !== PBKDF2_ITERATIONS || !salt || !hash) return false;
  return timingSafeEqual(b64(await derive(password, unb64(salt))), hash);
}

export function timingSafeEqual(a, b) {
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// ---------------------------------------------------------------- sesión firmada

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return b64url(b64(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}

export async function signSession(user, secret, now = Date.now()) {
  const payload = b64url(
    btoa(
      JSON.stringify({
        u: user.username,
        v: user.sessionVersion,
        exp: Math.floor(now / 1000) + SESSION_SECONDS,
      }),
    ),
  );
  return `${payload}.${await hmac(secret, payload)}`;
}

/** Devuelve { u, v } si la firma es válida y no caducó; si no, null. */
export async function readSession(token, secret, now = Date.now()) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig || !secret) return null;
  if (!timingSafeEqual(await hmac(secret, payload), sig)) return null;
  try {
    const data = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));
    return data.exp * 1000 > now ? data : null;
  } catch {
    return null;
  }
}

function cookieValue(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return '';
}

const sessionCookie = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

// ---------------------------------------------------------------- almacenes

const rowToUser = (r) =>
  r && {
    username: r.username,
    name: r.name,
    role: r.role,
    teams: JSON.parse(r.teams || '[]'),
    permissions: r.permissions ? JSON.parse(r.permissions) : null,
    active: !!r.active,
    hash: r.hash,
    sessionVersion: r.session_version,
    failed: r.failed,
    lockedUntil: r.locked_until,
    createdAt: r.created_at,
  };

/** Almacén en memoria: pruebas y modo local. No persiste. */
export function createMemoryStore() {
  const users = new Map();
  const audit = [];
  return {
    kind: 'memory',
    async count() {
      return users.size;
    },
    async get(username) {
      const u = users.get(username);
      return u ? structuredClone(u) : null;
    },
    async list() {
      return [...users.values()]
        .map((u) => structuredClone(u))
        .sort((a, b) => a.username.localeCompare(b.username));
    },
    async put(user) {
      users.set(user.username, structuredClone(user));
    },
    async log(entry) {
      audit.unshift({ id: audit.length + 1, at: new Date().toISOString(), ...entry });
    },
    async audit(limit = 100) {
      return audit.slice(0, limit);
    },
  };
}

/** Almacén en Cloudflare D1 (binding DB). */
export function createD1Store(db) {
  return {
    kind: 'd1',
    async count() {
      return (await db.prepare('SELECT COUNT(*) AS n FROM users').first()).n;
    },
    async get(username) {
      return rowToUser(await db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first());
    },
    async list() {
      const { results } = await db.prepare('SELECT * FROM users ORDER BY username').all();
      return results.map(rowToUser);
    },
    async put(u) {
      const now = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO users (username, name, role, teams, permissions, active, hash, session_version, failed, locked_until, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(username) DO UPDATE SET name = excluded.name, role = excluded.role, teams = excluded.teams,
             permissions = excluded.permissions, active = excluded.active, hash = excluded.hash,
             session_version = excluded.session_version, failed = excluded.failed,
             locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
        )
        .bind(
          u.username,
          u.name,
          u.role,
          JSON.stringify(u.teams || []),
          u.permissions ? JSON.stringify(u.permissions) : null,
          u.active === false ? 0 : 1,
          u.hash,
          u.sessionVersion || 1,
          u.failed || 0,
          u.lockedUntil || 0,
          u.createdAt || now,
          now,
        )
        .run();
    },
    async log({ actor, action, target = '', detail = '' }) {
      await db
        .prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)')
        .bind(new Date().toISOString(), actor, action, target, detail)
        .run();
    },
    async audit(limit = 100) {
      const { results } = await db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?').bind(limit).all();
      return results;
    },
  };
}

/** ¿Está activo el control de acceso? Solo cuando hay almacén (D1) y secreto de sesión. */
export function authEnabled(env) {
  return Boolean(env.DB && env.SESSION_SECRET);
}

export function storeFor(env) {
  return env.__store || (env.__store = createD1Store(env.DB));
}

// ---------------------------------------------------------------- sesión de la petición

/** Usuario de la petición (según su cookie) o null. Comprueba que siga activo y que su sesión no se invalidó. */
export async function currentUser(request, env, store = storeFor(env), now = Date.now()) {
  const session = await readSession(cookieValue(request, COOKIE), env.SESSION_SECRET, now);
  if (!session) return null;
  const user = await store.get(session.u);
  if (!user || user.active === false || user.sessionVersion !== session.v) return null;
  return user;
}

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

/** Si la persona no puede, devuelve la respuesta de error; si puede, null. */
export function requirePermission(user, permission, teamId) {
  if (!user) return json(401, { error: 'Inicia sesión para continuar' });
  if (!can(user, permission, teamId)) return json(403, { error: 'No tienes permiso para esto' });
  return null;
}

// ---------------------------------------------------------------- rutas /api/auth y /api/admin

async function login(request, env, store, now) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Se esperaba JSON' });
  }
  const username = String(body.username || '')
    .trim()
    .toLowerCase();
  const password = String(body.password || '');
  const invalid = json(401, { error: 'Usuario o contraseña incorrectos' });
  if (!username || !password) return invalid;

  // Primera vez: la cuenta de administración inicial viene de los secrets ADMIN_USER y ADMIN_PASSWORD.
  if ((await store.count()) === 0 && env.ADMIN_USER && env.ADMIN_PASSWORD) {
    if (username === env.ADMIN_USER.toLowerCase() && timingSafeEqual(password, env.ADMIN_PASSWORD)) {
      await store.put({
        username,
        name: 'Administración',
        role: 'admin',
        teams: ['*'],
        permissions: null,
        active: true,
        hash: await hashPassword(password),
        sessionVersion: 1,
        failed: 0,
        lockedUntil: 0,
      });
      await store.log({
        actor: username,
        action: 'bootstrap',
        target: username,
        detail: 'primer administrador',
      });
    }
  }

  const user = await store.get(username);
  if (!user || user.active === false) {
    await verifyPassword(password, 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAA'); // mismo costo, no revela si existe
    return invalid;
  }
  if (user.lockedUntil * 1000 > now) {
    return json(429, { error: 'Cuenta bloqueada unos minutos por demasiados intentos' });
  }
  if (!(await verifyPassword(password, user.hash))) {
    user.failed += 1;
    if (user.failed >= MAX_FAILED) {
      user.failed = 0;
      user.lockedUntil = Math.floor(now / 1000) + LOCK_SECONDS;
      await store.log({ actor: username, action: 'bloqueo', target: username, detail: 'intentos fallidos' });
    }
    await store.put(user);
    return invalid;
  }
  user.failed = 0;
  user.lockedUntil = 0;
  await store.put(user);
  await store.log({ actor: username, action: 'login', target: username });
  return json(
    200,
    { user: publicUser(user) },
    {
      'Set-Cookie': sessionCookie(await signSession(user, env.SESSION_SECRET, now), SESSION_SECONDS),
    },
  );
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    throw new Error('Se esperaba JSON');
  }
}

const adminCount = async (store) =>
  (await store.list()).filter((u) => u.role === 'admin' && u.active !== false).length;

async function createUser(store, actor, input) {
  const data = normalizeUserInput(input);
  if (data.password === undefined) throw new Error('Falta la contraseña');
  if (await store.get(data.username)) throw new Error('Ese usuario ya existe');
  const user = {
    username: data.username,
    name: data.name,
    role: data.role,
    teams: data.teams || [],
    permissions: data.permissions ?? null,
    active: true,
    hash: await hashPassword(data.password),
    sessionVersion: 1,
    failed: 0,
    lockedUntil: 0,
  };
  await store.put(user);
  await store.log({
    actor: actor.username,
    action: 'usuario.crear',
    target: user.username,
    detail: `rol ${user.role}`,
  });
  return user;
}

const SESSION_FIELDS = ['role', 'active', 'contraseña', 'permissions', 'teams'];

async function patchUser(store, actor, input) {
  const username = String(input.username || '').toLowerCase();
  const user = await store.get(username);
  if (!user) return null;
  const data = normalizeUserInput({ ...input, username }, { partial: true });
  const next = { ...user };
  const changes = ['name', 'role', 'teams', 'permissions', 'active'].filter((k) => data[k] !== undefined);
  for (const k of changes) next[k] = data[k];
  if (data.password !== undefined) {
    next.hash = await hashPassword(data.password);
    changes.push('contraseña');
  }
  const wasAdmin = user.role === 'admin' && user.active !== false;
  const stillAdmin = next.role === 'admin' && next.active !== false;
  if (wasAdmin && !stillAdmin && (await adminCount(store)) <= 1) {
    throw new Error('Debe quedar al menos un administrador activo');
  }
  // Cambiar rol, permisos, equipos, contraseña o desactivar cierra las sesiones abiertas de esa persona.
  if (changes.some((c) => SESSION_FIELDS.includes(c))) next.sessionVersion = (user.sessionVersion || 1) + 1;
  await store.put(next);
  await store.log({
    actor: actor.username,
    action: 'usuario.editar',
    target: username,
    detail: changes.join(', '),
  });
  return next;
}

async function adminUsers(request, store, actor) {
  const denied = requirePermission(actor, 'gestionar.usuarios');
  if (denied) return denied;
  const { method } = request;
  if (method === 'GET') {
    const roles = Object.entries(ROLES).map(([id, r]) => [
      id,
      { label: r.label, detail: r.detail, permissions: r.permissions },
    ]);
    return json(200, { users: (await store.list()).map(publicUser), roles: Object.fromEntries(roles) });
  }
  if (method !== 'POST' && method !== 'PATCH') return json(405, { error: 'Método no permitido' });
  try {
    const input = await readBody(request);
    if (method === 'POST') return json(201, { user: publicUser(await createUser(store, actor, input)) });
    const user = await patchUser(store, actor, input);
    return user ? json(200, { user: publicUser(user) }) : json(404, { error: 'Usuario no encontrado' });
  } catch (err) {
    return json(400, { error: err.message });
  }
}

async function changePassword(request, env, store, user, now) {
  try {
    const body = await readBody(request);
    if (!(await verifyPassword(String(body.actual || ''), user.hash)))
      throw new Error('La contraseña actual no coincide');
    const { password } = normalizeUserInput({ password: body.nueva }, { partial: true });
    user.hash = await hashPassword(password);
    user.sessionVersion += 1;
    await store.put(user);
    await store.log({ actor: user.username, action: 'password.cambio', target: user.username });
    const cookie = sessionCookie(await signSession(user, env.SESSION_SECRET, now), SESSION_SECONDS);
    return json(200, { ok: true }, { 'Set-Cookie': cookie });
  } catch (err) {
    return json(400, { error: err.message });
  }
}

/**
 * Rutas de acceso. Devuelve una Response o null si la ruta no es de acceso.
 * `now` se inyecta para poder probar caducidad y bloqueos.
 */
export async function handleAccess(request, env, url, { store = storeFor(env), now = Date.now() } = {}) {
  const route = `${request.method} ${url.pathname}`;
  if (!url.pathname.startsWith('/api/auth/') && !url.pathname.startsWith('/api/admin/')) return null;
  if (request.method !== 'GET') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json(403, { error: 'Origen no permitido' });
    if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) {
      return json(415, { error: 'Se esperaba JSON' });
    }
  }
  if (route === 'POST /api/auth/login') return login(request, env, store, now);
  if (route === 'POST /api/auth/logout') {
    return json(200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }
  const user = await currentUser(request, env, store, now);
  if (route === 'GET /api/auth/me') {
    return user ? json(200, { user: publicUser(user) }) : json(401, { error: 'Sin sesión' });
  }
  if (route === 'POST /api/auth/password') {
    return user ? changePassword(request, env, store, user, now) : json(401, { error: 'Sin sesión' });
  }
  if (url.pathname === '/api/admin/users') return adminUsers(request, store, user);
  if (route === 'GET /api/admin/audit') {
    const denied = requirePermission(user, 'ver.auditoria');
    if (denied) return denied;
    return json(200, { entries: await store.audit(200) });
  }
  return json(404, { error: 'Ruta no encontrada' });
}

export { effectivePermissions, teamsOf };
