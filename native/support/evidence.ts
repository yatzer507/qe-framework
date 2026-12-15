import { driver } from '@wdio/globals';
import { addAttachment } from '@wdio/allure-reporter';

/**
 * Evidencia por prueba, igual que en la web: captura siempre; si falla, además el árbol de la pantalla
 * (page source), que es lo que más ayuda a reparar un selector roto.
 */
export async function attachEvidence(passed: boolean): Promise<void> {
  try {
    await addAttachment('captura', Buffer.from(await driver.takeScreenshot(), 'base64'), 'image/png');
    if (!passed) {
      const source = await driver.getPageSource();
      await addAttachment('pantalla.xml', source, 'application/xml');
      // En el CI el árbol también va al log del job, para reparar selectores sin descargar artefactos.
      if (process.env.CI) console.log(`--- pantalla al fallar ---\n${source.slice(0, 15_000)}`);
    }
  } catch (error) {
    // La sesión puede haberse cerrado (app caída): no se tapa el fallo original de la prueba.
    console.warn(`No se pudo adjuntar la evidencia: ${String(error)}`);
  }
}
