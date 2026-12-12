# Dashboard web

Una página para **lanzar** cualquier suite del framework y **ver el historial** de resultados
(tendencia de pasadas/fallidas/inestables, KPIs, fallos con su error y enlaces a los reportes
de Playwright, Allure y k6).

La misma página funciona de dos formas:

| Modo               | Dónde corren las pruebas | Cómo se abre                                | Historial                             |
| ------------------ | ------------------------ | ------------------------------------------- | ------------------------------------- |
| **Local**          | En tu máquina            | `npm run dashboard` → http://localhost:4173 | `dashboard-data/` (no se versiona)    |
| **GitHub (Pages)** | En GitHub Actions        | `https://<usuario>.github.io/<repo>/`       | rama `gh-pages` (`data/history.json`) |

La página detecta sola el modo: si la sirve el servidor local, ejecuta en local; si no, usa GitHub.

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

## Modo GitHub (Pages)

Cada ejecución lanza el workflow **Dashboard** (`.github/workflows/dashboard.yml`), que corre la
suite y publica el resumen y los reportes en la rama `gh-pages` (se conservan los reportes de las
últimas 30 ejecuciones y el historial de las últimas 200).

Configuración, una sola vez:

1. Lanza el workflow **Dashboard** a mano una vez (Actions → Dashboard → Run workflow). Eso crea la rama `gh-pages`.
2. Activa GitHub Pages: Settings → Pages → _Deploy from a branch_ → `gh-pages` / `(root)`.
3. Abre `https://<usuario>.github.io/<repo>/` y pulsa **Conectar GitHub** para guardar un token
   _fine-grained_ con acceso solo a este repositorio y permiso **Actions: Read and write**.
   El token se guarda solo en tu navegador y se envía únicamente a `api.github.com`.

Sin token la página sigue mostrando el historial; el token solo hace falta para lanzar ejecuciones.
Las ejecuciones en curso aparecen en la tabla y la página se actualiza sola cada 15 s hasta que terminan.

## Cómo está hecho

```
dashboard/
├── public/              # la página (HTML, CSS y JS sin build; es lo que se publica en Pages)
│   └── js/
│       ├── catalog.js   # suites, navegadores, entornos y cómo se convierten en comandos
│       ├── app.js       # interfaz: formulario, KPIs, gráfico e historial
│       ├── chart.js     # gráfico de barras apiladas en SVG
│       ├── source-local.js   # habla con server.js
│       └── source-github.js  # habla con la API de GitHub y lee data/history.json
├── lib/summarize.js     # resume el JSON de Playwright y de k6
├── scripts/ci.js        # pasos del workflow: plan, run y publish
└── server.js            # servidor local (solo módulos de Node, sin dependencias)
```

Para agregar una suite nueva basta con sumarla a `SUITES` en `public/js/catalog.js` (y a las
opciones de `suite` en `dashboard.yml` si se quiere lanzar desde GitHub).
