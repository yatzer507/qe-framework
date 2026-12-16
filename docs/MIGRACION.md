# Guía de migración: AWS, Bitbucket y otros CI

Estado: **documentado, no implementado**. Esta guía describe cómo llevar `qe-framework` y `qalidai-tests` fuera de
GitHub y Cloudflare cuando se decida hacerlo. Hoy todo sigue funcionando en GitHub Actions + Cloudflare Workers y no hay
que cambiar nada para usarlo.

El detalle paso a paso de los agentes en AWS (código de `agent.py`, `.circleci/config.yml` completo, reglas de Jira
Automation y diagrama) está en el documento compartido **"Ruta: agentes QA con AgentCore, Bedrock, CircleCI y Bitbucket"**.
Esta guía es el resumen versionado con el repo y agrega el dashboard, otros CI y el endurecimiento de seguridad.

## 1. Qué es portable y qué cambia

El núcleo no depende del proveedor: Playwright, playwright-bdd, k6, los `.feature`, `AGENTS.md`, los playbooks de
`.claude/agents/`, `npm run check`, la cobertura, el triage y `jira:sync` corren igual en cualquier máquina con Node 22,
los navegadores de Playwright y k6. Todo se lanza con scripts de `npm`, así que un pipeline nuevo solo tiene que llamar a
los mismos comandos.

| Pieza                 | Hoy                                           | Opción AWS                                      | Otras opciones                                      |
| --------------------- | --------------------------------------------- | ----------------------------------------------- | --------------------------------------------------- |
| Repositorio           | GitHub                                        | CodeCommit (verificar disponibilidad al migrar) | Bitbucket Cloud, GitLab                             |
| CI de pruebas         | GitHub Actions (`ci.yml`, `nightly.yml`)      | CodeBuild + CodePipeline                        | Bitbucket Pipelines, CircleCI, GitLab CI, Azure     |
| Agente QA             | `anthropics/claude-code-action` en Actions    | Bedrock AgentCore Runtime (Claude Agent SDK)    | Claude Code en el runner del CI elegido             |
| Modelo                | API de Anthropic (`ANTHROPIC_API_KEY`)        | Amazon Bedrock (`CLAUDE_CODE_USE_BEDROCK=1`)    | Google Vertex AI                                    |
| Disparo desde Jira    | Jira Automation → `repository_dispatch`       | Jira Automation → API Gateway → Lambda          | API de pipelines del CI (Bitbucket, GitLab, Circle) |
| Evidencia e historial | Artefactos de Actions + rama `dashboard-data` | S3 (cifrado, ciclo de vida)                     | Artefactos del CI + almacenamiento de objetos       |
| Dashboard             | Cloudflare Worker `qe-dashboard`              | S3 + CloudFront (página) y Lambda (API)         | Cualquier hosting estático + función                |
| Secretos              | Secrets de GitHub                             | Secrets Manager + roles IAM (OIDC desde el CI)  | Variables protegidas del CI, Vault                  |

## 2. Endurecimiento de seguridad (antes de cualquier migración)

Esto aplica aunque no se migre nada y es lo primero que conviene hacer al pasar de demo a uso en empresa.

1. **Repos privados.** `qe-framework` y `qalidai-tests` son públicos hoy. Pasarlos a privados en
   _Settings → General → Danger Zone → Change visibility_. Revisar antes el historial con un escáner de secretos (`gitleaks detect` o
   `npx secretlint "**/*"`) por si algún secreto llegó a subirse; si apareciera uno, rotarlo, no solo borrarlo.
2. **Dashboard con SSO.** Reemplazar la clave compartida (`DASHBOARD_PASSWORD`) por **Cloudflare Access** con el
   proveedor de identidad de la empresa (Google Workspace, Entra ID, Okta): _Zero Trust → Access → Applications_ sobre
   `qe-dashboard.<cuenta>.workers.dev` o un dominio propio, con una política por grupo. El Worker puede leer la identidad
   de la cabecera `Cf-Access-Authenticated-User-Email` para auditar quién lanzó cada ejecución.
