import { test as base, expect } from '@playwright/test';
import { CartPage, CheckoutPage, Header, InventoryPage, LoginPage, ProductDetailPage } from '../pages';
import { ApiClient, AuthApi, ProductsApi } from '../api';
import { env } from '../../config/environments';

/**
 * Fixtures del framework: las pruebas reciben Page Objects y utilidades ya creados.
 * Importa siempre `test` y `expect` desde aquí, no desde '@playwright/test'.
 */
type Fixtures = {
  loginPage: LoginPage;
  inventoryPage: InventoryPage;
  productPage: ProductDetailPage;
  cartPage: CartPage;
  checkoutPage: CheckoutPage;
  header: Header;
  /** Página con sesión iniciada como usuario estándar. */
  loggedInPage: InventoryPage;
  api: ApiClient;
  authApi: AuthApi;
  productsApi: ProductsApi;
};

export const test = base.extend<Fixtures>({
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  inventoryPage: async ({ page }, use) => use(new InventoryPage(page)),
  productPage: async ({ page }, use) => use(new ProductDetailPage(page)),
  cartPage: async ({ page }, use) => use(new CartPage(page)),
  checkoutPage: async ({ page }, use) => use(new CheckoutPage(page)),
  header: async ({ page }, use) => use(new Header(page)),

  loggedInPage: async ({ page }, use) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.login(env.users.standard.username, env.users.standard.password);
    const inventory = new InventoryPage(page);
    await inventory.expectLoaded();
    await use(inventory);
  },

  api: async ({ request }, use) => use(new ApiClient(request)),
  authApi: async ({ request }, use) => use(new AuthApi(request)),
  productsApi: async ({ request }, use) => use(new ProductsApi(request)),
});

export { expect, env };
