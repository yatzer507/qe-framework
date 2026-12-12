# qe-framework

Framework de QA para pruebas funcionales con **Playwright** (TypeScript y JavaScript) y de rendimiento con **k6**.

> Estado: **paso 1 de 4, base del framework.** Incluye la estructura, la configuración y pruebas de humo de ejemplo.
> Las suites completas (UI/E2E, API, visual, accesibilidad, mobile), los escenarios de k6 y el CI llegan en los pasos 2 a 4.

## Requisitos

- Node.js 20 o superior (recomendado 22, ver `.nvmrc`)
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) para las pruebas de rendimiento

## Instalación

```bash
npm ci
npm run install:browsers
cp .env.example .env   # opcional: para sobrescribir valores locales
```

## Estructura

```
qe-framework/
├── config/
│   ├── environments.ts          # carga y valida la config según TEST_ENV
│   └── env/{dev,qa,staging}.env # valores por entorno (sin secretos)
├── src/
│   ├── pages/                   # Page Objects (BasePage + páginas)
│   ├── fixtures/test.ts         # fixtures: inyecta Page Objects, sesión iniciada y cliente de API
│   ├── api/ApiClient.ts         # cliente base para pruebas de API
│   ├── data/                    # datos estáticos (JSON) y factories dinámicas (Faker)
│   └── utils/allure.ts          # helpers para enriquecer el reporte de Allure
├── tests/
│   ├── e2e/                     # UI y flujos de punta a punta (.spec.ts o .spec.js)
│   ├── api/                     # pruebas de API
│   ├── mobile/                  # pruebas exclusivas de mobile
│   ├── visual/                  # regresión visual (paso 2)
│   └── a11y/                    # accesibilidad con axe (paso 2)
├── k6/                          # rendimiento: config, lib, scenarios, results
├── playwright.config.ts         # configuración principal y proyectos
├── playwright.browserstack.config.ts
└── browserstack.yml             # dispositivos y navegadores de BrowserStack
```

## Ejecutar pruebas

| Comando                                          | Qué hace                                   |
| ------------------------------------------------ | ------------------------------------------ |
| `npm test`                                       | Todo, en el entorno por defecto (`qa`)     |
| `npm run test:dev` / `test:qa` / `test:staging`  | Todo, en un entorno concreto               |
| `npm run test:e2e`                               | UI en Chromium, Firefox y WebKit           |
| `npm run test:chromium`                          | UI solo en Chromium (lo más rápido)        |
| `npm run test:api`                               | Solo API                                   |
| `npm run test:mobile`                            | Emulación mobile (Pixel 7 y iPhone 15)     |
| `npm run test:smoke`                             | Solo las marcadas con `@smoke`             |
| `npm run test:headed` / `test:debug` / `test:ui` | Con navegador visible, depurador o modo UI |
| `npm run test:browserstack`                      | En BrowserStack (requiere credenciales)    |

## Entornos

Se elige con `TEST_ENV` (`dev`, `qa` o `staging`; por defecto `qa`). Cada entorno tiene su archivo en `config/env/`.
Prioridad: variables del sistema o del CI > `.env` local > `config/env/<entorno>.env`.
Los secretos nunca van en `config/env/`: van en `.env` (no se versiona) o en los secrets del CI.

## Escribir una prueba

Importa `test` y `expect` desde los fixtures, no desde `@playwright/test`:

```ts
import { test, expect } from '../../src/fixtures/test';

test('agrega un producto @smoke', async ({ loggedInPage }) => {
  await loggedInPage.addToCart('Sauce Labs Backpack');
  await loggedInPage.expectCartCount(1);
});
```

En JavaScript funciona igual con `require` (ver `tests/e2e/cart.spec.js`).

**Convenciones**

- Selectores y acciones viven en los Page Objects; las pruebas solo describen el flujo.
- Localizadores por `data-test` (`getByTestId`) o por rol (`getByRole`). Evita CSS y XPath frágiles.
- Tags en el título: `@smoke` para lo crítico y rápido, `@mobile` para que también corra en los proyectos mobile.
- Datos estables en `src/data/*.json`; datos únicos con las factories (`buildCustomer()`). Para reproducir un fallo con los mismos datos: `FAKER_SEED=123`.

## Mobile

- **Emulación** (listo): proyectos `mobile-chrome` (Pixel 7) y `mobile-safari` (iPhone 15). Corren `tests/mobile` y las pruebas de `tests/e2e` marcadas con `@mobile`.
- **BrowserStack** (solo configurado): dispositivos y navegadores en `browserstack.yml`. Para activarlo, define `BROWSERSTACK_USERNAME` y `BROWSERSTACK_ACCESS_KEY` en `.env` o en el CI y ejecuta `npm run test:browserstack`.

## Reportes

| Reporte            | Dónde                               | Cómo verlo                                                   |
| ------------------ | ----------------------------------- | ------------------------------------------------------------ |
| HTML de Playwright | `reports/html`                      | `npm run report:html`                                        |
| Allure             | `allure-results` → `reports/allure` | `npm run report:allure` y luego `npm run report:allure:open` |
| JUnit (para CI)    | `reports/junit/results.xml`         | lo leen las herramientas de CI                               |

Allure usa la CLI de Allure 3 (paquete `allure` de npm), así que no necesita Java.
En los fallos se guardan trace, captura y video (`npx playwright show-trace <archivo>`).

## Calidad del código

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint (incluye reglas de Playwright)
npm run format      # Prettier
```

## Rendimiento

Ver [`k6/README.md`](k6/README.md).

## App de demostración

Las pruebas de ejemplo usan apps públicas: [Sauce Demo](https://www.saucedemo.com) para UI y [DummyJSON](https://dummyjson.com) para API.
Para apuntar a tu aplicación, cambia `BASE_URL` y `API_BASE_URL` en `config/env/` y crea tus Page Objects en `src/pages/`.
