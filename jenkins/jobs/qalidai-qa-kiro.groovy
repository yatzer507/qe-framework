// Job DSL para un Jenkins que YA existe: ponlo en tu repositorio de configuración (el que lee tu seed job) y Jenkins crea el job.
// Antes de usarlo, cambia las tres constantes. Las credenciales (IDs) se crean en Jenkins; ver docs/DESDE-CERO.md, sección 8.
// El Jenkinsfile vive en el repo de pruebas y trae los parámetros, el trigger del webhook y las etapas.

final String REPO_URL      = 'https://bitbucket.org/miorg/mi-app-tests.git'   // repo de pruebas
final String REPO_BRANCH   = 'main'                                           // rama que tiene el Jenkinsfile (la rama Kiro, si aún no se fusiona)
final String GIT_CRED_ID   = 'bitbucket-git'                                  // Username with password: x-token-auth + token del repo
final String AGENT_LABEL   = 'qa-kiro'                                        // etiqueta del agente con Node 22, k6, Kiro CLI, jq y bubblewrap

pipelineJob('qalidai-qa-kiro') {
  description("Agente de QA (Kiro CLI) por historia de Jira. Lo dispara el webhook de Jira Automation o el dashboard. Agente: ${AGENT_LABEL}")
  logRotator { numToKeep(30); artifactNumToKeep(10) }
  definition {
    cpsScm {
      scm {
        git {
          remote {
            url(REPO_URL)
            credentials(GIT_CRED_ID)
          }
          branches("*/${REPO_BRANCH}")
        }
      }
      scriptPath('Jenkinsfile')
      lightweight(true)
    }
  }
  // Primera corrida sin historia: solo registra el webhook y los parámetros del Jenkinsfile
  queue('qalidai-qa-kiro')
}
