import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './BasePage';
import type { CustomerData } from '../data/factories';

/** Flujo de checkout completo: datos del cliente, resumen y confirmación. */
export class CheckoutPage extends BasePage {
  protected readonly path = '/checkout-step-one.html';

  readonly firstName: Locator;
  readonly lastName: Locator;
  readonly postalCode: Locator;
  readonly continueButton: Locator;
  readonly error: Locator;
  readonly summaryItems: Locator;
  readonly subtotal: Locator;
  readonly tax: Locator;
  readonly total: Locator;
  readonly finishButton: Locator;
  readonly completeHeader: Locator;

  constructor(page: Page) {
    super(page);
    this.firstName = this.byTestId('firstName');
    this.lastName = this.byTestId('lastName');
    this.postalCode = this.byTestId('postalCode');
    this.continueButton = this.byTestId('continue');
    this.error = this.byTestId('error');
    this.summaryItems = this.byTestId('inventory-item');
    this.subtotal = this.byTestId('subtotal-label');
    this.tax = this.byTestId('tax-label');
    this.total = this.byTestId('total-label');
    this.finishButton = this.byTestId('finish');
    this.completeHeader = this.byTestId('complete-header');
  }

  async fillCustomer(customer: Partial<CustomerData>): Promise<void> {
    if (customer.firstName !== undefined) await this.firstName.fill(customer.firstName);
    if (customer.lastName !== undefined) await this.lastName.fill(customer.lastName);
    if (customer.postalCode !== undefined) await this.postalCode.fill(customer.postalCode);
    await this.continueButton.click();
  }

  /** Lee un importe de una etiqueta tipo "Item total: $29.99". */
  private async amount(locator: Locator): Promise<number> {
    const text = await locator.innerText();
    return Number(text.replace(/[^0-9.]/g, ''));
  }

  async getTotals(): Promise<{ subtotal: number; tax: number; total: number }> {
    return {
      subtotal: await this.amount(this.subtotal),
      tax: await this.amount(this.tax),
      total: await this.amount(this.total),
    };
  }

  async finish(): Promise<void> {
    await this.finishButton.click();
  }

  async expectOrderComplete(): Promise<void> {
    await expect(this.page).toHaveURL(/checkout-complete\.html/);
    await expect(this.completeHeader).toHaveText(/thank you for your order/i);
  }

  async expectError(message: string | RegExp): Promise<void> {
    await expect(this.error).toContainText(message);
  }
}
