import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

/**
 * Configuración para correr en BrowserStack (dispositivos y navegadores reales).
 * Solo configuración por ahora: necesita BROWSERSTACK_USERNAME y BROWSERSTACK_ACCESS_KEY.
 * Las plataformas (dispositivos, SO, navegadores) se definen en browserstack.yml.
 * Ejecutar con: npm run test:browserstack
 */
if (!process.env.BROWSERSTACK_USERNAME || !process.env.BROWSERSTACK_ACCESS_KEY) {
  throw new Error(
    'Faltan BROWSERSTACK_USERNAME y/o BROWSERSTACK_ACCESS_KEY. Defínelos en .env o en los secrets del CI.',
  );
}

export default defineConfig({
  ...baseConfig,
  // El SDK de BrowserStack reparte las pruebas en las plataformas de browserstack.yml,
  // así que aquí basta con un único proyecto que tome las pruebas de UI y mobile.
  projects: [
    {
      name: 'browserstack',
      testMatch: /tests[\\/](e2e|mobile)[\\/].*\.spec\.(ts|js)$/,
    },
  ],
  workers: 5,
});
