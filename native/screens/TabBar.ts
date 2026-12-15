import { $ } from '@wdio/globals';

/** Barra de pestañas inferior de la app. */
export const TabBar = {
  async open(tab: 'Home' | 'Webview' | 'Login' | 'Forms' | 'Swipe' | 'Drag'): Promise<void> {
    const button = $(`~${tab}`);
    await button.waitForDisplayed({ timeout: 30_000 });
    await button.click();
  },
};
