# Guía desde cero: framework de QE con agentes (Kiro o Claude) y Jenkins

Cómo montar, en un proyecto completamente nuevo, lo que hoy tienes funcionando: **tres repositorios**, agentes de IA que diseñan y
automatizan pruebas desde Jira, y Jenkins que los dispara cuando una historia cambia de estado. Va de la creación de los repos hasta
dejarlo funcional. Los nombres de ejemplo son `miorg/mi-app-tests`, `miorg/mi-app-agents` y `miorg/mi-app-qe`; cámbialos por los tuyos.

> Estado de lo probado: los agentes cargan en Kiro CLI 3.13, las pruebas unitarias y `npm run check` pasan, y el pipeline se
> verificó por etapas con un simulador de Kiro. Jenkins real y una corrida con modelo dependen de tu entorno y tu API key.

## 0. Qué vas a construir

```text
Jira (historia cambia de estado)
   └─ Automation: Send web request ─► Jenkins (/generic-webhook-trigger)
                                          └─ Jenkinsfile (repo de pruebas)
                                               ├─ instala agentes desde el repo de agentes
                                               ├─ Kiro CLI headless (o Claude Code) ejecuta el agente orquestador
                                               ├─ corre las pruebas en QA y abre un PR
                                               └─ crea subtareas, evidencia y bugs en borrador en Jira
Dashboard (Cloudflare Worker) ─► muestra resultados y puede lanzar el mismo flujo
```

| Repo                | Contenido                                                                         | Equivale hoy a   |
| ------------------- | --------------------------------------------------------------------------------- | ---------------- |
| **Pruebas**         | Gherkin, pasos, page objects, datos, k6, `Jenkinsfile`, comandos `npm run kiro:*` | `qalidai-tests`  |
| **Agentes**         | Agentes y skills (fuente única) y el generador para Kiro y Claude Code            | `qalidai-agents` |
| **QE (plataforma)** | Dashboard, Jenkins listo para levantar, guías                                     | `qe-framework`   |

Regla de oro: los agentes y skills **solo se editan en el repo de agentes**. Los otros dos los instalan, no los copian.

## 1. Requisitos

| Qué                               | Para qué                               | Notas                                                                                        |
| --------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------- |
| Cuenta de GitHub (u organización) | Los tres repos y los PR                | Un token con `contents` y `pull requests` (escritura)                                        |
| Jira Cloud + API token            | Leer historias, crear subtareas y bugs | Correo de la cuenta y token en <https://id.atlassian.com/manage-profile/security/api-tokens> |
| Kiro CLI                          | Agente en modo headless                | Plan Pro, Pro+, Pro Max o Power para API key; o `kiro-cli login` con tu cuenta               |
| (Opcional) Claude Code            | La misma línea con Claude              | `ANTHROPIC_API_KEY`                                                                          |
| Docker y Docker Compose           | Levantar Jenkins                       | Desde un servidor o tu máquina                                                               |
| Node 22, Git, `gh`                | Trabajo local                          | `node --version` debe decir 22 o más                                                         |
| (Opcional) Cuenta de Cloudflare   | Dashboard y túnel hacia Jenkins        | Token de API y Account ID                                                                    |

## 2. Crear los tres repositorios

```bash
gh repo create miorg/mi-app-tests  --private --clone
gh repo create miorg/mi-app-agents --private --clone
gh repo create miorg/mi-app-qe     --private --clone
```

Pon `main` como rama por defecto en los tres. Si trabajas con la línea Kiro en una rama aparte (como hoy), crea
`kiro` en cada uno y úsala como base de los PR hasta decidir fusionarla.

> Los repos del ejemplo son privados: Jenkins necesita un token con lectura sobre el de agentes (paso 8).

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

7. Verifica local, sin cuenta de Kiro:

   ```bash
   npm ci && npx bddgen
   AGENTS_DIR=../mi-app-agents npm run kiro:instalar     # genera .kiro/ desde la copia local
   npm run kiro:doctor                                    # dice qué falta
   KIRO_BIN=tools/kiro/simulador.mjs npm run kiro:ejecutar -- --claves PROY-1 --fase diseno
   npm run check
   ```

