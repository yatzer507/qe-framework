import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Clase base de todos los Page Objects.
 * Reúne la navegación y las acciones comunes para no repetirlas en cada página.
 */
export abstract class BasePage {
  /** Ruta relativa a BASE_URL de la página (ej. '/inventory.html'). */
  protected abstract readonly path: string;

  constructor(protected readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto(this.path);
  }

  async expectLoaded(): Promise<void> {
    await expect(this.page).toHaveURL(new RegExp(this.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }

  protected byTestId(id: string): Locator {
    return this.page.getByTestId(id);
  }

  async pageTitle(): Promise<string> {
    return this.page.title();
  }
}
