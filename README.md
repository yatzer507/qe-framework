# qe-framework

Framework de QA para pruebas **funcionales** con Playwright (TypeScript y JavaScript) y de **rendimiento** con k6, con CI en GitHub Actions y reportes HTML y Allure.

| Tipo de prueba                                                          | Herramienta                                                         | Dónde                      | Comando                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------- | --------------------------- |
| UI / E2E (Chromium, Firefox, WebKit)                                    | Playwright                                                          | `tests/e2e`                | `npm run test:e2e`          |
| API y contratos                                                         | Playwright + Zod                                                    | `tests/api`                | `npm run test:api`          |
| Regresión visual                                                        | Playwright (`toHaveScreenshot`)                                     | `tests/visual`             | `npm run test:visual`       |
| Accesibilidad (WCAG 2.1 AA)                                             | axe-core                                                            | `tests/a11y`               | `npm run test:a11y`         |
| Mobile (emulación)                                                      | Playwright (Pixel 7, iPhone 15)                                     | `tests/mobile` + `@mobile` | `npm run test:mobile`       |
| Mobile y navegadores reales                                             | BrowserStack (solo configurado)                                     | `browserstack.yml`         | `npm run test:browserstack` |
| App nativa o híbrida (Android, iOS)                                     | WebdriverIO + Appium 4 (local, emulador, BrowserStack App Automate) | `native/`                  | `npm run test:native`       |
| Rendimiento: smoke, carga, estrés, picos, resistencia, punto de quiebre | k6                                                                  | `k6/`                      | `npm run k6:<escenario>`    |

Guía para agregar pruebas nuevas: [docs/GUIA.md](docs/GUIA.md).
Cómo llevarlo a AWS, Bitbucket u otros CI y endurecer la seguridad (documentado, no implementado): [docs/MIGRACION.md](docs/MIGRACION.md).

## Requisitos

- Node.js 20 o superior (recomendado 22, ver `.nvmrc`)
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) para rendimiento (no es un paquete de npm)

## Instalación

```bash
npm ci
npm run install:browsers
cp .env.example .env   # opcional: para sobrescribir valores locales
```

## Estructura

```text
qe-framework/
├── config/
│   ├── environments.ts          # carga y valida la config según TEST_ENV
│   └── env/{dev,qa,staging}.env # valores por entorno (sin secretos)
├── src/
│   ├── pages/                   # Page Objects (BasePage, páginas y components/)
│   ├── fixtures/test.ts         # fixtures: Page Objects, sesión iniciada y clientes de API
│   ├── api/                     # ApiClient, servicios por dominio y schemas (contratos)
│   ├── data/                    # datos estáticos (JSON) y factories dinámicas (Faker)
│   └── utils/                   # helpers de Allure y accesibilidad
├── tests/
│   ├── e2e/                     # UI y flujos de punta a punta (.spec.ts o .spec.js)
│   ├── api/                     # API y contratos
│   ├── visual/                  # regresión visual (+ __screenshots__ con las líneas base)
│   ├── a11y/                    # accesibilidad
│   └── mobile/                  # comportamiento específico de mobile
├── k6/
│   ├── config/                  # entornos, perfiles de carga y umbrales (SLO)
│   ├── flows/                   # flujos de usuario reutilizables
│   ├── scenarios/               # smoke, load, stress, spike, soak, breakpoint
│   ├── lib/ data/               # validaciones, métricas, reportes y datos
│   └── results/                 # reportes generados (no se versionan)
├── dashboard/                   # página web para lanzar suites y ver el historial
├── .github/workflows/           # CI, nightly, BrowserStack y Dashboard
├── playwright.config.ts
├── playwright.browserstack.config.ts
└── browserstack.yml
```

## Ejecutar pruebas

| Comando                                          | Qué hace                                |
| ------------------------------------------------ | --------------------------------------- |
| `npm test`                                       | Todo, en el entorno por defecto (`qa`)  |
| `npm run test:dev` / `test:qa` / `test:staging`  | Todo, en un entorno concreto            |
| `npm run test:e2e`                               | UI en Chromium, Firefox y WebKit        |
| `npm run test:chromium`                          | UI solo en Chromium (lo más rápido)     |
| `npm run test:api`                               | API y contratos                         |
| `npm run test:mobile`                            | Emulación mobile                        |
| `npm run test:visual`                            | Regresión visual                        |
| `npm run test:a11y`                              | Accesibilidad                           |
| `npm run test:smoke` / `test:regression`         | Por tag: `@smoke` o `@regression`       |
| `npm run test:headed` / `test:debug` / `test:ui` | Navegador visible, depurador o modo UI  |
| `npm run test:browserstack`                      | En BrowserStack (requiere credenciales) |

