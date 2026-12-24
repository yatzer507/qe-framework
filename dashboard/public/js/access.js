/**
 * Roles y permisos del dashboard. Es código puro (sin DOM ni Worker): lo usan el Worker para
 * hacer cumplir los permisos y la página para mostrar solo lo que cada persona puede usar.
 * Lo que decide es siempre el Worker; ocultar un botón en la página es solo comodidad.
 */

export const PERMISSIONS = {
  'ver.metricas': 'Ver métricas, historias y resultados',
  'ver.codigo': 'Ver casos, código y evidencia',
  'ver.portafolio': 'Ver la vista panorámica de varios equipos',
  'lanzar.ejecucion': 'Lanzar ejecuciones de pruebas',
  'lanzar.generacion': 'Generar pruebas desde Jira',
  'ver.auditoria': 'Ver el registro de auditoría',
  'gestionar.usuarios': 'Crear, editar y desactivar usuarios',
};

export const ROLES = {
  admin: {
    label: 'Administración',
    detail: 'Gestiona usuarios y ve todo.',
    permissions: Object.keys(PERMISSIONS),
    allTeams: true,
  },
  lider: {
    label: 'Liderazgo',
    detail: 'Vista panorámica de sus equipos y decisiones de salida; no lanza pruebas.',
    permissions: ['ver.metricas', 'ver.codigo', 'ver.portafolio', 'ver.auditoria'],
    allTeams: false,
  },
  qe: {
    label: 'Ingeniería de calidad',
    detail: 'Opera su equipo por sprint: ejecuta, genera y revisa.',
    permissions: ['ver.metricas', 'ver.codigo', 'lanzar.ejecucion', 'lanzar.generacion'],
    allTeams: false,
  },
  lector: {
    label: 'Lectura',
    detail: 'Solo ve métricas de sus equipos.',
    permissions: ['ver.metricas'],
    allTeams: false,
  },
};

export const ROLE_IDS = Object.keys(ROLES);
export const ALL_TEAMS = '*';

export function defaultPermissions(role) {
  return [...(ROLES[role]?.permissions || [])];
}

/** Permisos efectivos: los del usuario si los personalizó, si no los de su rol. Admin siempre tiene todos. */
export function effectivePermissions(user) {
  if (!user || user.active === false) return [];
  if (user.role === 'admin') return defaultPermissions('admin');
  const list = Array.isArray(user.permissions) ? user.permissions : defaultPermissions(user.role);
  return list.filter((p) => p in PERMISSIONS);
}

export function teamsOf(user) {
  if (!user || user.active === false) return [];
  if (user.role === 'admin') return [ALL_TEAMS];
  return Array.isArray(user.teams) ? user.teams : [];
}

export function canSeeTeam(user, teamId) {
  const teams = teamsOf(user);
  return teams.includes(ALL_TEAMS) || teams.includes(teamId);
}

/** ¿Puede esta persona hacer `permission` (sobre `teamId`, si la acción es de un equipo)? */
export function can(user, permission, teamId) {
  if (!effectivePermissions(user).includes(permission)) return false;
  return teamId === undefined ? true : canSeeTeam(user, teamId);
}

export function visibleTeams(user, teams) {
  return teams.filter((t) => canSeeTeam(user, t.id));
}

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;

const text = (value, max) =>
  String(value ?? '')
    .trim()
    .slice(0, max);

function normUsername(value) {
  const username = text(value, 64).toLowerCase();
  if (!USERNAME.test(username))
    throw new Error('El usuario debe tener 3 a 32 caracteres: letras, números, punto, guion o guion bajo');
  return username;
}

function normPermissions(list) {
  if (list === null) return null;
  if (!Array.isArray(list)) throw new Error('Los permisos deben ser una lista');
  const unknown = list.filter((p) => !(p in PERMISSIONS));
  if (unknown.length) throw new Error(`Permiso desconocido: ${unknown[0]}`);
  return [...new Set(list)];
}

function normTeams(list) {
  if (!Array.isArray(list)) throw new Error('Los equipos deben ser una lista');
  return [...new Set(list.map((t) => String(t).trim()).filter(Boolean))];
}

function normPassword(value) {
  const pw = String(value);
  if (pw.length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres');
  if (pw.length > 200) throw new Error('La contraseña es demasiado larga');
  return pw;
}

function normName(value) {
  const name = text(value, 80);
  if (!name) throw new Error('Falta el nombre');
  return name;
}

function normRole(value) {
  if (!ROLE_IDS.includes(value)) throw new Error(`Rol no válido (${ROLE_IDS.join(', ')})`);
  return value;
}

/** Campo -> normalizador. En un alta se exigen username, name y role; en un cambio parcial, solo lo que viene. */
const FIELDS = {
  username: normUsername,
  name: normName,
  role: normRole,
  teams: normTeams,
  permissions: normPermissions,
  active: Boolean,
  password: normPassword,
};
const REQUIRED = ['username', 'name', 'role'];

/** Valida y normaliza los datos de un usuario (alta o cambio). Lanza Error con un mensaje en español. */
export function normalizeUserInput(input, { partial = false } = {}) {
  const out = {};
  for (const [field, normalize] of Object.entries(FIELDS)) {
    const needed = !partial && REQUIRED.includes(field);
    if (input[field] === undefined && !needed) continue;
    out[field] = normalize(input[field]);
  }
  return out;
}

/** Datos del usuario seguros para enviar a la página (nunca el hash). */
export function publicUser(user) {
  return {
    username: user.username,
    name: user.name,
    role: user.role,
    active: user.active !== false,
    teams: teamsOf(user),
    permissions: effectivePermissions(user),
    customPermissions: Array.isArray(user.permissions),
  };
}
