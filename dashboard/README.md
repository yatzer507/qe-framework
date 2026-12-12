# Dashboard web

Una página para **lanzar** cualquier suite del framework y **ver el historial** de resultados
(tendencia de pasadas/fallidas/inestables, KPIs, fallos con su error y enlaces a los reportes
de Playwright, Allure y k6).

La misma página funciona de dos formas:

| Modo           | Dónde corren las pruebas | Cómo se abre                                   | Historial                          |
| -------------- | ------------------------ | ---------------------------------------------- | ---------------------------------- |
| **Local**      | En tu máquina            | `npm run dashboard` → http://localhost:4173    | `dashboard-data/` (no se versiona) |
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

```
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

## Cómo está hecho

```
dashboard/
├── public/              # la página (HTML, CSS y JS sin build; es lo que se publica en Pages)
│   └── js/
│       ├── catalog.js   # suites, navegadores, entornos y cómo se convierten en comandos
│       ├── app.js       # interfaz: formulario, KPIs, gráfico e historial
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

## Pestaña "Historias de Jira"

Lee `qa/coverage.json`, `qa/results.json` y `qa/history.json` de la rama `dashboard-data` del repo de pruebas
(`TESTS_REPO` en `wrangler.jsonc`, hoy `yatzer507/qalidai-tests`). Muestra cobertura por criterio de aceptación, mapa de riesgo
(impacto x probabilidad), riesgo mitigado por la última ejecución, escenarios manuales vs automatizados, hallazgos de cobertura
y el historial con pruebas inestables. Desde ahí se lanza el CI de ese repo (`ci.yml`) por ambiente, tipo de prueba, historia o tag,
y la generación de pruebas con IA (`generate-from-jira.yml`).

En modo local (`npm run dashboard`) la pestaña lee `../qalidai-tests/reports/coverage` (o `QA_REPO_DIR`) y no lanza ejecuciones.
