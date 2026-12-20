# Guía desde cero: framework de QE con agentes (Kiro o Claude), Jenkins, Bitbucket y AWS

Cómo montar, en un proyecto completamente nuevo, **tres repositorios en Bitbucket**, agentes de IA que diseñan y automatizan pruebas
desde Jira, Jenkins que los dispara cuando una historia cambia de estado y **Bitbucket Pipelines** como CI (lo que en la versión de GitHub
hacen los workflows de Actions). La infraestructura del dashboard va en **AWS** (no Cloudflare) y se asume que **Jenkins ya existe**: solo se
conecta con un archivo Groovy de tu repositorio de configuración. Va de la creación de los repos hasta dejarlo funcional. Los nombres de ejemplo son el workspace
`miorg` y los repos `mi-app-tests`, `mi-app-agents` y `mi-app-qe`; cámbialos por los tuyos.

> **Sin GitHub Actions.** Esta guía no usa ningún workflow de GitHub. Cada cosa que hacían los workflows se reparte así:
> el CI, el despliegue del dashboard y las rutinas programadas pasan a **Bitbucket Pipelines** (`bitbucket-pipelines.yml`), y el
> agente por historia lo corre **Jenkins** (el `Jenkinsfile`). Los repos de ejemplo de GitHub traen los workflows y `gh`: en la
> sección 15 están los cambios exactos para portarlos.
>
> Estado de lo probado (versión de GitHub): los agentes cargan en Kiro CLI 3.13, las pruebas unitarias y `npm run check` pasan, y el
> pipeline se verificó por etapas con un simulador de Kiro. Lo específico de Bitbucket (API de PR, token de repositorio, Pipelines) está
> documentado pero **no se ha ejecutado contra tu workspace**; valídalo con el paso 11.

## 0. Qué vas a construir

```text
Jira (historia cambia de estado)
   └─ Automation: Send web request ─► Jenkins (/generic-webhook-trigger)
                                          └─ Jenkinsfile (repo de pruebas)
                                               ├─ instala agentes desde el repo de agentes
                                               ├─ Kiro CLI headless (o Claude Code) ejecuta el agente orquestador
                                               ├─ corre las pruebas en QA y abre un PR
                                               └─ crea subtareas, evidencia y bugs en borrador en Jira
Bitbucket Pipelines ─► CI de los repos (npm run check, pruebas, k6) y despliegue del dashboard en AWS (S3 + CloudFront + Lambda)
Dashboard ─► muestra resultados y puede lanzar el mismo flujo en Jenkins
Repo de configuración de Jenkins ─► jobs/qalidai-qa-kiro.groovy (Job DSL) crea el job en tu Jenkins existente
```

| Repo                | Contenido                                                                         | Equivale hoy a   |
| ------------------- | --------------------------------------------------------------------------------- | ---------------- |
| **Pruebas**         | Gherkin, pasos, page objects, datos, k6, `Jenkinsfile`, comandos `npm run kiro:*` | `qalidai-tests`  |
| **Agentes**         | Agentes y skills (fuente única) y el generador para Kiro y Claude Code            | `qalidai-agents` |
| **QE (plataforma)** | Dashboard, Jenkins listo para levantar, guías                                     | `qe-framework`   |

Regla de oro: los agentes y skills **solo se editan en el repo de agentes**. Los otros dos los instalan, no los copian.

## 1. Requisitos

| Qué                             | Para qué                                            | Notas                                                                                                              |
| ------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Workspace de Bitbucket Cloud    | Los tres repos, los PR y Pipelines                  | Un _repository access token_ por repo (o de workspace) con permisos de repositorio y de pull requests en escritura |
| Jira Cloud + API token          | Leer historias, crear subtareas y bugs              | Correo de la cuenta y token en <https://id.atlassian.com/manage-profile/security/api-tokens>                       |
| Kiro CLI                        | Agente en modo headless                             | Plan Pro, Pro+, Pro Max o Power para API key; o `kiro-cli login` con tu cuenta                                     |
| (Opcional) Claude Code          | La misma línea con Claude                           | `ANTHROPIC_API_KEY`                                                                                                |
| Jenkins existente (con agentes) | Disparar el agente de QA                            | Acceso para crear credenciales y cambiar el repositorio de configuración                                           |
| Docker (opcional)               | Construir la imagen del agente de Jenkins           | Solo si no tienes un agente con las herramientas del paso 8                                                        |
| Node 22 y Git                   | Trabajo local                                       | `node --version` debe decir 22 o más                                                                               |
| Cuenta de AWS                   | Dashboard (S3, CloudFront, Lambda, Secrets Manager) | Rol de despliegue asumible por Bitbucket Pipelines (OIDC)                                                          |

