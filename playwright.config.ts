import { defineConfig, devices } from '@playwright/test';
import { env } from './config/environments';

/**
 * Configuración principal de Playwright.
 * Proyectos:
 *  - chromium / firefox / webkit: UI y E2E en escritorio (tests/e2e, tests/visual, tests/a11y)
 *  - mobile-chrome / mobile-safari: emulación de dispositivos (tests/mobile + tests marcados con @mobile)
 *  - api: pruebas de API sin navegador (tests/api)
 * BrowserStack usa su propio archivo: playwright.browserstack.config.ts
 */
const UI_TESTS = /tests[\\/](e2e|visual|a11y)[\\/].*\.spec\.(ts|js)$/;
const MOBILE_TESTS = /tests[\\/](mobile|e2e)[\\/].*\.spec\.(ts|js)$/;

export default defineConfig({
  testDir: './tests',
  timeout: env.timeouts.test,
  expect: { timeout: env.timeouts.expect },
  fullyParallel: true,
  forbidOnly: env.isCI,
  retries: env.isCI ? 2 : 0,
  workers: env.isCI ? 2 : undefined,
  outputDir: 'test-results',

  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['junit', { outputFile: 'reports/junit/results.xml' }],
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
    { name: 'chromium', testMatch: UI_TESTS, use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testMatch: UI_TESTS, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: UI_TESTS, use: { ...devices['Desktop Safari'] } },

    // ---------- Mobile (emulación) ----------
    { name: 'mobile-chrome', testMatch: MOBILE_TESTS, grep: /@mobile/, use: { ...devices['Pixel 7'] } },
    { name: 'mobile-safari', testMatch: MOBILE_TESTS, grep: /@mobile/, use: { ...devices['iPhone 15'] } },

    // ---------- API ----------
    {
      name: 'api',
      testMatch: /tests[\\/]api[\\/].*\.spec\.(ts|js)$/,
      use: { baseURL: env.apiBaseUrl, extraHTTPHeaders: { Accept: 'application/json' } },
    },
  ],
});
