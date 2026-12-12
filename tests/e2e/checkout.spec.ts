import { test, expect } from '../../src/fixtures/test';
import { buildCustomer, checkout, products } from '../../src/data';
import { tagTest } from '../../src/utils/allure';

test.describe('Checkout', () => {
  test.beforeEach(async ({ loggedInPage }) => {
    await tagTest({ epic: 'Compras', feature: 'Checkout', severity: 'critical' });
    await loggedInPage.addToCart(products.backpack);
    await loggedInPage.addToCart(products.boltTShirt);
    await loggedInPage.header.openCart();
  });

  test('compra completa de punta a punta @smoke @mobile', async ({ cartPage, checkoutPage, header }) => {
    await cartPage.checkout();
    await checkoutPage.fillCustomer(buildCustomer());
    await expect(checkoutPage.summaryItems).toHaveCount(2);
    await checkoutPage.finish();
    await checkoutPage.expectOrderComplete();
    await header.expectCartCount(0);
  });

  test('el resumen calcula subtotal, impuesto y total @regression', async ({ cartPage, checkoutPage }) => {
    await cartPage.checkout();
    await checkoutPage.fillCustomer(buildCustomer());

    const { subtotal, tax, total } = await checkoutPage.getTotals();
    expect(subtotal).toBeCloseTo(29.99 + 15.99, 2);
    expect(tax).toBeCloseTo(Math.round(subtotal * checkout.taxRate * 100) / 100, 2);
    expect(total).toBeCloseTo(subtotal + tax, 2);
  });

  for (const { field, message } of checkout.requiredFieldErrors) {
    test(`el campo ${field} es obligatorio @regression`, async ({ cartPage, checkoutPage }) => {
      await cartPage.checkout();
      await checkoutPage.fillCustomer(buildCustomer({ [field]: '' }));
      await checkoutPage.expectError(message);
    });
  }
});