3. **Tokens con permisos mínimos.**
   - `DASHBOARD_GITHUB_TOKEN`: token _fine-grained_ limitado a los dos repos, con `Actions: read and write` y
     `Contents: read`. Nada de tokens clásicos con `repo`.
   - `API_TOKEN_JIRA`: cuenta de servicio de Jira con acceso solo al proyecto SCRUM, no el token personal.
   - `ANTHROPIC_API_KEY`: una clave por repo en un workspace de la consola con límite de gasto.
   - Fijar una fecha de expiración (90 días) y anotarla en el inventario de secretos.
4. **Entornos protegidos de GitHub** (`qa`, `staging`) con revisores obligatorios para los workflows que escriben en
   Jira o despliegan el dashboard.
5. **Rama `main` protegida**: solo por PR, CI verde, una aprobación humana. El agente nunca fusiona.
6. **Datos**: solo datos sintéticos (ver `agt-dsn-data-custodian`). Ninguna prueba ni agente apunta a producción.

## 3. Modelos de Claude en Amazon Bedrock

Es el cambio más pequeño y se puede hacer sin migrar nada más: Claude Code y el Agent SDK leen estas variables.

```bash
export CLAUDE_CODE_USE_BEDROCK=1
export AWS_REGION=us-east-1
export ANTHROPIC_MODEL='<id o ARN del perfil de inferencia>'
```

1. Habilitar los modelos de Anthropic en la consola de Bedrock (formulario de caso de uso, una vez por cuenta).
2. Política IAM `qa-bedrock-invoke` con `bedrock:InvokeModel` y `bedrock:InvokeModelWithResponseStream` sobre los
   perfiles de inferencia. Adjuntarla al rol que use el CI.
3. Un _application inference profile_ por equipo para ver el costo separado en Cost Explorer.
4. En GitHub Actions, `aws-actions/configure-aws-credentials` con OIDC (sin llaves de larga duración) y
   `use_bedrock: "true"` en `claude-code-action`.
5. `qa:doctor` debería aceptar las dos rutas: credenciales AWS + `CLAUDE_CODE_USE_BEDROCK`, o `ANTHROPIC_API_KEY`.

