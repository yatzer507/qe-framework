import { test, expect } from '../../src/fixtures/test';
import { buildCustomer, products } from '../../src/data';
import { scanA11y, summarize } from '../../src/utils/a11y';

/**
 * Accesibilidad con axe-core (WCAG 2.1 A/AA).
 * Bloquean la prueba las violaciones de impacto "critical" y "serious".
 * Las conocidas de la app de demo se listan en KNOWN_ISSUES con su motivo; quítalas cuando se corrijan.
 */
const BLOCKING = new Set(['critical', 'serious']);
// Lista vacía a propósito: se llena solo cuando la app de demo tenga violaciones conocidas.
const KNOWN_ISSUES: string[] = [];

async function expectNoBlockingViolations(violations: Awaited<ReturnType<typeof scanA11y>>) {
  // eslint-disable-next-line sonarjs/no-empty-collection -- KNOWN_ISSUES vacía a propósito (ver arriba)
  const blocking = violations.filter((v) => BLOCKING.has(v.impact ?? '') && !KNOWN_ISSUES.includes(v.id));
  expect(summarize(blocking), 'Violaciones de accesibilidad bloqueantes').toEqual([]);
}

test.describe('Accesibilidad @a11y', () => {
  test('login', async ({ loginPage, page }, testInfo) => {
    await loginPage.goto();
    await expectNoBlockingViolations(await scanA11y(page, testInfo));
  });

  test('catálogo', async ({ loggedInPage, page }, testInfo) => {
    await expect(loggedInPage.items).toHaveCount(6);
    await expectNoBlockingViolations(await scanA11y(page, testInfo));
  });

  test('carrito y checkout', async ({ loggedInPage, cartPage, checkoutPage, page }, testInfo) => {
    await loggedInPage.addToCart(products.backpack);
    await loggedInPage.header.openCart();
    await expectNoBlockingViolations(await scanA11y(page, testInfo));

    await cartPage.checkout();
    await expectNoBlockingViolations(await scanA11y(page, testInfo));

    await checkoutPage.fillCustomer(buildCustomer());
    await expectNoBlockingViolations(await scanA11y(page, testInfo));
  });

  test('el login se puede usar solo con teclado', async ({ loginPage, inventoryPage, page }) => {
    await loginPage.goto();
    await loginPage.username.focus();
    await page.keyboard.type('standard_user');
    await page.keyboard.press('Tab');
    await page.keyboard.type('secret_sauce');
    await page.keyboard.press('Enter');
    await inventoryPage.expectLoaded();
  });
});
