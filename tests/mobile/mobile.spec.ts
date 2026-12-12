import type { Page } from '@playwright/test';
import { test, expect } from '../../src/fixtures/test';
import { products } from '../../src/data';
import { tagTest } from '../../src/utils/allure';

/**
 * Comportamiento específico de mobile. Corre en los proyectos mobile-chrome y mobile-safari
 * (emulación) y en los dispositivos de browserstack.yml.
 */
/** Detecta en tiempo de ejecución si el navegador es táctil (sirve para emulación y dispositivos reales). */
async function isTouchDevice(page: Page): Promise<boolean> {
  return page.evaluate(() => navigator.maxTouchPoints > 0 || 'ontouchstart' in window);
}

test.describe('Mobile @mobile', () => {
  test.beforeEach(async ({ page }) => {
    await tagTest({ epic: 'Mobile', feature: 'Diseño responsive' });
    await page.goto('/');
    test.skip(!(await isTouchDevice(page)), 'Solo aplica en dispositivos táctiles');
  });

  test('el ancho de pantalla es de mobile', async ({ page }) => {
    expect(await page.evaluate(() => window.innerWidth)).toBeLessThan(500);
  });

  test('los productos se muestran en una sola columna', async ({ loggedInPage }) => {
    const first = await loggedInPage.items.nth(0).boundingBox();
    const second = await loggedInPage.items.nth(1).boundingBox();
    expect(first && second).toBeTruthy();
    // En una columna, el segundo producto queda debajo del primero y no a su lado
    expect(second!.y).toBeGreaterThan(first!.y + first!.height - 1);
  });

  test('el menú lateral se abre con un toque y permite cerrar sesión', async ({
    loggedInPage,
    loginPage,
  }) => {
    await loggedInPage.header.menuButton.tap();
    await expect(loggedInPage.header.logoutLink).toBeVisible();
    await loggedInPage.header.logoutLink.tap();
    await expect(loginPage.loginButton).toBeVisible();
  });

  test('agregar al carrito con toques', async ({ loggedInPage, cartPage }) => {
    await loggedInPage.items
      .filter({ hasText: products.backpack })
      .getByRole('button', { name: /add to cart/i })
      .tap();
    await loggedInPage.expectCartCount(1);
    await loggedInPage.header.cartLink.tap();
    await cartPage.expectItems([products.backpack]);
  });
});