## 2. Crear los tres repositorios

En Bitbucket: **Create → Repository** (tres veces) dentro de tu workspace, con acceso privado y rama principal `main`:
`mi-app-tests`, `mi-app-agents` y `mi-app-qe`. Clónalos con SSH o HTTPS. Si trabajas con la línea Kiro en una rama aparte, crea `kiro`
en cada uno y úsala como base de los PR hasta decidir fusionarla.

Activa **Pipelines** en cada repo: _Repository settings → Pipelines → Settings → Enable Pipelines_.

Crea un **Repository access token** (_Repository settings → Security → Access tokens_) y guárdalo:

| Repo            | Permisos                                   | Para qué lo usa                                        |
| --------------- | ------------------------------------------ | ------------------------------------------------------ |
| `mi-app-tests`  | Repositories: Write · Pull requests: Write | Jenkins hace push de la rama `qa/<clave>` y abre el PR |
| `mi-app-agents` | Repositories: Read                         | Jenkins y las máquinas locales instalan los agentes    |

Para clonar por HTTPS con un token de repositorio, el usuario es `x-token-auth` y la contraseña el token:
`https://x-token-auth:<token>@bitbucket.org/miorg/mi-app-agents.git` (en scripts, mejor por encabezado, nunca en la URL guardada).

> Si prefieres un solo token, crea uno de **workspace** con esos permisos sobre los tres repos.

## 3. Repo de agentes

1. Estructura:

   ```text
   agentes/<nombre>.md        playbook = front matter (name, description, tools, model) + instrucciones
   skills/<nombre>/SKILL.md   skill = front matter (name igual a la carpeta, description) + pasos
   config/modelos.json        alias de modelo → id de Kiro (vacío = el modelo por defecto)
   tools/generar.mjs          genera .kiro/ y/o .claude/ en el repo de pruebas
   test/generar.test.mjs      pruebas del generador
   package.json               "type": "module", script "test": "node --test test/*.test.mjs"
   ```

2. Nombra agentes y skills con una convención fija, por ejemplo `<tipo>-<capa>-<función>`
   (`agt-ctl-orchestrator`, `skl-req-intake`). Un agente por responsabilidad: orquestador, diseñador de escenarios, API, k6,
   seguridad, accesibilidad, triage de fallos, revisor de PR, etc.
3. Copia los playbooks y skills de partida desde `qalidai-agents` (o escribe los tuyos) y adáptalos a tu proyecto.
4. El generador traduce herramientas de Claude a las de Kiro (Read/Glob/Grep→`read`, Write/Edit→`write`, Bash→`shell`,
   Task→`subagent`, `mcp__x__y`→`@x`) y produce por agente un JSON v3 con permisos (shell permitido para `npm run`, `npx`, `k6`; denegado
   `git push`, `rm -rf`, `curl`; sin escribir `.env`, `.github` ni `jenkins`), las skills como `skill://` y un hook de inicio.
5. Verifica y sube:

   ```bash
   npm test
   node tools/generar.mjs --destino /tmp/prueba --objetivo ambos
   git add -A && git commit -m "feat: agentes y skills iniciales" && git push -u origin main
   ```

6. CI del repo de agentes con Bitbucket Pipelines (`bitbucket-pipelines.yml` en la raíz):

   ```yaml
   image: node:22
   pipelines:
     default:
       - step:
           name: Pruebas y generación de humo
           caches: [node]
           script:
             - npm test
             - node tools/generar.mjs --destino /tmp/destino --objetivo ambos
   ```

