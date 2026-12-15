import { $, driver } from '@wdio/globals';

/**
 * Base de los Screen Objects (el equivalente a los Page Objects de la web).
 * Los selectores viven solo aquí y en las pantallas: preferir accessibility id (`~id`), que funciona igual en
 * Android e iOS. Para textos visibles se usa UiSelector en Android y predicate string en iOS.
 */
export abstract class BaseScreen {
  /** Elemento que confirma que la pantalla está visible. */
  protected abstract readonly screenSelector: string;

  get screen() {
    return $(this.screenSelector);
  }

  async waitForDisplayed(timeout = 20_000): Promise<void> {
    await this.screen.waitForDisplayed({ timeout });
  }

  /** Elemento por su texto visible, en la sintaxis de cada plataforma. */
  byText(text: string) {
    const escaped = text.replace(/"/g, '\\"');
    return driver.isAndroid
      ? $(`android=new UiSelector().text("${escaped}")`)
      : $(`-ios predicate string:label == "${escaped}" OR value == "${escaped}"`);
  }

  /** Oculta el teclado si está abierto (en pantallas cortas tapa los botones). */
  async hideKeyboard(): Promise<void> {
    if (await driver.isKeyboardShown()) await driver.hideKeyboard();
  }
}
