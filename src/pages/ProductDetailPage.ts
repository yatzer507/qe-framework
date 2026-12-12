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

  /**
   * SauceDemo es una SPA: la URL cambia antes de que se pinte el detalle, y mientras tanto
   * 'inventory-item-name' coincide con las 6 tarjetas del catálogo (violación de strict mode).
   * El botón "Back to products" solo existe en el detalle, así que se espera a que aparezca.
   */
  async expectLoaded(): Promise<void> {
    await super.expectLoaded();
    await expect(this.backButton).toBeVisible();
  }

  async expectProduct(productName: string): Promise<void> {
    await this.expectLoaded();
    await expect(this.name).toHaveText(productName);
  }
}