7. **Publicar una versión (bundle).** El repo de pruebas no tiene que clonar el repo de agentes: puede bajar un paquete
   versionado y verificado. Con una etiqueta `v*`, un pipeline construye `qalidai-agents-<versión>.tar.gz`
   (`.kiro/` y `.claude/` ya generados, más `.kiro/agents-bundle.json`) y su `.sha256`, y los sube a **Downloads**:

   ```yaml
   pipelines:
     tags:
       'v*':
         - step:
             name: Publicar bundle
             script:
               - npm test
               - VERSION="${BITBUCKET_TAG#v}"
               - node tools/empaquetar.mjs --version "$VERSION" --salida dist
               - (cd dist && sha256sum -c "qalidai-agents-$VERSION.tar.gz.sha256")
               - for f in dist/*; do curl -sf -X POST -H "Authorization: Bearer ${BITBUCKET_DOWNLOADS_TOKEN}" -F "files=@$f" "https://api.bitbucket.org/2.0/repositories/${BITBUCKET_REPO_FULL_NAME}/downloads"; done
   ```

   Crea un repository access token con permiso de escritura en el repo de agentes, guárdalo como variable segura
   `BITBUCKET_DOWNLOADS_TOKEN` y publica con `git tag v1.0.0 && git push origin v1.0.0`. El empaquetado es reproducible:
   la misma versión da el mismo hash. Probar a mano: `node tools/empaquetar.mjs --version 1.0.0 --salida dist`.

## 4. Repo de pruebas

1. Base: Playwright con `playwright-bdd` (Gherkin en español), TypeScript, page objects en `src/pages`, datos por ambiente en
   `data/<ambiente>/*.json`, URLs solo en `config/environments/<ambiente>.json`, k6 en `perf/`.
2. Reglas para cualquier agente en `AGENTS.md` (CLAUDE.md lo importa con `@AGENTS.md`): Gherkin, tags de riesgo y técnica ISTQB,
   datos, código y reglas duras (evidencia antes de pasar, bugs en borrador, solo una persona firma).
3. Calidad automatizada: ESLint estricto, gherkin-lint, markdownlint, secretlint, commitlint, prettier, pruebas unitarias con
   `node --test` y `npm run check` que los reúne. Los agentes no pueden dar nada por terminado sin `npm run check` en verde.
4. Herramientas de Jira en `tools/jira/`: `jira:pull` (historia → `requirements/<CLAVE>.json`), `jira:sync` (subtareas `[Caso]` y
   `[Ejecución]`), `jira:publish` (cobertura) y `tools/jira/notify.ts`.
5. Línea Kiro, archivos clave (cópialos de `qalidai-tests` rama Kiro):
   - `kiro.config.json`: `agentes.repo`, `agentes.ref`, `agentes.objetivo`, `agente` por defecto, `herramientasConfiables` y `ramaBase`.
   - `tools/lib/kiro.ts` (lógica pura y probada), `tools/kiro/{instalar,ejecutar,fase,doctor}.ts` y `tools/kiro/simulador.mjs`.
   - Scripts de `package.json`: `kiro:instalar`, `kiro:ejecutar`, `kiro:fase`, `kiro:doctor`.
   - `Jenkinsfile` en la raíz.
   - `bitbucket-pipelines.yml` (ver abajo), en lugar de `.github/workflows/`: no copies la carpeta `.github`.
   - `.gitignore`: `.kiro/agents/`, `.kiro/prompts/`, `.kiro/skills/`, `.kiro/agents-version.json`, `.rama-qa`, `.rama-base`, `.pr-url`.
   - Excluye esas carpetas generadas de ESLint, Prettier, markdownlint y secretlint.
6. Apunta `kiro.config.json` a tu repo de agentes:

   ```json
   {
     "ramaBase": "main",
     "agentes": { "repo": "https://github.com/miorg/mi-app-agents", "ref": "main", "objetivo": "kiro" },
     "agente": "agt-ctl-orchestrator",
     "herramientasConfiables": ["read", "write", "shell", "subagent", "@playwright-test", "@k6"]
   }
   ```

7. CI del repo de pruebas con Bitbucket Pipelines (`bitbucket-pipelines.yml`):

   ```yaml
   image: node:22
   definitions:
     steps:
       - step: &calidad
           name: npm run check
           caches: [node]
           script:
             - npm ci
             - npx bddgen
             - npm run check
   pipelines:
     pull-requests:
       '**':
         - step: *calidad
     branches:
       main:
         - step: *calidad
     custom:
       regresion-nocturna: # programada: Repository settings → Pipelines → Schedules
         - step:
             name: Regresión (UI, API, k6)
             image: mcr.microsoft.com/playwright:v1.66.0-noble
             script:
               - npm ci
               - npx bddgen
               - npx playwright test --update-snapshots=missing
             artifacts:
               - reports/**
   ```

   Variables seguras (_Repository settings → Pipelines → Repository variables_, marca _Secured_): `JIRA_BASE_URL`, `JIRA_EMAIL`,
   `API_TOKEN_JIRA` y las de cada ambiente. Las ejecuciones nocturnas se programan en _Pipelines → Schedules_ apuntando al pipeline
   `custom` (equivale a un `cron` de Actions). Ajusta la versión de la imagen de Playwright a la que use tu `package.json`.