Referencia: [Claude Code en Amazon Bedrock](https://code.claude.com/docs/en/amazon-bedrock). Verificar los IDs de modelo
vigentes al momento de migrar.

## 4. Dashboard en AWS

El Worker (`dashboard/cloudflare/worker.js`) usa la API `fetch` estándar, así que se porta casi sin cambios.

| Parte                        | En Cloudflare                     | En AWS                                                                 |
| ---------------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| Página (`dashboard/public/`) | `env.ASSETS` del Worker           | Bucket S3 privado + CloudFront con Origin Access Control               |
| API (`/api/*`)               | `worker.js`                       | Lambda (Node 22) detrás de CloudFront como segundo origen (`/api/*`)   |
| Secretos                     | `wrangler secret`                 | Secrets Manager, leídos por la Lambda al arrancar                      |
| Historial y evidencia        | Rama `dashboard-data` vía GitHub  | Igual, o bucket S3 `qa-evidencia-<cuenta>` (recomendado si se va a S3) |
| Autenticación                | Clave o Cloudflare Access         | Cognito (Hosted UI) o IAM Identity Center con el SSO de la empresa     |
| Despliegue                   | `deploy-dashboard.yml` + wrangler | CDK o SAM desde el CI con OIDC                                         |

Pasos:

1. Extraer la lógica de `worker.js` a un módulo `dashboard/lib/api.js` que reciba un `Request` y devuelva un `Response`.
   El Worker y la Lambda quedan como adaptadores finos (la Lambda convierte el evento de la Function URL o de API Gateway
   a `Request`).
2. Variables que hoy lee el Worker y que la Lambda necesita igual: `GITHUB_REPO`, `TESTS_REPO`, `WORKFLOW`,
   `WORKFLOW_REF`, `TESTS_WORKFLOW`, `TESTS_GENERATE_WORKFLOW`, `DATA_BRANCH`, `GITHUB_TOKEN`, `DASHBOARD_PASSWORD`.
3. Si el CI deja de ser GitHub Actions, el botón "Lanzar" debe llamar a la API del CI nuevo (sección 6) en lugar de
   `workflow_dispatch`. Conviene aislarlo en una función `lanzarEjecucion(proveedor, parametros)`.
4. Si el historial pasa a S3, reemplazar la lectura de la rama `dashboard-data` por `GetObject` sobre
   `qa/history.json` y `qa/runs/<id>/`.
5. Plantilla mínima de infraestructura (CDK): bucket S3 de página, bucket de evidencia (cifrado SSE-S3, bloqueo de acceso
   público, ciclo de vida a 90 días), distribución CloudFront con dos orígenes, Lambda con rol de lectura de los secretos
   `qa/*` y del bucket de evidencia.

## 5. Agentes en AWS (AgentCore)

Resumen; el código completo está en el documento de la ruta.

- El agente se empaqueta como contenedor (Python 3.12 + Node 22 + Claude Code + Playwright + k6) con un `agent.py` que
  recibe `{clave, fase}`, valida la entrada, clona el repo, ejecuta `/jira-a-pruebas <CLAVE> fase=<fase>` con el Claude
  Agent SDK y abre un PR.
- Se despliega con el CLI de AgentCore (`agentcore create`, `agentcore dev`, `agentcore deploy`).
- Jira Automation llama a API Gateway → Lambda → `InvokeAgentRuntime`, con un secreto compartido en la cabecera.
- Los secretos (Jira, token del repo) van en Secrets Manager o AgentCore Identity, nunca en la imagen.
- Las trazas de AgentCore (CloudWatch) reemplazan a `reports/agent/` como registro de lo que hizo el agente.
- Alternativa más simple: no usar AgentCore y correr Claude Code dentro del CI elegido con Bedrock como modelo (igual que
  hoy en Actions). AgentCore conviene cuando hay varios equipos y se quieren sesiones aisladas, escalado y trazas.

## 6. Otros CI

Todos siguen el mismo esqueleto: `npm ci` → `npx bddgen` → `npm run check` → matriz de Playwright por proyecto (con
`--shard`) → k6 smoke → `coverage`, `results`, `triage` → `jira:sync` y publicación de evidencia. La imagen
`mcr.microsoft.com/playwright:v<versión>-noble` trae los navegadores; k6 con `grafana/k6:<versión>`. Fijar la versión
igual a la de `package.json`.

### Bitbucket Pipelines

- Repos: `git clone --mirror` de GitHub y `git push --mirror` al workspace de Bitbucket. Conectar Bitbucket en
  Jira (_Herramientas de desarrollo_) para ver ramas y PR en cada historia.
- `bitbucket-pipelines.yml` con `pull-requests` (calidad + pasos `parallel` por proyecto), `custom: regresion-nocturna`
  para la nocturna (programada en _Pipelines → Schedules_) y `custom` por fase del agente.
- AWS sin llaves: `oidc: true` en el paso y un rol IAM que confíe en el proveedor OIDC del workspace.
- Variables protegidas por _Deployment environment_ (`qa`, `staging`).
- Disparo desde Jira o el dashboard: `POST /2.0/repositories/<ws>/<repo>/pipelines/` con
  `target.selector.type = custom`.
- PR del agente: `POST /2.0/repositories/<ws>/<repo>/pullrequests` con un _repository access token_
  (`repository:write`, `pullrequest:write`).
- Limitación: los merge checks obligatorios requieren Bitbucket Premium.

### CircleCI

- Proyecto conectado a GitHub o Bitbucket; `.circleci/config.yml` con `parallelism` + `--shard`, `matrix` por proyecto y
  disparador programado para la nocturna.
- AWS con OIDC (`circleci/aws-cli` orb, `role_arn`); secretos en _contexts_ restringidos a un grupo.
- Disparo: `POST /api/v2/project/<slug>/pipeline` con parámetros.
- El `config.yml` completo está en el documento de la ruta.

### GitLab CI

- `.gitlab-ci.yml` con etapas `calidad`, `pruebas` (`parallel: matrix` por proyecto), `perf`, `reporte`.
- `rules` con `$CI_PIPELINE_SOURCE == "merge_request_event"` para PR y `"schedule"` para la nocturna.
- AWS con `id_tokens` (OIDC) y `aws sts assume-role-with-web-identity`.
- Disparo: _pipeline trigger token_ y `POST /api/v4/projects/<id>/trigger/pipeline` con variables `CLAVE` y `FASE`.
- Reportes: `artifacts:reports:junit` muestra los resultados en el merge request.

### AWS CodeBuild / CodePipeline

- `buildspec.yml` con la imagen de Playwright como imagen personalizada (ECR) y `batch: build-matrix` para los proyectos.
- El rol de servicio de CodeBuild sustituye al OIDC: Bedrock, Secrets Manager y S3 de evidencia por política.
- Fuente desde Bitbucket o GitHub con una conexión de CodeConnections; la nocturna con una regla de EventBridge.
- Bueno para k6 de carga contra ambientes internos (VPC) sin exponerlos.

### Azure DevOps

- `azure-pipelines.yml` con `strategy: matrix`; resultados JUnit con `PublishTestResults@2`.
- Modelo vía API de Anthropic o Bedrock (conexión de servicio de AWS).

## 7. Orden sugerido y criterios de salida

Cada fase deja un camino que funciona y se puede volver atrás. GitHub Actions sigue activo hasta cerrar la fase 3.

| Fase | Qué se hace                                    | Criterio para pasar a la siguiente                                  | Esfuerzo |
| ---- | ---------------------------------------------- | ------------------------------------------------------------------- | -------- |
| 0    | Endurecimiento (sección 2)                     | Repos privados, dashboard con SSO, tokens fine-grained              | 1–2 días |
| 1    | Bedrock como proveedor del modelo (sección 3)  | Un ciclo diseño + automatización de una HU con Bedrock              | 2–3 días |
| 2    | Repos y CI nuevos en paralelo (sección 6)      | Dos semanas con el CI nuevo verde y mismos resultados               | 1–2 sem. |
| 3    | Evidencia en S3 y dashboard en AWS (sección 4) | Historial y "Lanzar" funcionando contra el CI nuevo; apagar Actions | 1 sem.   |
| 4    | Agente en AgentCore (sección 5), opcional      | Diseño, automatización y reparación desde Jira sin Actions          | 2–3 sem. |

## 8. Lista de verificación

- [ ] Inventario de secretos actuales (GitHub, Cloudflare) y su equivalente en el destino.
- [ ] Ningún secreto en imágenes, repos ni logs (secretlint en el CI nuevo).
- [ ] OIDC o roles en lugar de llaves de AWS en todos los CI.
- [ ] Mismas versiones de Node, Playwright y k6 que en `package.json` y `.nvmrc`.
- [ ] Líneas base visuales regeneradas en el runner nuevo (cambia la fuente del sistema).
- [ ] `npm run check`, cobertura y triage iguales en el CI viejo y el nuevo durante el paralelo.
- [ ] `jira:sync` escribiendo `[Ejecución]` y bugs desde el CI nuevo.
- [ ] Dashboard leyendo el historial nuevo y lanzando en el CI nuevo.
- [ ] Presupuesto y alertas de costo (Bedrock, AgentCore, minutos de CI).
- [ ] Actualizar `README.md`, `docs/ONBOARDING.md` de `qalidai-tests` y la memoria del proyecto.

## 9. Riesgos

- **AgentCore cambia rápido**: fijar la versión del CLI y revisar la documentación al empezar.
- **Cupos de Bedrock** por cuenta y región: pedir aumento antes de sumar equipos.
- **Doble CI** durante el paralelo duplica trabajo: limitarlo a dos semanas.
- **Diferencias de render** entre runners: las pruebas visuales fallarán hasta regenerar las líneas base.
- **Pruebas de carga reales** solo contra ambientes propios, nunca contra las apps demo (saucedemo, dummyjson).
