# Jenkins para el agente de QA con Kiro CLI: Node 22, k6, gh, Kiro CLI y los navegadores de Playwright en la imagen.
# Construir:  docker compose -f jenkins/docker-compose.yml build
FROM jenkins/jenkins:lts-jdk21

ARG NODE_VERSION=22.12.0
ARG K6_VERSION=2.4.0
ARG GH_VERSION=2.65.0
# Kiro CLI se instala con su script oficial; fija una versión con KIRO_VERSION si tu organización lo exige.
ARG KIRO_INSTALL_URL=https://cli.kiro.dev/install

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates xz-utils git unzip jq bubblewrap \
 && rm -rf /var/lib/apt/lists/*

RUN set -eux; arch="$(dpkg --print-architecture)"; \
    case "$arch" in amd64) n=x64; k=amd64;; arm64) n=arm64; k=arm64;; *) echo "arquitectura no soportada: $arch"; exit 1;; esac; \
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-${n}.tar.xz" | tar -xJ -C /usr/local --strip-components=1; \
    curl -fsSL "https://github.com/grafana/k6/releases/download/v${K6_VERSION}/k6-v${K6_VERSION}-linux-${k}.tar.gz" | tar -xz -C /usr/local/bin --strip-components=1 "k6-v${K6_VERSION}-linux-${k}/k6"; \
    curl -fsSL "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_${k}.tar.gz" | tar -xz -C /usr/local --strip-components=1 "gh_${GH_VERSION}_linux_${k}/bin/gh"; \
    node --version; k6 version; gh --version

# bubblewrap: Kiro CLI exige el sandbox para arrancar los servidores MCP (Playwright y k6) en modo headless.
# Navegadores de Playwright compartidos (los pasos "npx playwright install" del Jenkinsfile reutilizan esta carpeta)
ARG INSTALL_BROWSERS=true
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers
RUN mkdir -p /opt/pw-browsers && if [ "$INSTALL_BROWSERS" = true ]; then npx --yes playwright@1.66 install --with-deps chromium; fi && chown -R jenkins:jenkins /opt/pw-browsers

USER jenkins
# Kiro CLI vive en el home del usuario jenkins (~/.local/bin); el volumen jenkins_home lo conserva entre reinicios.
RUN curl -fsSL "${KIRO_INSTALL_URL}" | bash && ls -l "$HOME/.local/bin" || echo "Aviso: no se pudo instalar Kiro CLI al construir; instálalo con el script oficial dentro del contenedor."
ENV PATH="/var/jenkins_home/.local/bin:${PATH}"

COPY --chown=jenkins:jenkins plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt
COPY --chown=jenkins:jenkins casc/jenkins.yaml /usr/share/jenkins/ref/casc/jenkins.yaml
ENV CASC_JENKINS_CONFIG=/usr/share/jenkins/ref/casc/jenkins.yaml \
    JAVA_OPTS="-Djenkins.install.runSetupWizard=false -Dhudson.model.ParametersAction.keepUndefinedParameters=true"