8. Verifica local, sin cuenta de Kiro:

   ```bash
   npm ci && npx bddgen
   AGENTS_DIR=../mi-app-agents npm run kiro:instalar     # genera .kiro/ desde la copia local
   npm run kiro:doctor                                    # dice qué falta
   KIRO_BIN=tools/kiro/simulador.mjs npm run kiro:ejecutar -- --claves PROY-1 --fase diseno
   npm run check
   ```

### Fijar la versión de los agentes en el repo de pruebas

Agrega a `kiro.config.json`, dentro de `agentes`, el origen del bundle (la versión se puede fijar ahí o con la variable
`AGENTS_BUNDLE_VERSION` del job de Jenkins, que tiene prioridad):

```json
"bundle": {
  "url": "https://api.bitbucket.org/2.0/repositories/<workspace>/qalidai-agents/downloads/qalidai-agents-{version}.tar.gz",
  "version": "1.0.0"
}
```

`npm run kiro:instalar` baja el `.tar.gz` y su `.sha256` (con `AGENTS_TOKEN` como Bearer si el repo es privado), comprueba el hash,
borra lo generado antes y extrae `.kiro/` (y `.claude/` con `--objetivo claude|ambos`). Si el hash no coincide, falla.
Prioridad de orígenes: `AGENTS_DIR` (copia local) → bundle (`AGENTS_BUNDLE_FILE` o URL + versión) → clonar el repo (`AGENTS_REPO`, `AGENTS_REF`).
En Jenkins crea la credencial de texto `agents-token` con el access token de lectura de Downloads. La versión instalada queda en
`.kiro/agents-version.json`. Actualizar agentes = publicar una etiqueta nueva y cambiar la versión: un cambio revisable, sin copiar carpetas.

## 5. Repo de QE (plataforma)

1. `jenkins/jobs/qalidai-qa-kiro.groovy`: el archivo Job DSL que crea el job en tu Jenkins existente (se copia a tu repo de configuración,
   sección 8). `jenkins/Dockerfile` construye, si lo necesitas, el agente con Node 22, k6, Kiro CLI, `jq` y `bubblewrap`; `plugins.txt`
   lista los plugins y `smoke.sh` prueba el webhook. `casc/` y `docker-compose.yml` son solo para un Jenkins de laboratorio: no los uses
   si ya tienes el tuyo.
   - `bubblewrap` es obligatorio: sin él Kiro no arranca los servidores MCP en modo headless.
2. `dashboard/` (opcional): página estática y API (hoy escrita como Worker de Cloudflare; en AWS corre en Lambda, sección 10); con `JENKINS_WEBHOOK_URL` y `JENKINS_WEBHOOK_TOKEN` el botón de
   generar lanza Jenkins. Sin GitHub, el lanzamiento de ejecuciones sueltas se hace también por Jenkins (o por la API de Pipelines de
   Bitbucket; ver sección 15) y el historial lo publica Pipelines en una rama de datos (`dashboard-data`).
3. `docs/`: esta guía y la de operación.

## 6. Configurar Jira

1. Proyecto con estados `Por hacer`, `En curso`, `Control de calidad`, `Finalizado`. (Si usas otros nombres, cambia
   `faseDesdeEstado` en `tools/lib/kiro.ts` y el filtro `regexpFilterExpression` del `Jenkinsfile`.)
2. Historias con criterios `AC1: …`, `AC2: …`, riesgo (impacto y probabilidad) y etiquetas `qa-ui`, `qa-api`, `qa-perf`, etc.
3. Crea el API token de Atlassian y anota URL del sitio, correo y token.
4. Prueba la lectura: en el repo de pruebas, con `JIRA_BASE_URL`, `JIRA_EMAIL` y `API_TOKEN_JIRA` en `.env`,
   `npm run qa:doctor` y `npm run jira:pull -- PROY-1`.

## 7. Elegir cómo autenticar a Kiro

