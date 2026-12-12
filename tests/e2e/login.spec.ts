import { test, expect, env } from '../../src/fixtures/test';
import { users } from '../../src/data';
import { tagTest } from '../../src/utils/allure';

/**
 * Prueba de humo de ejemplo (TypeScript). Las suites completas llegan en el paso 2.
 * Tags: @smoke (rápidas y críticas), @mobile (también corre en los proyectos mobile).
 */
test.describe('Login', () => {
  test.beforeEach(async () => {
    await tagTest({ epic: 'Autenticación', feature: 'Login', severity: 'critical' });
  });

  test('usuario estándar inicia sesión @smoke @mobile', async ({ loginPage, inventoryPage }) => {
    await loginPage.goto();
    await loginPage.login(env.users.standard.username, env.users.standard.password);
    await inventoryPage.expectLoaded();
  });

  test('credenciales inválidas muestran error @smoke', async ({ loginPage, page }) => {
    await loginPage.goto();
    await loginPage.login(users.invalid.username, users.invalid.password);
    await loginPage.expectError(/do not match/i);
    await expect(page).toHaveURL(/\/$/);
  });
});
