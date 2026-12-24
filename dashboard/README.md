# Dashboard web

Una página para **ver la calidad** de las historias de Jira, **explorar los casos** (Gherkin, código y ejecución con
evidencia), **seguir el CI en vivo** y **lanzar** cualquier suite del framework.

Menú lateral con siete vistas: **Resumen**, **Historias de Jira**, **Casos y código**, **Ejecuciones**, **Diseño y riesgo**,
**Ejecutar o generar** y **Framework**. Arriba a la derecha: tema **claro, oscuro o según el sistema** y vista **compacta**
(se recuerdan en el navegador). Funciona en el celular (el menú se abre con el botón ☰).

## De dónde salen las ideas

| Referencia                | Qué tomamos                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| Allure                    | Resumen con estado, tendencia por ejecución y detalle por prueba con adjuntos                |
| ReportPortal              | Fallos por causa (bug del producto, prueba rota, ambiente, inestable) y salud por componente |
| Currents                  | Explorador de pruebas, más lentas, inestables y error con trace/video al lado                |
| Datadog Test Optimization | Historial por prueba (pasa/falla en cada ejecución) y vista de pipeline en vivo              |

Y las reglas de visualización de datos: un solo eje por gráfico, colores por rol (estado vs. serie), leyenda y valores
visibles (nunca solo color), tooltip al pasar el mouse o con el teclado, y modo oscuro con sus propios tonos.

La misma página funciona de dos formas:

| Modo           | Dónde corren las pruebas | Cómo se abre                                   | Historial                          |
| -------------- | ------------------------ | ---------------------------------------------- | ---------------------------------- |
| **Local**      | En tu máquina            | `npm run dashboard` → <http://localhost:4173>  | `dashboard-data/` (no se versiona) |
| **Cloudflare** | En GitHub Actions        | `https://qe-dashboard.<tu-cuenta>.workers.dev` | rama `dashboard-data` del repo     |

La página detecta sola el modo según quién la sirve.

## Modo local

```bash
npm ci
npx playwright install        # una vez, para los navegadores
npm run dashboard             # http://localhost:4173
```

- Elige suite, navegador (solo E2E), entorno y, si quieres, un filtro (`@checkout`, parte del título…).
- La salida de la ejecución se ve en vivo y se puede cancelar.
- Al terminar se guarda el resumen y una copia del reporte HTML de Playwright, del Allure y del log
  en `dashboard-data/runs/<id>/`. Desde la tabla se abren o se borran.
