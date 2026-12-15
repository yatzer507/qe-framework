import { $ } from '@wdio/globals';
import { BaseScreen } from './BaseScreen';

/** Pantalla de formularios: campo de texto, interruptor, lista y botones. */
class FormsScreenObject extends BaseScreen {
  protected readonly screenSelector = '~Forms-screen';

  get input() {
    return $('~text-input');
  }
  get inputResult() {
    return $('~input-text-result');
  }
  get switchControl() {
    return $('~switch');
  }
  get switchText() {
    return $('~switch-text');
  }

  async type(text: string): Promise<void> {
    await this.input.setValue(text);
    await this.hideKeyboard();
  }
}

export const FormsScreen = new FormsScreenObject();
