import { $ } from '@wdio/globals';
import { NativeAlert } from './NativeAlert';

/** Barra de pestañas inferior de la app. */
export const TabBar = {
  async open(tab: 'Home' | 'Webview' | 'Login' | 'Forms' | 'Swipe' | 'Drag'): Promise<void> {
    // Un diálogo abierto tapa las pestañas: se cierra antes de navegar.
    await NativeAlert.dismissSystemDialogs();
    await NativeAlert.dismissIfPresent();
    const button = $(`~${tab}`);
    await button.waitForDisplayed({ timeout: 30_000 });
    await button.click();
  },
};
