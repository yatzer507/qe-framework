// Disparo del agente de QA desde el dashboard cuando el motor es Kiro + Jenkins (rama Kiro). Sin dependencias: lo usan el
// Worker y las pruebas. El cuerpo imita el evento de Jira Automation que espera el Jenkinsfile de qalidai-tests
// ($.issue.key y $.issue.fields.status.name) y añade keys, types y env para varias historias a la vez.
export const PHASE_STATUS = { diseno: 'Por hacer', automatizacion: 'Control de calidad' };

export function jenkinsPayload(req) {
  const status = PHASE_STATUS[req.phase];
  if (!status) throw new Error(`Fase no válida: ${req.phase}`);
  const first = String(req.keys).split(' ')[0];
  return {
    issue: { key: first, fields: { status: { name: status } } },
    keys: req.keys,
    types: req.types || '',
    env: req.env,
    source: 'dashboard',
  };
}

/** Motor activo según los secrets del Worker: Jenkins si hay URL del webhook, si no GitHub Actions. */
export function engineInfo(env) {
  const jenkins = !!env.JENKINS_WEBHOOK_URL;
  return {
    engine: jenkins ? 'jenkins' : 'github',
    agent: jenkins ? 'Kiro CLI + Jenkins' : 'Claude Code + GitHub Actions',
  };
}
