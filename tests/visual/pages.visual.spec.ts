import { test, expect } from '../../src/fixtures/test';
import { products } from '../../src/data';

/**
 * Regresión visual: compara capturas contra la línea base guardada en el repo.
 * Las líneas base se generan en CI (Linux) para que sean estables. Ver README, sección "Regresión visual".
 */
test.describe('Regresión visual @visual', () => {
  test('página de login', async ({ loginPage, page }) => {
    await loginPage.goto();
    await expect(page).toHaveScreenshot('login.png', { fullPage: true });
  });

  test('catálogo de productos', async ({ loggedInPage, page }) => {
    await expect(loggedInPage.items).toHaveCount(6);
    await expect(page).toHaveScreenshot('inventario.png', { fullPage: true });
  });

  test('carrito con productos', async ({ loggedInPage, cartPage, page }) => {
    await loggedInPage.addToCart(products.backpack);
    await loggedInPage.header.openCart();
    await cartPage.expectItems([products.backpack]);
    await expect(page).toHaveScreenshot('carrito.png', { fullPage: true });
  });

  test('componente: tarjeta de producto', async ({ loggedInPage }) => {
    await expect(loggedInPage.items.first()).toHaveScreenshot('tarjeta-producto.png');
  });
});