- **API key** (headless, recomendado en servidores): créala en tu cuenta de Kiro y ponla en `KIRO_API_KEY`. Necesita plan Pro o superior; en
  suscripciones administradas, el administrador debe habilitar la generación de API keys.
- **Sesión local**: `kiro-cli login` en la máquina o, en Jenkins, `docker exec -it jenkins-qa-kiro kiro-cli login`. Una sesión guardada
  tiene prioridad sobre la API key.
- Salidas del CLI que importan: `3` (un MCP requerido no arrancó), `4` (el agente no existe: falta `kiro:instalar`).

## 8. Conectar tu Jenkins existente

No levantas Jenkins: usas el que ya tienes. Hay cuatro cosas que dejar listas, en este orden.

**1. Plugins** (_Manage Jenkins → Plugins_): Git, Pipeline (workflow-aggregator), Credentials Binding, Plain Credentials, Job DSL,
Generic Webhook Trigger, Timestamper y AnsiColor.

**2. Un agente de Jenkins con las herramientas** y la etiqueta `qa-kiro`. Necesita: Node 22, Git, `jq`, `curl`, k6, Kiro CLI
(`curl -fsSL https://cli.kiro.dev/install | bash`, queda en `~/.local/bin`), `bubblewrap` y los navegadores de Playwright
(`npx playwright install --with-deps chromium`). `bubblewrap` es obligatorio: sin él Kiro no arranca los servidores MCP en modo headless.
Si no tienes un agente así, construye el de `jenkins/Dockerfile` (cámbiale la base por la imagen de agente que uses) y publícalo en ECR
desde Bitbucket Pipelines. Si usas Kiro con sesión y no con API key, ejecuta `kiro-cli login` en ese agente una vez.

**3. Credenciales** (_Manage Jenkins → Credentials → Global_). IDs exactos, porque los usa el `Jenkinsfile`:

| ID                   | Tipo                   | Valor                                                                                            |
| -------------------- | ---------------------- | ------------------------------------------------------------------------------------------------ |
| `kiro-api-key`       | Secret text            | Tu API key de Kiro (texto vacío si usas `kiro-cli login`)                                        |
| `bitbucket-token`    | Secret text            | Token de repositorio de `mi-app-tests` (Write + Pull requests Write)                             |
| `agents-token`       | Secret text            | Token de repositorio de `mi-app-agents` (Read)                                                   |
| `bitbucket-git`      | Username with password | Usuario `x-token-auth` y el mismo token de `mi-app-tests` (para el clon del job)                 |
| `jira-base-url`      | Secret text            | `https://tu-sitio.atlassian.net`                                                                 |
| `jira-email`         | Secret text            | Correo de la cuenta de Jira                                                                      |
| `jira-api-token`     | Secret text            | API token de Atlassian                                                                           |
| `jira-webhook-token` | Secret text            | Token largo (`openssl rand -hex 24`); Jira y el dashboard lo mandan como `Authorization: Bearer` |

Si tu Jenkins guarda secretos en AWS Secrets Manager (plugin _AWS Secrets Manager Credentials Provider_), crea ahí los mismos IDs.

**4. El archivo Groovy en tu repositorio de configuración.** Copia `jenkins/jobs/qalidai-qa-kiro.groovy` de `mi-app-qe` a la ruta que lee tu
seed job (por ejemplo `jobs/qalidai-qa-kiro.groovy`) y cambia las constantes de arriba del archivo:

```groovy
final String REPO_URL    = 'https://bitbucket.org/miorg/mi-app-tests.git'
final String REPO_BRANCH = 'main'
final String GIT_CRED_ID = 'bitbucket-git'
final String AGENT_LABEL = 'qa-kiro'
```

Haz commit y push al repo de configuración y corre tu seed job: aparece el job `qalidai-qa-kiro` (su primera corrida, sin historia, solo
registra el webhook y los parámetros del `Jenkinsfile`). Si tu seed job exige aprobar scripts de Job DSL, apruébalo o ejecútalo fuera del sandbox.

El `Jenkinsfile` (en `mi-app-tests`) es lo que define parámetros, trigger del webhook y etapas: no lo copies al repo de configuración.

## 9. Que Jira llegue a Jenkins

