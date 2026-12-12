import { test, expect } from '../../src/fixtures/test';
import { AuthUserSchema } from '../../src/api';
import { users } from '../../src/data';
import { tagTest } from '../../src/utils/allure';

test.describe('API - Autenticación', () => {
  test.beforeEach(async () => {
    await tagTest({ epic: 'API', feature: 'Autenticación', severity: 'critical' });
  });

  test('login válido devuelve tokens @smoke @contract', async ({ authApi }) => {
    const body = await authApi.loginAndStoreToken(users.api.username, users.api.password);
    expect(body.username).toBe(users.api.username);
  });

  test('login inválido devuelve 400 @regression', async ({ authApi }) => {
    const res = await authApi.login(users.api.username, 'clave-incorrecta');
    expect(res.status()).toBe(400);
    expect((await res.json()).message).toMatch(/invalid credentials/i);
  });

  test('con token se obtiene el usuario actual @regression @contract', async ({ authApi }) => {
    await authApi.loginAndStoreToken(users.api.username, users.api.password);
    const me = AuthUserSchema.parse(await authApi.json(await authApi.me()));
    expect(me.username).toBe(users.api.username);
  });

  test('sin token el recurso protegido devuelve 401 @regression @security', async ({ authApi }) => {
    const res = await authApi.me();
    expect(res.status()).toBe(401);
  });
});
