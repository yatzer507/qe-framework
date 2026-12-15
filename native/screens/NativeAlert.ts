import { $, driver } from '@wdio/globals';

/**
 * Diálogo nativo del sistema (Alert de Android o UIAlertController de iOS).
 * Android expone el título y el mensaje como elementos; en iOS se lee con el endpoint de alertas de Appium.
 */
export const NativeAlert = {
  async waitForDisplayed(timeout = 15_000): Promise<void> {
    if (driver.isAndroid) {
      await $('id=android:id/alertTitle').waitForDisplayed({ timeout });
      return;
    }
    await driver.waitUntil(async () => await $('-ios class chain:**/XCUIElementTypeAlert').isExisting(), {
      timeout,
      timeoutMsg: 'No apareció el diálogo del sistema',
    });
  },

  async text(): Promise<{ title: string; message: string }> {
    await this.waitForDisplayed();
    if (driver.isAndroid) {
      return {
        title: await $('id=android:id/alertTitle').getText(),
        message: await $('id=android:id/message').getText(),
      };
    }
    const [title = '', ...rest] = (await driver.getAlertText()).split('\n');
    return { title, message: rest.join('\n') };
  },

  async accept(): Promise<void> {
    if (driver.isAndroid) {
      await $('id=android:id/button1').click();
      return;
    }
    await driver.acceptAlert();
  },
};