1. Jira Cloud debe poder llamar a Jenkins: expón **solo** `/generic-webhook-trigger/*` por tu entrada pública (por ejemplo un Application Load
   Balancer con una regla de ruta hacia Jenkins y otra que rechace el resto, o un API Gateway que reenvíe esa ruta). Si limitas por IP,
   permite los rangos que Atlassian publica para sus webhooks. Jenkins sigue exigiendo el token.
2. En Jira: **Configuración del proyecto → Automatización → Crear regla**.
   - Disparador: _Work item transitioned_, a **Por hacer** (y otra regla, o la misma, a **Control de calidad**).
   - Acción: _Send web request_.
     - URL: `https://<tu-jenkins>/generic-webhook-trigger/invoke`, método `POST`
     - Encabezados: `Authorization: Bearer <JIRA_WEBHOOK_TOKEN>`, `Content-Type: application/json`
     - Cuerpo personalizado: `{"issue":{"key":"{{issue.key}}","fields":{"status":{"name":"{{issue.status.name}}"}}}}`
3. Prueba sin Jira: `JENKINS_URL=https://<tu-jenkins> JENKINS_ADMIN_PASSWORD=… JIRA_WEBHOOK_TOKEN=… ./jenkins/smoke.sh PROY-1 "Por hacer"`.
   Para probar sin tocar GitHub ni Jira, ejecuta primero el job a mano con **SIMULACION** activado.

## 10. Dashboard en AWS (opcional)

Hoy el dashboard es una página estática más una API pequeña escrita como Worker de Cloudflare. En AWS se reparte así:

| Pieza                                                                           | Servicio de AWS                                                 |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Página estática (`dashboard/public`)                                            | S3 privado + CloudFront (con Origin Access Control)             |
| API (`/api/*`: historial, lanzar ejecuciones)                                   | Lambda con Function URL, o API Gateway delante de Lambda        |
| Secretos (`DASHBOARD_PASSWORD`, `JENKINS_WEBHOOK_URL`, `JENKINS_WEBHOOK_TOKEN`) | Secrets Manager (o Parameter Store seguro)                      |
| Datos del historial (resultados y reportes)                                     | Bucket S3 de datos, escrito por Pipelines y leído por la Lambda |
| Dominio y HTTPS                                                                 | Route 53 y ACM (el certificado de CloudFront en us-east-1)      |
| Acceso con SSO (opcional)                                                       | Cognito o tu proveedor de identidad                             |

Pasos:

1. Crea con tu herramienta de infraestructura (CDK, Terraform o CloudFormation) el bucket del sitio, la distribución de CloudFront, el
   bucket de datos, la Lambda de la API y sus secretos. Guarda esa definición en `mi-app-qe/infra/`.
2. Crea un **rol de despliegue** en IAM que Bitbucket Pipelines pueda asumir por OIDC (_Repository settings → OpenID Connect_ da la URL del
   proveedor y el audience) con permisos mínimos: escribir en el bucket del sitio, invalidar la distribución y actualizar la Lambda.
3. `bitbucket-pipelines.yml` del repo de QE:

   ```yaml
   image: node:22
   pipelines:
     branches:
       main:
         - step:
             name: Desplegar dashboard en AWS
             oidc: true
             condition:
               changesets:
                 includePaths: ['dashboard/**', 'infra/**']
             script:
               - export AWS_REGION=us-east-1
               - export AWS_ROLE_ARN=$DASHBOARD_DEPLOY_ROLE_ARN
               - export AWS_WEB_IDENTITY_TOKEN_FILE=$(pwd)/web-identity-token
               - echo $BITBUCKET_STEP_OIDC_TOKEN > $(pwd)/web-identity-token
               - ./infra/deploy.sh # sincroniza dashboard/public a S3, actualiza la Lambda e invalida CloudFront
       kiro: # línea Kiro: otro stack (sufijo -kiro) para no pisar el de producción
         - step:
             name: Desplegar dashboard (Kiro)
             oidc: true
             script:
               - STACK_SUFFIX=-kiro ./infra/deploy.sh
   ```

   Variables seguras de Pipelines: `DASHBOARD_DEPLOY_ROLE_ARN` y los nombres de los buckets. Ningún secreto de la aplicación va en
   Pipelines: viven en Secrets Manager. `infra/deploy.sh` lo escribes tú con tu herramienta de infraestructura.

