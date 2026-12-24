/** Vista "Usuarios y permisos" (solo administración): alta, edición, equipos, permisos y auditoría. */
import { escapeHtml } from './chart.js';
import { PERMISSIONS, ROLES } from './access.js';
import { api, session } from './session.js';

const $ = (id) => document.getElementById(id);
const esc = escapeHtml;
let users = [];
let editing = null;

const roleLabel = (id) => ROLES[id]?.label || id;
const teamsText = (u) =>
  u.teams.includes('*')
    ? 'Todos'
    : u.teams.map((t) => session.teams.find((x) => x.id === t)?.name || t).join(', ') || '—';

function formHtml(u) {
  const isNew = !u;
  const user = u || {
    username: '',
    name: '',
    role: 'qe',
    teams: [],
    permissions: [],
    customPermissions: false,
    active: true,
  };
  const perms = user.customPermissions ? user.permissions : ROLES[user.role].permissions;
  return `<form id="user-form" class="user-form" novalidate>
    <h3>${isNew ? 'Nuevo usuario' : `Editar ${esc(user.username)}`}</h3>
    <label class="field"><span>Usuario</span><input name="username" value="${esc(user.username)}" ${isNew ? '' : 'readonly'} autocomplete="off" /></label>
    <label class="field"><span>Nombre</span><input name="name" value="${esc(user.name)}" autocomplete="off" /></label>
    <label class="field"><span>Rol</span><select name="role">${Object.entries(ROLES)
      .map(
        ([id, r]) => `<option value="${id}" ${id === user.role ? 'selected' : ''}>${esc(r.label)}</option>`,
      )
      .join('')}</select></label>
    <p class="hint" id="role-detail">${esc(ROLES[user.role].detail)}</p>
    <fieldset class="field"><legend>Equipos</legend>
      <label><input type="checkbox" name="team" value="*" ${user.teams.includes('*') ? 'checked' : ''} /> Todos</label>
      ${session.teams.map((t) => `<label><input type="checkbox" name="team" value="${esc(t.id)}" ${user.teams.includes(t.id) ? 'checked' : ''} /> ${esc(t.name)}</label>`).join('')}
    </fieldset>
    <fieldset class="field"><legend>Permisos <small>(por defecto los del rol)</small></legend>
      <label><input type="checkbox" id="perm-custom" ${user.customPermissions ? 'checked' : ''} /> Personalizar</label>
      ${Object.entries(PERMISSIONS)
        .map(
          ([id, label]) =>
            `<label><input type="checkbox" name="perm" value="${id}" ${perms.includes(id) ? 'checked' : ''} ${user.customPermissions ? '' : 'disabled'} /> ${esc(label)}</label>`,
        )
        .join('')}
    </fieldset>
    <label class="field"><span>${isNew ? 'Contraseña' : 'Contraseña nueva'} <small>(mínimo 10 caracteres${isNew ? '' : '; vacío = no cambia'})</small></span><input type="password" name="password" autocomplete="new-password" /></label>
    ${isNew ? '' : `<label class="field inline"><input type="checkbox" name="active" ${user.active ? 'checked' : ''} /> <span>Activo</span></label>`}
    <p class="notice hidden" id="user-msg" role="status"></p>
    <div class="dialog-actions">${isNew ? '' : '<button type="button" class="btn ghost" id="user-cancel">Cancelar</button>'}<button type="submit" class="btn primary">${isNew ? 'Crear usuario' : 'Guardar cambios'}</button></div>
  </form>`;
}

function collect(form, isNew) {
  const data = Object.fromEntries(new FormData(form));
  const body = {
    username: data.username,
    name: data.name,
    role: data.role,
    teams: [...form.querySelectorAll('[name=team]:checked')].map((c) => c.value),
    permissions: $('perm-custom').checked
      ? [...form.querySelectorAll('[name=perm]:checked')].map((c) => c.value)
      : null,
  };
  if (data.password) body.password = data.password;
  if (!isNew) body.active = form.elements.active.checked;
  return body;
}

