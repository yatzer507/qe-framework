import { defineConfig, devices } from '@playwright/test';
import { env } from './config/environments';

/**
 * Configuración principal de Playwright.
 * Proyectos:
 *  - chromium / firefox / webkit: UI y E2E en escritorio (tests/e2e)
 *  - mobile-chrome / mobile-safari: emulación de dispositivos (tests/mobile + tests de e2e marcados con @mobile)
 *  - visual: regresión visual en Chromium (tests/visual)
 *  - a11y: accesibilidad con axe en Chromium (tests/a11y)
 *  - api: pruebas de API sin navegador (tests/api)
 * BrowserStack usa su propio archivo: playwright.browserstack.config.ts
 */
const E2E_TESTS = /tests[\\/]e2e[\\/].*\.spec\.(ts|js)$/;
const MOBILE_TESTS = /tests[\\/](mobile|e2e)[\\/].*\.spec\.(ts|js)$/;

export default defineConfig({
  testDir: './tests',
  timeout: env.timeouts.test,
  expect: {
    timeout: env.timeouts.expect,
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide' },
  },
  // Las líneas base visuales se guardan por proyecto y sistema operativo
  snapshotPathTemplate: '{testDir}/visual/__screenshots__/{platform}/{projectName}/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: env.isCI,
  retries: env.isCI ? 2 : 0,
  workers: env.isCI ? 2 : undefined,
  outputDir: 'test-results',

  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['junit', { outputFile: 'reports/junit/results.xml' }],
    // Lo lee el dashboard (dashboard/) para el historial de ejecuciones
    ['json', { outputFile: 'reports/json/results.json' }],
    [
      'allure-playwright',
      {
        resultsDir: 'allure-results',
        detail: true,
        suiteTitle: true,
        environmentInfo: { entorno: env.name, base_url: env.baseUrl, node: process.version },
      },
    ],
  ],

  use: {
    baseURL: env.baseUrl,
    testIdAttribute: 'data-test',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },

  projects: [
    // ---------- Escritorio ----------
    { name: 'chromium', testMatch: E2E_TESTS, use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testMatch: E2E_TESTS, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: E2E_TESTS, use: { ...devices['Desktop Safari'] } },

    // ---------- Mobile (emulación) ----------
    { name: 'mobile-chrome', testMatch: MOBILE_TESTS, grep: /@mobile/, use: { ...devices['Pixel 7'] } },
    { name: 'mobile-safari', testMatch: MOBILE_TESTS, grep: /@mobile/, use: { ...devices['iPhone 15'] } },

    // ---------- Visual y accesibilidad (un solo navegador para resultados estables) ----------
    {
      name: 'visual',
      testMatch: /tests[\\/]visual[\\/].*\.spec\.(ts|js)$/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'a11y',
      testMatch: /tests[\\/]a11y[\\/].*\.spec\.(ts|js)$/,
      use: { ...devices['Desktop Chrome'] },
    },

    // ---------- API ----------
    {
      name: 'api',
      testMatch: /tests[\\/]api[\\/].*\.spec\.(ts|js)$/,
      use: { baseURL: env.apiBaseUrl, extraHTTPHeaders: { Accept: 'application/json' } },
    },
  ],
});