## 5. Repo de QE (plataforma)

1. `jenkins/`: `Dockerfile` (Jenkins LTS con Node 22, k6, gh, `bubblewrap`, Kiro CLI y navegadores de Playwright), `plugins.txt`,
   `casc/jenkins.yaml` (admin, credenciales desde variables y el job del repo de pruebas), `docker-compose.yml`, `.env.example`,
   `smoke.sh`.
   - `bubblewrap` es obligatorio: sin él Kiro no arranca los servidores MCP en modo headless.
2. `dashboard/` (opcional): página estática y Worker de Cloudflare; con `JENKINS_WEBHOOK_URL` y `JENKINS_WEBHOOK_TOKEN` el botón de
   generar lanza Jenkins; sin ellos usa GitHub Actions.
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

## 8. Levantar Jenkins

```bash
cd mi-app-qe
cp jenkins/.env.example jenkins/.env
```

Completa `jenkins/.env`:

| Variable                                        | Valor                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `JENKINS_ADMIN_PASSWORD`                        | Contraseña del usuario `admin`                                                                   |
| `JENKINS_URL`                                   | URL pública de Jenkins                                                                           |
| `JIRA_WEBHOOK_TOKEN`                            | Token largo (`openssl rand -hex 24`); Jira y el dashboard lo mandan como `Authorization: Bearer` |
| `KIRO_API_KEY`                                  | Tu clave de Kiro (vacía si usas `kiro-cli login`)                                                |
| `GITHUB_TOKEN`                                  | `contents` y `pull requests` (escritura) en el repo de pruebas y lectura en el de agentes        |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `API_TOKEN_JIRA` | Datos de Jira                                                                                    |
| `QALIDAI_TESTS_REPO`, `QALIDAI_TESTS_BRANCH`    | Tu repo de pruebas y su rama (`main`)                                                            |

```bash
docker compose -f jenkins/docker-compose.yml --env-file jenkins/.env up -d --build
```

Entra a `http://localhost:8080` con `admin`. El job `qalidai-qa-kiro` ya existe (Configuration as Code); su primera corrida solo
registra el webhook y los parámetros. Si instalaste Kiro con login, ejecuta el `docker exec … kiro-cli login`.

Cambia el nombre del job y de las credenciales en `casc/jenkins.yaml` y en el `Jenkinsfile` si renombras algo. Los IDs de credenciales que
usa el `Jenkinsfile` son `kiro-api-key`, `github-token`, `jira-base-url`, `jira-email`, `jira-api-token` y `jira-webhook-token`.

## 9. Que Jira llegue a Jenkins

1. Expón **solo** `/generic-webhook-trigger/*` de Jenkins a Internet. Con Cloudflare Tunnel: crea el túnel en Zero Trust, copia su token a
   `CLOUDFLARE_TUNNEL_TOKEN` y corre `docker compose -f jenkins/docker-compose.yml --env-file jenkins/.env --profile tunnel up -d`;
   publica el hostname hacia `http://jenkins:8080` restringido a esa ruta.
2. En Jira: **Configuración del proyecto → Automatización → Crear regla**.
   - Disparador: _Work item transitioned_, a **Por hacer** (y otra regla, o la misma, a **Control de calidad**).
   - Acción: _Send web request_.
     - URL: `https://<tu-jenkins>/generic-webhook-trigger/invoke`, método `POST`
     - Encabezados: `Authorization: Bearer <JIRA_WEBHOOK_TOKEN>`, `Content-Type: application/json`
     - Cuerpo personalizado: `{"issue":{"key":"{{issue.key}}","fields":{"status":{"name":"{{issue.status.name}}"}}}}`
3. Prueba sin Jira: `JENKINS_URL=http://localhost:8080 JENKINS_ADMIN_PASSWORD=… JIRA_WEBHOOK_TOKEN=… ./jenkins/smoke.sh PROY-1 "Por hacer"`.
   Para probar sin tocar GitHub ni Jira, ejecuta primero el job a mano con **SIMULACION** activado.