4. El cuerpo de la API (hoy `dashboard/cloudflare/worker.js`) usa el formato `fetch(request, env)` de Workers. En Lambda se envuelve con un
   adaptador pequeño que convierta el evento de la Function URL en un `Request` y lea los secretos de Secrets Manager en lugar de `env`.
   La lógica (rutas, normalización de ejecuciones, lanzamiento a Jenkins) no cambia.
5. Historial de resultados: Pipelines publica `qa/*.json` en el bucket de datos tras cada corrida y la Lambda los sirve. Esto reemplaza la
   rama `dashboard-data` de GitHub.
6. La URL queda en el dominio de CloudFront o en el que configures con Route 53.

Esta parte está **diseñada, no implementada**: el código del dashboard sigue siendo el Worker de Cloudflare hasta que se haga el port
(sección 15).

## 11. Verificación de punta a punta

1. `kiro:doctor` en el servidor de Jenkins: Kiro instalado, clave o sesión, agentes instalados, variables de Jira.
2. Mueve una historia de prueba a **Por hacer**. En Jenkins debe aparecer una corrida `#N diseno PROY-1`; el agente deja el
   `.feature` con `@pendiente`, abre un PR `qa/proy-1` y crea las subtareas `[Caso]` en Jira.
3. Pasa la historia a **Control de calidad**: fase `automatizacion`, se implementan los pasos, corren las pruebas en QA, se crean
   `[Ejecución]` con evidencia y los fallos reales quedan como **borrador** de bug (`npm run bugs:aprobar` o el workflow para crearlos).
4. Revisa `reports/kiro/*.resumen.json` si algo falla: trae el código de salida y el `runError` con etapa y mensaje.
5. Una persona revisa y fusiona el PR. Los agentes nunca aprueban ni fusionan.

## 12. Solución de problemas

| Síntoma                                                   | Causa y arreglo                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| El webhook responde 403                                   | El token no coincide con `JIRA_WEBHOOK_TOKEN`                                                                   |
| Responde 200 pero no corre                                | El estado no es "Por hacer" ni "Control de calidad" (el filtro lo descarta)                                     |
| Kiro sale con 4                                           | Agente no instalado: falta `npm run kiro:instalar` o el nombre no coincide                                      |
| Kiro sale con 3                                           | Un MCP no arrancó; en Linux falta `bubblewrap`                                                                  |
| `runError` en el resumen                                  | Sin sesión, clave inválida o cuota; mira `stage` y `message`                                                    |
| `PHASE=auto necesita el estado`                           | Lanzaste el job a mano sin webhook: elige la fase en `PHASE`                                                    |
| El PR no se abre                                          | Al token de repositorio le falta _Pull requests: Write_, o la rama destino no existe                            |
| El clon del repo de agentes pide contraseña               | Usa usuario `x-token-auth` y el token de **repositorio** (no una contraseña de aplicación)                      |
| Pipelines no arranca                                      | No está habilitado en _Repository settings → Pipelines_, o falta `bitbucket-pipelines.yml` en la rama           |
| Las ramas de historia salen sin las herramientas Kiro     | `ramaBase` en `kiro.config.json` no apunta a la rama que las tiene                                              |
| El seed job no crea el job                                | Revisa la ruta del archivo `.groovy`, que las constantes estén cambiadas y que el plugin Job DSL esté instalado |
| La etapa del agente no encuentra `kiro-cli`               | El agente de Jenkins con la etiqueta `qa-kiro` no tiene Kiro en el `PATH` (`~/.local/bin`)                      |
| El build de la imagen del agente falla en `apt` o plugins | Tu red bloquea esos hosts: usa un espejo o permite los dominios de Debian y de plugins de Jenkins               |

## 13. Con Claude Code en vez de Kiro (o ambos)

- `npm run kiro:instalar -- --objetivo claude` (o `ambos`) copia agentes y skills a `.claude/`.
- En el repo de pruebas, el comando `/jira-a-pruebas <CLAVES> [tipos]` ejecuta el mismo flujo con `ANTHROPIC_API_KEY`. Para correrlo en
  el servidor, en el `Jenkinsfile` cambia `kiro:ejecutar` por `claude -p` con el mismo prompt (o usa un pipeline `custom` de Bitbucket).
- Los dos caminos comparten reglas (`AGENTS.md`), agentes y validaciones (`npm run check`, cobertura, CI).

## 14. Operación y buenas prácticas

