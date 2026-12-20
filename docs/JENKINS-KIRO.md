# Línea Kiro + Jenkins

Misma plataforma de QA, pero el agente que escribe y repara las pruebas es **Kiro CLI** y quien lo dispara es **Jenkins** cuando
una historia de Jira cambia de estado. La línea de Claude Code + GitHub Actions sigue intacta en `main`; esta vive en la rama
`claude/project-thread-dmas0c` de cada repo (úsala como "rama Kiro" hasta decidir fusionarla).

## Los tres repos

| Repo                                                               | Qué contiene                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| [`qalidai-tests`](https://github.com/yatzer507/qalidai-tests)      | Las pruebas automatizadas (Gherkin, pasos, datos, k6), el `Jenkinsfile` y los comandos `npm run kiro:*` |
| [`qalidai-agents`](https://github.com/yatzer507/qalidai-agents)    | **Agentes y skills** (fuente única) y el generador para Kiro y Claude Code                              |
| [`qe-framework`](https://github.com/yatzer507/qe-framework) (este) | La plataforma: dashboard, Jenkins listo para levantar (`jenkins/`) y esta guía                          |

## Flujo

```text
Jira (HU cambia de estado) → Automation: "Send web request" → Jenkins /generic-webhook-trigger
   "Por hacer"          → fase diseno          "Control de calidad" → fase automatizacion
Jenkinsfile (qalidai-tests):
   Entrada (estado→fase) → Rama qa/<clave> → Preparar (bddgen, navegadores, kiro:instalar)
   → Guardia anti prompt injection → Agente: kiro-cli chat --v3 --no-interactive --agent agt-ctl-orchestrator
   → (automatización) pruebas en QA + k6 → Commit y PR → Jira: subtareas [Caso]/[Ejecución], bugs en borrador, aviso
```

El dashboard (Worker `qe-dashboard-kiro`) puede lanzar lo mismo: con los secrets `JENKINS_WEBHOOK_URL` y `JENKINS_WEBHOOK_TOKEN`
el botón de generar llama al webhook de Jenkins en vez de a GitHub Actions y la vista muestra "Agente: Kiro CLI + Jenkins".

## Puesta en marcha

1. **Jenkins**: `cp jenkins/.env.example jenkins/.env`, completa los valores y
   `docker compose -f jenkins/docker-compose.yml --env-file jenkins/.env up -d --build`. Entra con `admin` y tu
   `JENKINS_ADMIN_PASSWORD`; el job `qalidai-qa-kiro` ya existe (Configuration as Code) y su primera corrida solo registra el webhook.
2. **Kiro** (elige una):
   - API key: crea la clave en tu cuenta de Kiro (requiere plan Pro, Pro+, Pro Max o Power) y ponla en `KIRO_API_KEY`.
   - Cuenta local: `docker exec -it jenkins-qa-kiro kiro-cli login` (la sesión queda en el volumen `jenkins_home`).
     Una sesión guardada tiene prioridad sobre la API key.
3. **Credenciales** (las crea `jenkins/casc/jenkins.yaml` desde `jenkins/.env`): `github-token` (contents y pull requests en
   escritura sobre `qalidai-tests`, lectura de `qalidai-agents`), `jira-base-url`, `jira-email`, `jira-api-token` y
   `jira-webhook-token`.
4. **Jira Automation** (una regla por estado, o una con los dos): disparador _Work item transitioned_ hacia **Por hacer** o
   **Control de calidad** → acción _Send web request_:
   - URL: `https://<tu-jenkins>/generic-webhook-trigger/invoke`, método `POST`
   - Encabezados: `Authorization: Bearer <JIRA_WEBHOOK_TOKEN>` y `Content-Type: application/json`
   - Cuerpo (Custom data): `{"issue":{"key":"{{issue.key}}","fields":{"status":{"name":"{{issue.status.name}}"}}}}`
5. **Que Jira llegue a Jenkins**: Jenkins debe ser alcanzable desde Internet solo en `/generic-webhook-trigger/*`. Con
   Cloudflare Tunnel: `docker compose --profile tunnel up -d` y publica el hostname hacia `http://jenkins:8080` restringido a esa ruta.
6. **Dashboard**: en los secrets del repo agrega `JENKINS_WEBHOOK_URL` y `JENKINS_WEBHOOK_TOKEN` y corre el workflow
   _Deploy dashboard (Kiro)_ (se despliega solo al cambiar `dashboard/` en la rama Kiro).

## Versiones de los agentes (bundle)

Además de clonar `qalidai-agents`, el repo de pruebas puede instalar un **bundle versionado**. Al subir una etiqueta `v*` en el repo de
agentes, su pipeline de Bitbucket genera `qalidai-agents-<versión>.tar.gz` (+ `.sha256`) con `.kiro/` y `.claude/` ya generados y lo
publica en Downloads. En `qalidai-tests`, `kiro.config.json` trae `agentes.bundle.url` (con `{version}`) y la versión sale de
`AGENTS_BUNDLE_VERSION` o `agentes.bundle.version`. `npm run kiro:instalar` verifica el sha256 y falla si no coincide.
Un archivo local también sirve: `AGENTS_BUNDLE_FILE=/ruta/qalidai-agents-1.0.0.tar.gz`. Detalle y pipeline: sección 3 de
[DESDE-CERO.md](DESDE-CERO.md). Prioridad: `AGENTS_DIR`, bundle, clonar el repo.

## Usar los agentes sin Jenkins

```bash
cd qalidai-tests
npm run kiro:doctor                       # qué falta (Kiro, clave, agentes, Jira)
npm run kiro:instalar                     # baja qalidai-agents y genera .kiro/ (AGENTS_DIR=../qalidai-agents para usar la copia local)
npm run kiro:ejecutar -- --claves SCRUM-11 --fase diseno --dry-run     # ver el comando y el prompt
npm run kiro:ejecutar -- --claves SCRUM-11 --fase diseno               # correr de verdad
kiro-cli chat --agent agt-ctl-orchestrator                              # o conversar a mano con cualquier agente
```

Con Claude Code: `npm run kiro:instalar -- --objetivo claude` (o `ambos`) y el comando `/jira-a-pruebas` de siempre.

## Un workspace nuevo con Kiro Enterprise

1. Forkea o copia los tres repos y apunta `kiro.config.json` (`agentes.repo`, `agentes.ref`, `ramaBase`) a los tuyos.
2. Levanta Jenkins con la misma carpeta `jenkins/` y la `KIRO_API_KEY` que genere el administrador de tu organización
   (las suscripciones administradas necesitan tener habilitada la generación de API keys).
3. Para una versión fija de los agentes: `AGENTS_REF=<etiqueta o commit>` (parámetro del job o variable del entorno).

## Pruebas del pipeline sin cuenta

El parámetro **SIMULACION** del job usa `tools/kiro/simulador.mjs` (imita `kiro-cli chat --no-interactive`) y no toca GitHub ni
Jira: sirve para verificar el webhook, el estado→fase, la instalación de agentes y el código de salida. `jenkins/smoke.sh`
manda el mismo evento que Jira y espera el resultado.

## Solución de problemas

| Síntoma                                     | Causa y arreglo                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| El webhook responde 403                     | El token no coincide con `JIRA_WEBHOOK_TOKEN` (va en `Authorization: Bearer`)                  |
| Jenkins responde 200 pero no corre          | El estado no es "Por hacer" ni "Control de calidad" (el filtro lo descarta a propósito)        |
| Salida 4 de Kiro                            | El agente no está instalado: falta `npm run kiro:instalar` o el nombre no coincide             |
| Salida 3 de Kiro                            | Un servidor MCP no arrancó. En Linux Kiro exige `bubblewrap` (viene en la imagen) para los MCP |
| `runError` en `reports/kiro/*.resumen.json` | Mira `stage` y `message`: sin sesión, cuota o clave inválida salen ahí                         |
| `PHASE=auto necesita el estado`             | Lanzaste el job a mano sin webhook: elige la fase en el parámetro `PHASE`                      |