- Para k6 necesitas tener `k6` instalado ([guía](https://grafana.com/docs/k6/latest/set-up/install-k6/)).
- El servidor solo escucha en `127.0.0.1` y solo acepta peticiones de su propia página.
- Se corre una ejecución a la vez. Antes de cada una se limpian `allure-results/` y `reports/`.
- Puerto: `DASHBOARD_PORT=5000 npm run dashboard`. Carpeta de datos: `DASHBOARD_DATA_DIR`.

## Modo Cloudflare

Un Worker de Cloudflare (`dashboard/cloudflare/`) sirve la página y una pequeña API:

```text
navegador ──► Worker (Cloudflare) ──► API de GitHub: lanza el workflow Dashboard
                    │                         │
                    │                         ▼
                    └──── lee ◄──── rama dashboard-data (historial + reportes)
```

- **Lanzar**: el Worker llama a `workflow_dispatch` con su propio token de GitHub. El token es un secret
  del Worker y nunca llega al navegador.
- **Ejecutar**: el workflow **Dashboard** (`.github/workflows/dashboard.yml`) corre la suite y publica el
  resumen y los reportes en la rama `dashboard-data` (reportes de las últimas 30 ejecuciones e historial de 200).
- **Ver**: el Worker sirve `data/history.json` y los reportes (`runs/<id>/…`) desde esa rama.
- **Proteger**: si defines `DASHBOARD_PASSWORD`, la página pide esa clave para lanzar ejecuciones
  (ver el historial sigue siendo libre). Para restringir también la lectura, pon Cloudflare Access
  (Zero Trust, gratis hasta 50 usuarios) delante del Worker.
- Todo cabe en los planes gratuitos de Cloudflare Workers y GitHub Actions (repo público).

### Configuración (una vez)

1. **Token de API de Cloudflare**: dash.cloudflare.com → My Profile → API Tokens → Create Token →
   plantilla _Edit Cloudflare Workers_. Copia también tu **Account ID** (panel de Workers & Pages, columna derecha).
2. **Token de GitHub para el Worker**: github.com/settings/personal-access-tokens/new → _fine-grained_,
   repositorios `qe-framework` y `qalidai-tests`, permisos **Actions: Read and write** y **Contents: Read-only**.
   (Si el token ya existe, edítalo y agrega `qalidai-tests`: sin eso la pestaña _Historias de Jira_ muestra los datos
   pero no puede lanzar ejecuciones ni generar pruebas.)
3. **Secrets del repo** (Settings → Secrets and variables → Actions):

   | Secret                   | Valor                                      |
   | ------------------------ | ------------------------------------------ |
   | `CLOUDFLARE_API_TOKEN`   | el token del paso 1                        |
   | `CLOUDFLARE_ACCOUNT_ID`  | el Account ID del paso 1                   |
   | `DASHBOARD_GITHUB_TOKEN` | el token del paso 2                        |
   | `DASHBOARD_PASSWORD`     | opcional: la clave para lanzar ejecuciones |

4. Ejecuta **Actions → Deploy dashboard → Run workflow** (después se despliega solo con cada cambio en
   `dashboard/` en `main`). Al terminar, la URL aparece en el log: `https://qe-dashboard.<subdominio>.workers.dev`.
5. Lanza la primera ejecución desde la página; eso crea la rama `dashboard-data`.

Despliegue manual, si lo prefieres: `npx wrangler deploy --config dashboard/cloudflare/wrangler.jsonc`
y `npx wrangler secret put GITHUB_TOKEN --config dashboard/cloudflare/wrangler.jsonc`.
Para otro repo o nombre de Worker, cambia `vars` y `name` en `dashboard/cloudflare/wrangler.jsonc`.

## Usuarios, roles y vista de líderes

El Worker puede exigir inicio de sesión con roles (administración, liderazgo, QE, lectura), permisos por equipo,
auditoría, una vista de sprint para QE, una vista panorámica de equipos para liderazgo y métricas por fase del
producto (PDLC). Cómo activarlo y qué mide cada indicador: [docs/ACCESO-Y-METRICAS.md](../docs/ACCESO-Y-METRICAS.md).

## Cómo está hecho

```text
dashboard/
├── public/              # la página (HTML, CSS y JS sin build; es lo que se publica en Pages)
│   └── js/
│       ├── catalog.js   # suites, navegadores, entornos y cómo se convierten en comandos
│       ├── app.js       # menú lateral y vistas; vista Framework: formulario, KPIs, gráfico e historial
│       ├── theme-boot.js / theme.js  # tema claro/oscuro/sistema y densidad (sin parpadeo)
│       ├── qa.js / qa-model.js       # vistas de calidad y sus métricas (funciones puras con pruebas)
│       ├── explorer.js / code-model.js  # casos y código: Gherkin, pasos, evidencia (funciones puras con pruebas)
│       ├── live.js      # CI en vivo y logs
│       ├── viz.js       # líneas con cursor, sparklines, barras segmentadas y ordenadas
│       ├── chart.js     # gráfico de barras apiladas en SVG
│       ├── source-local.js       # habla con server.js
│       └── source-cloudflare.js  # habla con el Worker
├── cloudflare/          # Worker (worker.js) y su configuración (wrangler.jsonc)
├── lib/summarize.js     # resume el JSON de Playwright y de k6
├── scripts/ci.js        # pasos del workflow: plan, run y publish
└── server.js            # servidor local (solo módulos de Node, sin dependencias)
```

Para agregar una suite nueva basta con sumarla a `SUITES` en `public/js/catalog.js` (y a las
opciones de `suite` en `dashboard.yml` si se quiere lanzar desde GitHub).

## Vistas de calidad (repo de pruebas)

- **Resumen**: veredicto de salida (semáforo), KPIs con mini tendencia, tendencia de éxito / riesgo cubierto /
  automatización / inestables, resultados por ejecución, mezcla de pruebas por tipo (pirámide), resultados por navegador y
  proyecto, diseño de casos (positivos, negativos, borde; automatizados vs. manuales), qué atender, fallos por causa
  (`qa/triage.json`), escenarios más lentos, inestables y p95 de k6.
- **Casos y código**: lista de historias y escenarios con su resultado (buscador y filtros por resultado y tipo). Por escenario:
  - _Gherkin_: el `.feature` con el escenario resaltado, o solo el escenario y sus antecedentes.
  - _Código_: cada paso con la definición `Given/When/Then` que lo implementa (archivo y línea, enlace a GitHub) y los page
    objects o clientes de API que usa; los pasos sin implementar se marcan.
  - _Ejecución_: resultado por navegador/proyecto, duración, reintentos, error, captura, video, **trace en
    [trace.playwright.dev](https://trace.playwright.dev)** y logs (consola, red, API).
  - _Historial_: pasa/falla del escenario en cada ejecución publicada.
  - Opciones: archivo completo o solo el escenario, números de línea, ajuste de líneas y código de todos los pasos.
- **Ejecuciones**: **CI en vivo** de GitHub Actions (repo de pruebas o framework): jobs y pasos con su duración en una línea
  de tiempo, refresco cada 5 s mientras algo corre, y el **log de cada job** con filtro, solo errores y hora. GitHub entrega
  el log cuando el job termina; mientras corre se ven los pasos. Debajo, las ejecuciones publicadas.
- **Flujo QA**: el flujo del agente de QA (17 pasos, decisión, agentes, skills, scripts y reglas duras) que el repo de
  pruebas genera desde `config/flujo-qa.json`, `.claude/agents`, `.claude/skills` y `package.json`, y publica en
  `qa/flujo.html` y `qa/flujo.json` (workflow "Flujo del agente de QA" en cada push a main). Se incrusta tal cual, con el
  tema del dashboard; clic en un paso muestra qué lo implementa. En modo local se lee de `reports/flujo/` del repo de
  pruebas (`npm run flujo:generar`).

El código se lee del repo de pruebas por el Worker (`/api/qa/tree`, `/api/qa/source`, solo `features/`, `src/`, `perf/` y
`requirements/`); el CI en vivo por `/api/live` y `/api/live/log`. La evidencia la publica el CI del repo de pruebas en
`qa/runs/<id>/evidencias/` de su rama `dashboard-data` (últimas 10 ejecuciones; el resto queda 30 días en Actions).

## Pestaña "Historias de Jira"

Lee `qa/coverage.json`, `qa/results.json`, `qa/jira.json` y `qa/history.json` de la rama `dashboard-data` del repo de pruebas
(`TESTS_REPO` en `wrangler.jsonc`, hoy `yatzer507/qalidai-tests`). Está ordenada para responder primero "¿qué hago ahora?":

1. **Indicadores**: cobertura de criterios, casos propuestos (positivos, negativos y de borde), % automatizado, tasa de éxito,
   riesgo mitigado, bugs abiertos, manuales pendientes y trazabilidad con Jira (casos con subtarea y con evidencia).
2. **Qué atender ahora**: una línea por historia con fallos, bugs, inestables, manuales por ejecutar, tipos pedidos sin pruebas,
   historias sin casos de borde y casos sin subtarea `[Caso]`. Un clic lleva a la historia.
3. **Tendencia**: éxito, riesgo cubierto e inestables de las últimas ejecuciones.
4. **Historias y casos de prueba**: buscador y filtros (riesgo, con fallos, con manuales pendientes, sin ejecutar). Cada historia
   despliega sus casos propuestos con subtarea de Jira, criterios, tipo de caso, técnica ISTQB, tipo de prueba, automatizado o
   manual (y su estado en Jira), riesgo, resultado, bug y evidencia adjunta; y debajo sus criterios de aceptación.
5. **Diseño y riesgo**: mapa de riesgo (impacto x probabilidad), uso de técnicas ISTQB y hallazgos de cobertura.
6. **Ejecutar o generar**: lanza el CI de ese repo (`ci.yml`) por ambiente, tipo, historia o tag, y el **agente QA**
   (`generate-from-jira.yml`) en fase de diseño o automatización, igual que lo hacen las reglas de Jira al cambiar de estado.
7. **Ejecuciones recientes** con éxito, inestables, riesgo cubierto y bugs.

La lógica de datos está en `public/js/qa-model.js` (funciones puras) y tiene pruebas unitarias: `npm run test:dashboard`.

En modo local (`npm run dashboard`) la pestaña lee `../qalidai-tests/reports/coverage` y `reports/jira` (o `QA_REPO_DIR`) y no lanza ejecuciones.