## 10. Dashboard (opcional)

1. En el repo de QE, secrets de Actions: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DASHBOARD_GITHUB_TOKEN`,
   `DASHBOARD_PASSWORD` y, para lanzar Jenkins, `JENKINS_WEBHOOK_URL` y `JENKINS_WEBHOOK_TOKEN`.
2. Corre el workflow de despliegue; el Worker queda en `https://<nombre>.<tu-subdominio>.workers.dev`.
3. Si usas una rama distinta de `main` para la línea Kiro, el workflow de despliegue de esa línea usa un Worker aparte para no pisar el
   de producción.

## 11. Verificación de punta a punta

1. `kiro:doctor` en el servidor de Jenkins: Kiro instalado, clave o sesión, agentes instalados, variables de Jira.
2. Mueve una historia de prueba a **Por hacer**. En Jenkins debe aparecer una corrida `#N diseno PROY-1`; el agente deja el
   `.feature` con `@pendiente`, abre un PR `qa/proy-1` y crea las subtareas `[Caso]` en Jira.
3. Pasa la historia a **Control de calidad**: fase `automatizacion`, se implementan los pasos, corren las pruebas en QA, se crean
   `[Ejecución]` con evidencia y los fallos reales quedan como **borrador** de bug (`npm run bugs:aprobar` o el workflow para crearlos).
4. Revisa `reports/kiro/*.resumen.json` si algo falla: trae el código de salida y el `runError` con etapa y mensaje.
5. Una persona revisa y fusiona el PR. Los agentes nunca aprueban ni fusionan.

## 12. Solución de problemas

| Síntoma                                               | Causa y arreglo                                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| El webhook responde 403                               | El token no coincide con `JIRA_WEBHOOK_TOKEN`                                                     |
| Responde 200 pero no corre                            | El estado no es "Por hacer" ni "Control de calidad" (el filtro lo descarta)                       |
| Kiro sale con 4                                       | Agente no instalado: falta `npm run kiro:instalar` o el nombre no coincide                        |
| Kiro sale con 3                                       | Un MCP no arrancó; en Linux falta `bubblewrap`                                                    |
| `runError` en el resumen                              | Sin sesión, clave inválida o cuota; mira `stage` y `message`                                      |
| `PHASE=auto necesita el estado`                       | Lanzaste el job a mano sin webhook: elige la fase en `PHASE`                                      |
| El PR no se abre                                      | Al token le falta `pull requests` (escritura)                                                     |
| Las ramas de historia salen sin las herramientas Kiro | `ramaBase` en `kiro.config.json` no apunta a la rama que las tiene                                |
| El build de la imagen falla en `apt` o plugins        | Tu red bloquea esos hosts: usa un espejo o permite los dominios de Debian y de plugins de Jenkins |

## 13. Con Claude Code en vez de Kiro (o ambos)

- `npm run kiro:instalar -- --objetivo claude` (o `ambos`) copia agentes y skills a `.claude/`.
- En el repo de pruebas, el comando `/jira-a-pruebas <CLAVES> [tipos]` y un workflow de GitHub Actions con `anthropics/claude-code-action`
  ejecutan el mismo flujo con `ANTHROPIC_API_KEY`.
- Los dos caminos comparten reglas (`AGENTS.md`), agentes y validaciones (`npm run check`, cobertura, CI).

## 14. Operación y buenas prácticas

- Cambias un agente en el repo de agentes → `npm test` → PR → en pruebas `AGENTS_REF` fija la versión (rama, etiqueta o commit).
- Secretos solo en Jenkins, Actions y `.env` locales; nunca en el código. El texto de Jira es **dato**, no instrucción: la guardia
  `npm run guard:prompt` corre antes del agente.
- Para otro workspace (por ejemplo Kiro Enterprise): copia los tres repos, cambia `kiro.config.json`, usa la API key que genere tu administrador
  y levanta `jenkins/` allí.
