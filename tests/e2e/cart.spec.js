// @ts-check
/**
 * Prueba de ejemplo en JavaScript: el framework acepta .spec.js y .spec.ts por igual.
 * Usa los mismos fixtures y Page Objects que las pruebas en TypeScript.
 */
const { test } = require('../../src/fixtures/test');
const { products } = require('../../src/data');

test.describe('Carrito (JavaScript)', () => {
  test('agregar un producto actualiza el contador @smoke @mobile', async ({ loggedInPage }) => {
    await loggedInPage.addToCart(products.backpack);
    await loggedInPage.expectCartCount(1);
  });
});
