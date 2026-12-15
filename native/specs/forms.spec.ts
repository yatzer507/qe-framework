import { driver, expect } from '@wdio/globals';
import { addEpic, addFeature } from '@wdio/allure-reporter';
import { FormsScreen, TabBar } from '../screens';
import { messages } from '../config/data';

describe('App nativa: formularios @native', () => {
  beforeEach(async () => {
    await addEpic('App nativa');
    await addFeature('Formularios');
    await TabBar.open('Forms');
    await FormsScreen.waitForDisplayed();
  });

  it('muestra lo que se escribe en el campo de texto @regression', async () => {
    await FormsScreen.type('Hola desde Appium');
    await expect(FormsScreen.inputResult).toHaveText('Hola desde Appium');
  });

  it('el interruptor cambia de estado con un toque @regression', async () => {
    await expect(FormsScreen.switchText).toHaveText(messages.formularios.interruptorApagado);
    await FormsScreen.switchControl.click();
    await expect(FormsScreen.switchText).toHaveText(messages.formularios.interruptorEncendido);
  });

  it('conserva lo escrito al pasar la app a segundo plano y volver @regression', async () => {
    // Texto ASCII: UiAutomator2 no escribe de forma fiable acentos en un TextInput de React Native del emulador.
    await FormsScreen.type('Sigue aqui');
    // Prueba propia de móvil: el sistema pausa la app y la reanuda (ciclo de vida nativo).
    await driver.execute('mobile: backgroundApp', { seconds: 3 });
    await FormsScreen.waitForDisplayed();
    await expect(FormsScreen.inputResult).toHaveText('Sigue aqui');
  });
});
