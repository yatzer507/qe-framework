import { test, expect } from '../../src/fixtures/test';
import { products } from '../../src/data';
import { tagTest } from '../../src/utils/allure';

test.describe('Catálogo de productos', () => {
  test.beforeEach(async () => {
    await tagTest({ epic: 'Compras', feature: 'Catálogo' });
  });

  test('muestra los 6 productos @smoke', async ({ loggedInPage }) => {
    await expect(loggedInPage.items).toHaveCount(6);
  });

  test('ordena por nombre A-Z y Z-A @regression', async ({ loggedInPage }) => {
    await loggedInPage.sortBy('az');
    const az = await loggedInPage.getNames();
    expect(az).toEqual([...az].sort((a, b) => a.localeCompare(b)));

    await loggedInPage.sortBy('za');
    const za = await loggedInPage.getNames();
    expect(za).toEqual([...az].reverse());
  });

  test('ordena por precio ascendente y descendente @regression', async ({ loggedInPage }) => {
    await loggedInPage.sortBy('lohi');
    const asc = await loggedInPage.getPrices();
    expect(asc).toEqual([...asc].sort((a, b) => a - b));

    await loggedInPage.sortBy('hilo');
    const desc = await loggedInPage.getPrices();
    expect(desc).toEqual([...asc].sort((a, b) => b - a));
  });

  test('abre el detalle de un producto y vuelve al catálogo @regression @mobile', async ({
    loggedInPage,
    productPage,
  }) => {
    await loggedInPage.openProduct(products.backpack);
    await productPage.expectProduct(products.backpack);
    await productPage.backButton.click();
    await loggedInPage.expectLoaded();
  });
});
