import { $, driver } from '@wdio/globals';

/**
 * Diálogo de la app o del sistema (Alert de Android, UIAlertController de iOS).
 * Se reconoce por sus textos visibles y no por ids internos: así sirve igual con Alert nativo, diálogos de
 * Material o de Expo, en Android e iOS.
 */
const byText = (text: string) =>
  driver.isAndroid
    ? $(`android=new UiSelector().text("${text}")`)
    : $(`-ios predicate string:label == "${text}" OR value == "${text}"`);

export const NativeAlert = {
  /** Texto (título, mensaje o botón) dentro del diálogo, para aserciones con expect. */
  withText(text: string) {
    return byText(text);
  },

  /** Espera a que el diálogo muestre el texto (título o mensaje). */
  async waitForText(text: string, timeout = 15_000): Promise<void> {
    await byText(text).waitForDisplayed({ timeout, timeoutMsg: `No apareció el diálogo con "${text}"` });
  },

  async accept(button = 'OK'): Promise<void> {
    await byText(button).click();
  },

  /** Cierra un diálogo que haya quedado abierto (por una prueba anterior que falló) sin fallar si no hay. */
  async dismissIfPresent(button = 'OK'): Promise<void> {
    const ok = byText(button);
    if (await ok.isExisting()) await ok.click();
  },

  /**
   * Android, recién encendido el emulador, puede mostrar "X no responde" (ANR) encima de la app.
   * "Esperar" lo cierra sin matar ningún proceso. No aplica en iOS.
   */
  async dismissSystemDialogs(): Promise<void> {
    if (!driver.isAndroid) return;
    const wait = $('id=android:id/aerr_wait');
    if (await wait.isExisting()) await wait.click();
  },
};
