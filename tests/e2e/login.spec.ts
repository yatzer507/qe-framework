import { test, expect, env } from '../../src/fixtures/test';
import { users } from '../../src/data';
import { tagTest } from '../../src/utils/allure';

test.describe('Login', () => {
  test.beforeEach(async ({ loginPage }) => {
    await tagTest({ epic: 'Autenticación', feature: 'Login' });
    await loginPage.goto();
  });

  test('usuario estándar inicia sesión @smoke @mobile', async ({ loginPage, inventoryPage }) => {
    await tagTest({ severity: 'blocker' });
    await loginPage.login(env.users.standard.username, env.users.standard.password);
    await inventoryPage.expectLoaded();
  });

  test('credenciales inválidas muestran error @smoke', async ({ loginPage, page }) => {
    await loginPage.login(users.invalid.username, users.invalid.password);
    await loginPage.expectError(/do not match any user/i);
    await expect(page).toHaveURL(/\/$/);
  });

  test('usuario bloqueado no puede entrar @regression', async ({ loginPage }) => {
    await loginPage.login(env.users.locked.username, env.users.locked.password);
    await loginPage.expectError(/locked out/i);
  });

  // Prueba guiada por datos: un caso por cada combinación de campos vacíos
  const emptyFieldCases = [
    { name: 'sin usuario ni contraseña', username: '', password: '', error: /username is required/i },
    { name: 'sin contraseña', username: 'standard_user', password: '', error: /password is required/i },
    { name: 'sin usuario', username: '', password: 'secret_sauce', error: /username is required/i },
  ];
  for (const c of emptyFieldCases) {
    test(`validación de campos: ${c.name} @regression`, async ({ loginPage }) => {
      await loginPage.login(c.username, c.password);
      await loginPage.expectError(c.error);
    });
  }

  test('cerrar sesión vuelve al login y protege las páginas internas @regression', async ({
    loginPage,
    inventoryPage,
    page,
  }) => {
    await loginPage.login(env.users.standard.username, env.users.standard.password);
    await inventoryPage.expectLoaded();
    await inventoryPage.header.logout();
    await expect(loginPage.loginButton).toBeVisible();

    await page.goto('/inventory.html');
    await loginPage.expectError(/only access '\/inventory.html' when you are logged in/i);
  });
});
