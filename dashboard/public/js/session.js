/**
 * Sesión de la persona: inicio de sesión, equipo activo y qué puede ver o hacer.
 * Es solo comodidad de la página: el Worker vuelve a comprobar cada permiso en cada petición.
 * Sin control de acceso (modo local o Worker sin D1) todo queda abierto, como antes.
 */
import { can as canDo } from './access.js';

const TEAM_KEY = 'qe-dashboard.team';
const state = { authOn: false, user: null, teams: [], teamId: null };
let loginPromise = null;

const $ = (id) => document.getElementById(id);

export const session = state;
export const isAuthOn = () => state.authOn;
export const currentUser = () => state.user;
export const activeTeam = () => state.teams.find((t) => t.id === state.teamId) || null;

/** ¿Puede hacer `permission`? Sin control de acceso, sí (excepto administrar usuarios, que no existe). */
export function allowed(permission) {
  if (!state.authOn) return permission !== 'gestionar.usuarios' && permission !== 'ver.auditoria';
  return !!state.user && state.user.permissions.includes(permission);
}

export function setTeam(id) {
  localStorage.setItem(TEAM_KEY, id);
  state.teamId = id;
}

async function request(method, url, body) {
  const res = await window.fetch(url, {
    method,
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
export const api = request;

// ---------------------------------------------------------------- fetch con equipo

const TEAM_PATH = /^(qa\/|api\/qa\/|api\/live)/;

/** Añade el equipo activo a las rutas del repo de pruebas (?team=) y a los POST de lanzamiento. */
function installFetch() {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    let target = input;
    let options = init;
    if (typeof input === 'string' && TEAM_PATH.test(input) && state.teamId) {
      if (!/[?&]team=/.test(input))
        target = `${input}${input.includes('?') ? '&' : '?'}team=${encodeURIComponent(state.teamId)}`;
      if (init.method === 'POST' && typeof init.body === 'string') {
        try {
          options = { ...init, body: JSON.stringify({ team: state.teamId, ...JSON.parse(init.body) }) };
        } catch {
          /* cuerpo que no es JSON: se envía igual */
        }
      }
    }
    const res = await original(target, options);
    if (res.status === 401 && state.authOn && typeof input === 'string' && !input.startsWith('api/auth/')) {
      showLogin().then(() => location.reload());
    }
    return res;
  };
}

// ---------------------------------------------------------------- inicio de sesión

function showLogin() {
  loginPromise ??= new Promise((resolve) => {
    const dialog = $('login-dialog');
    const form = $('login-form');
    const msg = $('login-msg');
    dialog.addEventListener('cancel', (e) => e.preventDefault());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.textContent = '';
      try {
        const { user } = await request('POST', 'api/auth/login', {
          username: $('login-user').value,
          password: $('login-pass').value,
        });
        state.user = user;
        $('login-pass').value = '';
        dialog.close();
        resolve(user);
      } catch (err) {
        msg.textContent = err.message;
        $('login-pass').select();
      }
    });
    dialog.showModal();
    $('login-user').focus();
  });
  return loginPromise;
}

export async function initSession() {
  installFetch();
  const config = await request('GET', 'api/config').catch(() => ({}));
  state.authOn = !!config.auth;
  if (state.authOn) {
    try {
      state.user = (await request('GET', 'api/auth/me')).user;
    } catch {
      await showLogin();
    }
  }
  try {
    state.teams = (await request('GET', 'api/teams')).teams;
  } catch {
    state.teams = [];
  }
  const saved = localStorage.getItem(TEAM_KEY);
  state.teamId =
    state.teams.find((t) => t.id === saved)?.id ||
    state.teams.find((t) => t.testsRepo)?.id ||
    state.teams[0]?.id ||
    null;
  applyAccess();
  return state;
}

/** Oculta del menú lo que la persona no puede usar y muestra quién es. */
function applyAccess() {
  for (const node of document.querySelectorAll('[data-perm]')) {
    node.classList.toggle('hidden', !allowed(node.dataset.perm));
  }
  const box = $('user-box');
  if (state.authOn && state.user) {
    box.classList.remove('hidden');
    $('user-name').textContent = state.user.name;
    $('user-role').textContent = state.user.role;
  }
  const select = $('team-select');
  select.closest('.team-switch').classList.toggle('hidden', state.teams.length < 2);
  select.innerHTML = state.teams
    .map((t) => `<option value="${t.id}">${t.name}${t.sample ? ' (muestra)' : ''}</option>`)
    .join('');
  select.value = state.teamId || '';
  select.addEventListener('change', () => {
    setTeam(select.value);
    location.reload();
  });
  $('logout-btn').addEventListener('click', async () => {
    await request('POST', 'api/auth/logout', {}).catch(() => {});
    location.reload();
  });
  $('password-btn').addEventListener('click', changePassword);
}

async function changePassword() {
  const actual = window.prompt('Contraseña actual');
  if (!actual) return;
  const nueva = window.prompt('Contraseña nueva (mínimo 10 caracteres)');
  if (!nueva) return;
  try {
    await request('POST', 'api/auth/password', { actual, nueva });
    window.alert('Contraseña cambiada.');
  } catch (err) {
    window.alert(err.message);
  }
}

export { canDo };
