# Jenkins del agente de QA (Kiro CLI)

Jenkins listo para correr el agente de QA con **Kiro CLI en modo headless** cada vez que una historia de Jira cambia de estado.
La guía completa (flujo, Jira Automation, credenciales, solución de problemas) está en
[docs/JENKINS-KIRO.md](../docs/JENKINS-KIRO.md).

| Archivo              | Qué hace                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `Dockerfile`         | Jenkins LTS + Node 22, k6, gh, bubblewrap, Kiro CLI y navegadores de Playwright                         |
| `plugins.txt`        | Plugins (Configuration as Code, Job DSL, Generic Webhook Trigger, Pipeline…)                            |
| `casc/jenkins.yaml`  | Usuario admin, credenciales (desde variables de entorno) y el job `qalidai-qa-kiro` del repo de pruebas |
| `docker-compose.yml` | Jenkins + volumen; perfil opcional `tunnel` con Cloudflare Tunnel                                       |
| `.env.example`       | Variables que hay que completar (token del webhook, Kiro, GitHub, Jira)                                 |
| `smoke.sh`           | Manda el mismo evento que Jira y espera el resultado                                                    |

```bash
cp jenkins/.env.example jenkins/.env      # completa los valores
docker compose -f jenkins/docker-compose.yml --env-file jenkins/.env up -d --build
# Kiro sin API key: docker exec -it jenkins-qa-kiro kiro-cli login
./jenkins/smoke.sh SCRUM-11 "Por hacer"   # con el parámetro SIMULACION activado en el job la primera vez
```
