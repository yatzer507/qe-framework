import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import sonarjs from 'eslint-plugin-sonarjs';

export default tseslint.config(
  {
    ignores: [
      'node_modules',
      'dashboard-data',
      'site',
      'reports',
      'allure-results',
      'test-results',
      'playwright-report',
      'k6/results',
      // Skills oficiales de k6 (k6 x agent init): plantillas de terceros
      '.claude/skills',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  {
    // Calidad y mantenibilidad (SonarJS): complejidad, duplicados, código muerto y bugs comunes.
    ...sonarjs.configs.recommended,
    rules: {
      ...sonarjs.configs.recommended.rules,
      'sonarjs/cognitive-complexity': ['error', 20],
      'sonarjs/todo-tag': 'warn',
      'sonarjs/no-nested-template-literals': 'off',
      'sonarjs/no-nested-conditional': 'off',
      complexity: ['error', 20],
      'max-depth': ['error', 4],
      'max-params': ['error', 5],
    },
  },
  {
    files: ['**/*.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // Las aserciones viven en los page objects (métodos expect*), que SonarJS no ve.
    files: ['tests/**/*.{ts,js}'],
    rules: { 'sonarjs/assertions-in-tests': 'off' },
  },
  {
    // Herramientas locales y de CI que lanzan npx/k6 desde el PATH del runner (no código de producción).
    files: ['dashboard/server.js', 'dashboard/scripts/**/*.js', 'tools/**/*.mjs'],
    rules: { 'sonarjs/no-os-command-from-path': 'off' },
  },
  {
    files: ['tests/**/*.{ts,js}'],
    ...playwright.configs['flat/recommended'],
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // Los métodos expect* de los Page Objects cuentan como aserciones
      'playwright/no-skipped-test': ['warn', { allowConditional: true }],
      'playwright/expect-expect': ['warn', { assertFunctionPatterns: ['^expect', '\\.expect[A-Z]\\w*$'] }],
    },
  },
  {
    files: ['dashboard/public/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['k6/**/*.js'],
    languageOptions: {
      globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly', open: 'readonly' },
    },
  },
  prettier,
);