## Dashboard web

`npm run dashboard` abre una página en <http://localhost:4173> para lanzar cualquier suite con un clic
(suite, navegador, entorno y filtro), ver la salida en vivo y consultar el historial: tendencia de
pasadas/fallidas/inestables, fallos con su error y enlaces a los reportes de Playwright, Allure y k6.

La misma página se despliega en Cloudflare Workers y desde ahí lanza las ejecuciones en GitHub Actions
(el token de GitHub vive solo en el Worker).
Detalles y configuración en [dashboard/README.md](dashboard/README.md).

## Entornos

Se elige con `TEST_ENV` (`dev`, `qa` o `staging`; por defecto `qa`). Cada entorno tiene su archivo en `config/env/`.
Prioridad: variables del sistema o del CI > `.env` local > `config/env/<entorno>.env`.
Los secretos nunca van en `config/env/`: van en `.env` (no se versiona) o en los secrets del CI.

## Regresión visual

Las líneas base están en `tests/visual/__screenshots__/<sistema>/<proyecto>/`. Se generan en Linux en el CI para que sean estables:
si un PR agrega una prueba visual nueva, el job **Regresión visual** crea la imagen y la sube a la rama del PR.

- Si un cambio de diseño es intencional, actualiza las líneas base con `npm run test:visual:update` (en Linux o con la imagen Docker de Playwright) y súbelas.
- Al fallar, el reporte HTML muestra la imagen esperada, la actual y la diferencia.

## Accesibilidad

Las pruebas usan axe-core con las reglas WCAG 2.1 A y AA. Fallan con violaciones de impacto `critical` o `serious`.
Si la app tiene un problema conocido que aún no se corrige, agrégalo a `KNOWN_ISSUES` en `tests/a11y/accessibility.spec.ts` con un comentario del motivo.
El resultado completo de axe queda adjunto en cada prueba del reporte.

## Mobile

- **Emulación** (listo): proyectos `mobile-chrome` (Pixel 7) y `mobile-safari` (iPhone 15). Corren `tests/mobile` y las pruebas de `tests/e2e` marcadas con `@mobile`.
- **BrowserStack** (solo configurado): dispositivos y navegadores en `browserstack.yml`. Para activarlo, define `BROWSERSTACK_USERNAME` y `BROWSERSTACK_ACCESS_KEY` en `.env` (local) o como secrets del repo (CI) y ejecuta `npm run test:browserstack` o el workflow **BrowserStack**.
- **App nativa o híbrida** (`.apk`, `.ipa`): WebdriverIO + Appium 4 en `native/`, con Screen Objects y datos por alias. Corre en emulador Android (CI de cada PR), simulador iOS (macOS) o dispositivos reales de BrowserStack App Automate. Guía: [docs/NATIVO.md](docs/NATIVO.md).

## Rendimiento (k6)

```bash
npm run k6:smoke                                                # 1 usuario, 30 s
k6 run -e API_BASE_URL=https://tu-api k6/scenarios/load.js       # carga normal
k6 run -e API_BASE_URL=https://tu-api -e VUS_FACTOR=2 k6/scenarios/stress.js
```

| Escenario    | Qué busca                                                        | Umbrales         |
| ------------ | ---------------------------------------------------------------- | ---------------- |
| `smoke`      | Que el script y el sistema funcionen                             | estrictos        |
| `load`       | Comportamiento con la carga normal esperada                      | estrictos        |
| `stress`     | Cómo se degrada por encima de lo normal                          | relajados        |
| `spike`      | Impacto y recuperación ante un pico brusco                       | relajados        |
| `soak`       | Fugas o degradación sostenida (`SOAK_DURATION`, 2 h por defecto) | estrictos        |
| `breakpoint` | Capacidad máxima: se corta solo al degradarse                    | corte automático |

