import { $ } from '@wdio/globals';
import { BaseScreen } from './BaseScreen';
import type { NativeUser } from '../config/data';

/** Pantalla de inicio de sesión y registro de la app. */
class LoginScreenObject extends BaseScreen {
  protected readonly screenSelector = '~Login-screen';

  get loginTab() {
    return $('~button-login-container');
  }
  get signUpTab() {
    return $('~button-sign-up-container');
  }
  get email() {
    return $('~input-email');
  }
  get password() {
    return $('~input-password');
  }
  get repeatPassword() {
    return $('~input-repeat-password');
  }
  get loginButton() {
    return $('~button-LOGIN');
  }
  get signUpButton() {
    return $('~button-SIGN UP');
  }

  async login(user: NativeUser): Promise<void> {
    await this.loginTab.click();
    await this.email.setValue(user.email);
    await this.password.setValue(user.password);
    await this.hideKeyboard();
    await this.loginButton.click();
  }

  async signUp(user: NativeUser, repeat = user.password): Promise<void> {
    await this.signUpTab.click();
    await this.email.setValue(user.email);
    await this.password.setValue(user.password);
    await this.repeatPassword.setValue(repeat);
    await this.hideKeyboard();
    await this.signUpButton.click();
  }

  /** Mensaje de validación visible bajo un campo. */
  validation(text: string) {
    return this.byText(text);
  }
}

export const LoginScreen = new LoginScreenObject();