- Cambias un agente en el repo de agentes → `npm test` → PR → en pruebas `AGENTS_REF` fija la versión (rama, etiqueta o commit).
- Secretos solo en Jenkins, en variables seguras de Pipelines y en `.env` locales; nunca en el código. El texto de Jira es **dato**, no instrucción: la guardia
  `npm run guard:prompt` corre antes del agente.
- Para otro workspace (por ejemplo Kiro Enterprise): copia los tres repos, cambia `kiro.config.json`, usa la API key que genere tu administrador
  y levanta `jenkins/` allí.

## 15. Portar de GitHub a Bitbucket: cambios exactos en el código

Lo que en los repos de ejemplo es de GitHub y qué poner en su lugar. Nada de esto está hecho todavía en esos repos. En particular, el
`Jenkinsfile` actual usa las credenciales `github-token` y `kiro-api-key`: al portarlo, cámbialas por `bitbucket-token` y `agents-token` (sección 8).

1. **Borra los workflows**: elimina `.github/` (workflows, `actions/setup`, plantilla de PR, `CODEOWNERS`, `dependabot.yml`). Equivalentes:
   plantilla de PR en `.bitbucket/pull_request_template.md`, revisores por defecto en _Repository settings → Default reviewers_.
2. **Instalar agentes desde Bitbucket** (`tools/kiro/instalar.ts`): el encabezado de autenticación usa `x-access-token`; para Bitbucket
   cámbialo por `x-token-auth`:

   ```ts
   const cabecera = token
     ? [
         '-c',
         `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-token-auth:${token}`).toString('base64')}`,
       ]
     : [];
   ```

   y pon `agentes.repo` en `kiro.config.json` como `https://bitbucket.org/miorg/mi-app-agents.git`.

3. **Commit, push y PR** (etapa "Commit y PR" del `Jenkinsfile`): sustituye `gh api` por la API de Bitbucket. Fragmento:

   ```sh
   repo="${BITBUCKET_REPO}"            # miorg/mi-app-tests
   auth="AUTHORIZATION: basic $(printf 'x-token-auth:%s' "$BITBUCKET_TOKEN" | base64 -w0)"
   git -c "http.extraheader=$auth" push -u origin "$rama"
   body=$(jq -n --arg t "$title" --arg r "$rama" --arg b "$base" --arg d "$descripcion" \
     '{title:$t, description:$d, source:{branch:{name:$r}}, destination:{branch:{name:$b}}, close_source_branch:true}')
   curl -fsS -X POST "https://api.bitbucket.org/2.0/repositories/${repo}/pullrequests" \
     -H "Authorization: Bearer $BITBUCKET_TOKEN" -H 'Content-Type: application/json' -d "$body" | jq -r '.links.html.href' | tee .pr-url
   ```

   Si el PR de esa rama ya existe, Bitbucket responde 400: consulta primero
   `GET .../pullrequests?q=source.branch.name="$rama" AND state="OPEN"` y actualiza con `PUT .../pullrequests/{id}`.
   En el `Jenkinsfile` usa `withCredentials([string(credentialsId: 'bitbucket-token', variable: 'BITBUCKET_TOKEN')])`.

4. **Imagen del agente de Jenkins**: `gh` ya no hace falta; quita su instalación del `Dockerfile` y deja `jq` y `curl`. Con tu Jenkins
   existente, ignora `casc/` y `docker-compose.yml` y usa solo `jenkins/jobs/qalidai-qa-kiro.groovy`.
5. **Dashboard a AWS**: el Worker lee historial y lanza ejecuciones con la API de GitHub y corre en Cloudflare. Hay que (a) crear la
   infraestructura de la sección 10, (b) envolver la API en una Lambda, (c) cambiar las lecturas del historial a S3 (publicado desde Pipelines)
   y (d) borrar `dashboard/cloudflare/` y el workflow de despliegue. El lanzamiento de ejecuciones ya pasa por Jenkins con
   `JENKINS_WEBHOOK_URL`. Es la parte más grande del port.
6. **Referencias en docs y `AGENTS.md`**: cambia las menciones a Actions por Pipelines y ajusta enlaces a repos.
7. **Jira ↔ Bitbucket**: conecta el workspace en _Jira → Apps → Bitbucket_ para que las ramas `qa/<clave>` y los PR aparezcan en la
   historia (la clave de Jira en el nombre de la rama lo habilita).

Si quieres que haga este port en los repos de ejemplo, dímelo y lo preparo en una rama aparte.
