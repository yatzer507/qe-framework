import path from 'node:path';
import { attachEvidence } from './support/evidence';

/**
 * Configuración común de las pruebas de apps nativas (WebdriverIO + Appium).
 * Cada destino la extiende: wdio.android.conf.ts y wdio.ios.conf.ts (Appium local, emulador o simulador)
 * y wdio.browserstack.conf.ts (dispositivos reales de BrowserStack App Automate).
 */
const root = path.resolve(__dirname, '..');

export const sharedConfig: Omit<WebdriverIO.Config, 'capabilities'> = {
  runner: 'local',
  rootDir: root,
  specs: [path.join(__dirname, 'specs', '**', '*.spec.ts')],
  // Filtra como en Playwright: npm run test:native -- --mochaOpts.grep @smoke
  maxInstances: 1,
  logLevel: 'warn',
  outputDir: path.join(root, 'reports', 'native', 'logs'),
  bail: 0,
  waitforTimeout: 15_000,
  // Instalar la app y el servidor UiAutomator2 la primera vez es lento.
  connectionRetryTimeout: 480_000,
  connectionRetryCount: 1,
  framework: 'mocha',
  mochaOpts: { ui: 'bdd', timeout: 180_000 },
  reporters: [
    'spec',
    [
      'allure',
      {
        // Mismo directorio que Playwright: un solo reporte Allure con web, API, k6 y nativo.
        outputDir: path.join(root, 'allure-results'),
        disableWebdriverStepsReporting: true,
        disableWebdriverScreenshotsReporting: false,
      },
    ],
  ],
  afterTest: async (_test, _context, result) => {
    await attachEvidence(result.passed);
  },
  // Un beforeEach que falla no pasa por afterTest: sin esto no habría evidencia del motivo.
  afterHook: async (_test, _context, result) => {
    if (result.error) await attachEvidence(false);
  },
};
