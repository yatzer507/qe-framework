import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './BasePage';

export class ProductDetailPage extends BasePage {
  protected readonly path = '/inventory-item.html';

  readonly name: Locator;
  readonly price: Locator;
  readonly addButton: Locator;
  readonly backButton: Locator;

  constructor(page: Page) {
    super(page);
    this.name = this.byTestId('inventory-item-name');
    this.price = this.byTestId('inventory-item-price');
    this.addButton = this.byTestId('add-to-cart');
    this.backButton = this.byTestId('back-to-products');
  }

  async expectProduct(productName: string): Promise<void> {
    await this.expectLoaded();
    await expect(this.name).toHaveText(productName);
  }
}
