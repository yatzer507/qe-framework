// @ts-check
/**
 * Suite escrita en JavaScript: usa los mismos fixtures y Page Objects que las de TypeScript.
 */
const { test } = require('../../src/fixtures/test');
const { products } = require('../../src/data');

test.describe('Carrito (JavaScript)', () => {
  test('agregar un producto actualiza el contador @smoke @mobile', async ({ loggedInPage }) => {
    await loggedInPage.addToCart(products.backpack);
    await loggedInPage.expectCartCount(1);
  });

  test('agregar varios productos y verlos en el carrito @regression', async ({ loggedInPage, cartPage }) => {
    const selection = [products.backpack, products.bikeLight, products.onesie];
    for (const name of selection) await loggedInPage.addToCart(name);
    await loggedInPage.expectCartCount(selection.length);

    await loggedInPage.header.openCart();
    await cartPage.expectItems(selection);
  });

  test('quitar productos desde el catálogo y desde el carrito @regression', async ({
    loggedInPage,
    cartPage,
  }) => {
    await loggedInPage.addToCart(products.backpack);
    await loggedInPage.addToCart(products.bikeLight);
    await loggedInPage.removeFromCart(products.backpack);
    await loggedInPage.expectCartCount(1);

    await loggedInPage.header.openCart();
    await cartPage.remove(products.bikeLight);
    await cartPage.expectItems([]);
    await loggedInPage.header.expectCartCount(0);
  });

  test('el carrito se mantiene al navegar @regression', async ({ loggedInPage, cartPage, page }) => {
    await loggedInPage.addToCart(products.fleeceJacket);
    await loggedInPage.header.openCart();
    await cartPage.continueShoppingButton.click();
    await page.reload();
    await loggedInPage.expectCartCount(1);
  });
});