Los umbrales (SLO) están en `k6/config/thresholds.js`: si se incumplen, k6 termina con error y el pipeline falla.
Cada ejecución deja en `k6/results/` un reporte HTML, el JSON completo y un JUnit con un caso por umbral.

> Los escenarios pesados se niegan a correr contra la API pública de demostración para no saturar un servicio ajeno. Apúntalos a tu propio sistema con `API_BASE_URL`.

## CI (GitHub Actions)

| Workflow                                      | Cuándo                                      | Qué hace                                                                                                         |
| --------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **CI** (`ci.yml`)                             | Cada PR y push a `main`                     | Lint, tipos y formato; API; E2E por navegador; mobile; accesibilidad; visual; k6 smoke; reporte Allure unificado |
| **Nightly** (`nightly.yml`)                   | Lunes a viernes 06:00 UTC, o manual         | Regresión completa en todos los proyectos; k6 con el escenario que elijas                                        |
| **BrowserStack** (`browserstack.yml`)         | Manual                                      | Dispositivos reales; se salta con un aviso si faltan los secrets                                                 |
| **App nativa** (`native.yml`)                 | Manual                                      | App nativa en BrowserStack App Automate o en simulador iOS                                                       |
| **Dashboard** (`dashboard.yml`)               | Manual o desde el dashboard web             | Corre la suite elegida y publica resultados y reportes en la rama `dashboard-data`                               |
| **Deploy dashboard** (`deploy-dashboard.yml`) | Cambios en `dashboard/` en `main`, o manual | Despliega el dashboard en Cloudflare Workers                                                                     |

Los reportes quedan como artefactos de cada ejecución: `allure-report`, `playwright-report-*` y `k6-*`.

Secrets opcionales del repo (Settings > Secrets and variables > Actions): `USER_PASSWORD`, `BROWSERSTACK_USERNAME`, `BROWSERSTACK_ACCESS_KEY`.

## Reportes

| Reporte            | Dónde                               | Cómo verlo                                                   |
| ------------------ | ----------------------------------- | ------------------------------------------------------------ |
| HTML de Playwright | `reports/html`                      | `npm run report:html`                                        |
| Allure             | `allure-results` → `reports/allure` | `npm run report:allure` y luego `npm run report:allure:open` |
| JUnit              | `reports/junit/results.xml`         | lo leen las herramientas de CI                               |
| JSON               | `reports/json/results.json`         | lo usa el dashboard web para el historial                    |
| k6                 | `k6/results/<escenario>.html`       | abrir en el navegador                                        |

Allure usa la CLI de Allure 3 (paquete `allure` de npm), así que no necesita Java.
En los fallos se guardan trace, captura y video (`npx playwright show-trace <archivo>`).

## Calidad del código

```bash
npm run check       # todo lo del job de calidad del CI
npm run typecheck   # TypeScript
npm run lint        # ESLint + SonarJS (incluye reglas de Playwright)
npm run lint:md     # markdownlint
npm run format      # Prettier
```

Hooks de husky (se instalan con `npm install`): lint-staged + secretlint al hacer commit, commitlint en el mensaje y
typecheck + lint + unitarias antes del push. Umbrales, excepciones y deuda técnica: [docs/CALIDAD.md](docs/CALIDAD.md).

## App de demostración

Las pruebas de ejemplo usan apps públicas: [Sauce Demo](https://www.saucedemo.com) para UI y [DummyJSON](https://dummyjson.com) para API y k6.
Para apuntar a tu aplicación, cambia `BASE_URL` y `API_BASE_URL` en `config/env/` y `k6/config/env.js`, y sigue la [guía](docs/GUIA.md).

## Pruebas desde Jira (qalidai-tests)

Las historias del tablero **qalidai** de Jira se convierten en casos Gherkin, pruebas de Playwright/k6 y cobertura por riesgo en
[yatzer507/qalidai-tests](https://github.com/yatzer507/qalidai-tests). El dashboard muestra ese repo en la pestaña **Historias de Jira**:
cobertura por criterio, mapa de riesgo, riesgo mitigado, manual vs automatizado, ejecución por historia o tag en cualquier ambiente
y generación de pruebas con IA a partir de claves de Jira.
