import { expect } from '@wdio/globals';
import { addEpic, addFeature, addSeverity } from '@wdio/allure-reporter';
import { LoginScreen, NativeAlert, TabBar } from '../screens';
import { messages, nativeUser } from '../config/data';

describe('App nativa: inicio de sesión @native', () => {
  beforeEach(async () => {
    await addEpic('App nativa');
    await addFeature('Inicio de sesión');
    await TabBar.open('Login');
    await LoginScreen.waitForDisplayed();
  });

  it('inicia sesión con credenciales válidas @smoke', async () => {
    await addSeverity('critical');
    await LoginScreen.login(nativeUser('estandar'));

    await expect(NativeAlert.withText(messages.login.exitoTitulo)).toBeDisplayed();
    await expect(NativeAlert.withText(messages.login.exitoMensaje)).toBeDisplayed();
    await NativeAlert.accept();
  });

  it('rechaza un correo con formato inválido @regression', async () => {
    await LoginScreen.login(nativeUser('correoInvalido'));
    await expect(LoginScreen.validation(messages.login.correoInvalido)).toBeDisplayed();
  });

  it('exige al menos 8 caracteres de clave (7 se rechazan) @regression', async () => {
    await LoginScreen.login(nativeUser('claveCorta'));
    await expect(LoginScreen.validation(messages.login.claveCorta)).toBeDisplayed();
  });

  it('acepta una clave de exactamente 8 caracteres @regression', async () => {
    await LoginScreen.login(nativeUser('claveMinima'));
    await expect(NativeAlert.withText(messages.login.exitoMensaje)).toBeDisplayed();
    await NativeAlert.accept();
  });

  it('el registro exige repetir la misma clave @regression', async () => {
    const user = nativeUser('estandar');
    await LoginScreen.signUp(user, `${user.password}x`);
    await expect(LoginScreen.validation(messages.login.clavesDistintas)).toBeDisplayed();
  });
});
