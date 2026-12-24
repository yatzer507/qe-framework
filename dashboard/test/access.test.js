/* eslint-disable sonarjs/no-hardcoded-passwords -- credenciales falsas de prueba */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  can,
  canSeeTeam,
  defaultPermissions,
  effectivePermissions,
  normalizeUserInput,
  publicUser,
  visibleTeams,
} from '../public/js/access.js';

const user = (over = {}) => ({ username: 'ana', name: 'Ana', role: 'qe', teams: ['pagos'], ...over });

describe('permisos por rol', () => {
  test('QE opera su equipo pero no administra', () => {
    const u = user();
    assert.equal(can(u, 'lanzar.ejecucion', 'pagos'), true);
    assert.equal(can(u, 'gestionar.usuarios'), false);
    assert.equal(can(u, 'ver.portafolio'), false);
  });
  test('un QE no opera equipos que no son suyos', () => {
    assert.equal(can(user(), 'lanzar.ejecucion', 'onboarding'), false);
    assert.equal(canSeeTeam(user(), 'onboarding'), false);
  });
  test('liderazgo ve el portafolio pero no lanza pruebas', () => {
    const lider = user({ role: 'lider', teams: ['pagos', 'onboarding'] });
    assert.equal(can(lider, 'ver.portafolio'), true);
    assert.equal(can(lider, 'lanzar.ejecucion', 'pagos'), false);
  });
  test('admin lo puede todo y ve todos los equipos', () => {
    const admin = user({ role: 'admin', teams: [], permissions: [] });
    assert.deepEqual(effectivePermissions(admin), defaultPermissions('admin'));
    assert.equal(can(admin, 'gestionar.usuarios'), true);
    assert.equal(canSeeTeam(admin, 'cualquiera'), true);
  });
  test('los permisos personalizados reemplazan a los del rol', () => {
    const u = user({ permissions: ['ver.metricas'] });
    assert.equal(can(u, 'lanzar.ejecucion', 'pagos'), false);
    assert.equal(can(u, 'ver.metricas', 'pagos'), true);
  });
  test('un permiso desconocido guardado no se concede', () => {
    assert.deepEqual(effectivePermissions(user({ permissions: ['ver.metricas', 'hackear'] })), [
      'ver.metricas',
    ]);
  });
  test('un usuario desactivado o ausente no puede nada', () => {
    assert.equal(can(user({ active: false }), 'ver.metricas'), false);
    assert.equal(can(null, 'ver.metricas'), false);
  });
  test('visibleTeams filtra por equipo asignado', () => {
    const teams = [{ id: 'pagos' }, { id: 'onboarding' }];
    assert.deepEqual(visibleTeams(user(), teams), [{ id: 'pagos' }]);
    assert.equal(visibleTeams(user({ teams: ['*'] }), teams).length, 2);
  });
});

describe('normalizeUserInput', () => {
  const ok = { username: ' Ana.Perez ', name: 'Ana', role: 'qe', password: 'una-clave-larga' };
  test('normaliza usuario y quita duplicados de equipos', () => {
    const out = normalizeUserInput({ ...ok, teams: ['a', 'a', ' b '] });
    assert.equal(out.username, 'ana.perez');
    assert.deepEqual(out.teams, ['a', 'b']);
  });
  test('rechaza rol, usuario y contraseña inválidos', () => {
    assert.throws(() => normalizeUserInput({ ...ok, role: 'root' }), /Rol/);
    assert.throws(() => normalizeUserInput({ ...ok, username: 'a b' }), /usuario/);
    assert.throws(() => normalizeUserInput({ ...ok, password: 'corta' }), /10 caracteres/);
    assert.throws(() => normalizeUserInput({ ...ok, permissions: ['x'] }), /Permiso desconocido/);
  });
  test('en cambios parciales solo exige lo que viene', () => {
    assert.deepEqual(normalizeUserInput({ active: false }, { partial: true }), { active: false });
  });
  test('publicUser nunca expone el hash', () => {
    assert.equal('hash' in publicUser({ ...user(), hash: 'secreto' }), false);
  });
});
