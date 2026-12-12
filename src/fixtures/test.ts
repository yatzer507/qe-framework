import { test as base, expect } from '@playwright/test';
import { InventoryPage, LoginPage } from '../pages';
import { ApiClient } from '../api/ApiClient';
import { env } from '../../config/environments';

/**
 * Fixtures del framework: las pruebas reciben Page Objects y utilidades ya creados.
 * Importa siempre `test` y `expect` desde aquí, no desde '@playwright/test'.
 */
type Fixtures = {
  loginPage: LoginPage;
  inventoryPage: InventoryPage;
  /** Página con sesión iniciada como usuario estándar. */
  loggedInPage: InventoryPage;
  api: ApiClient;
};

export const test = base.extend<Fixtures>({
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },

  inventoryPage: async ({ page }, use) => {
    await use(new InventoryPage(page));
  },

  loggedInPage: async ({ page }, use) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.login(env.users.standard.username, env.users.standard.password);
    const inventory = new InventoryPage(page);
    await inventory.expectLoaded();
    await use(inventory);
  },

  api: async ({ request }, use) => {
    await use(new ApiClient(request));
  },
});

export { expect, env };
