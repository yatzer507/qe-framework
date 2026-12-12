import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './BasePage';

export class CartPage extends BasePage {
  protected readonly path = '/cart.html';

  readonly items: Locator;
  readonly checkoutButton: Locator;
  readonly continueShoppingButton: Locator;

  constructor(page: Page) {
    super(page);
    this.items = this.byTestId('inventory-item');
    this.checkoutButton = this.byTestId('checkout');
    this.continueShoppingButton = this.byTestId('continue-shopping');
  }

  async expectItems(productNames: string[]): Promise<void> {
    await expect(this.items).toHaveCount(productNames.length);
    for (const name of productNames) await expect(this.items.filter({ hasText: name })).toBeVisible();
  }

  async remove(productName: string): Promise<void> {
    await this.items
      .filter({ hasText: productName })
      .getByRole('button', { name: /remove/i })
      .click();
  }

  async checkout(): Promise<void> {
    await this.checkoutButton.click();
  }
}