function render() {
  $('adm-body').innerHTML = `
    <section class="card" aria-labelledby="adm-users">
      <div class="card-head"><h2 id="adm-users">Usuarios</h2><span class="run-meta">${users.length} en total</span></div>
      <div class="table-wrap"><table class="mini-table"><thead><tr><th scope="col">Usuario</th><th scope="col">Nombre</th><th scope="col">Rol</th><th scope="col">Equipos</th><th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead><tbody>
      ${users.map((u) => `<tr><th scope="row">${esc(u.username)}</th><td>${esc(u.name)}</td><td>${esc(roleLabel(u.role))}${u.customPermissions ? ' <span class="tag">permisos propios</span>' : ''}</td><td>${esc(teamsText(u))}</td><td><span class="tag ${u.active ? 'good' : 'bad'}">${u.active ? 'Activo' : 'Desactivado'}</span></td><td><button type="button" class="btn small ghost" data-edit="${esc(u.username)}">Editar</button></td></tr>`).join('')}
      </tbody></table></div>
    </section>
    <section class="card" id="adm-form">${formHtml(editing && users.find((u) => u.username === editing))}</section>
    <section class="card" aria-labelledby="adm-audit"><div class="card-head"><h2 id="adm-audit">Auditoría</h2><span class="run-meta">últimos movimientos</span></div><div id="adm-audit-body" class="run-meta">Cargando…</div></section>`;
  bind();
  loadAudit();
}

function bind() {
  const form = $('user-form');
  const isNew = !editing;
  form.elements.role.addEventListener('change', () => {
    $('role-detail').textContent = ROLES[form.elements.role.value].detail;
    if (!$('perm-custom').checked) {
      for (const c of form.querySelectorAll('[name=perm]'))
        c.checked = ROLES[form.elements.role.value].permissions.includes(c.value);
    }
  });
  $('perm-custom').addEventListener('change', () => {
    for (const c of form.querySelectorAll('[name=perm]')) c.disabled = !$('perm-custom').checked;
  });
  $('user-cancel')?.addEventListener('click', () => {
    editing = null;
    render();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('user-msg');
    try {
      await api(isNew ? 'POST' : 'PATCH', 'api/admin/users', collect(form, isNew));
      editing = null;
      await load();
    } catch (err) {
      msg.textContent = err.message;
      msg.classList.remove('hidden');
    }
  });
  $('adm-body')
    .querySelectorAll('[data-edit]')
    .forEach((b) =>
      b.addEventListener('click', () => {
        editing = b.dataset.edit;
        render();
        $('adm-form').scrollIntoView({ block: 'center' });
      }),
    );
}

async function loadAudit() {
  const out = $('adm-audit-body');
  try {
    const { entries } = await api('GET', 'api/admin/audit');
    out.innerHTML = entries.length
      ? `<div class="table-wrap"><table class="mini-table"><thead><tr><th scope="col">Cuándo</th><th scope="col">Quién</th><th scope="col">Acción</th><th scope="col">Sobre</th><th scope="col">Detalle</th></tr></thead><tbody>${entries
          .slice(0, 50)
          .map(
            (x) =>
              `<tr><td>${esc(x.at.replace('T', ' ').slice(0, 19))}</td><td>${esc(x.actor)}</td><td>${esc(x.action)}</td><td>${esc(x.target)}</td><td>${esc(x.detail)}</td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : 'Sin movimientos todavía.';
  } catch (err) {
    out.textContent = err.message;
  }
}

async function load() {
  users = (await api('GET', 'api/admin/users')).users;
  render();
}

export async function showAdmin() {
  try {
    await load();
  } catch (err) {
    $('adm-body').innerHTML = `<p class="notice">${esc(err.message)}</p>`;
  }
}
