/**
 * Vista "Flujo QA": el flujo del agente de QA (17 pasos, agentes, skills, scripts y reglas) que el CI del repo de
 * pruebas genera desde config/flujo-qa.json, .claude/agents, .claude/skills y package.json y publica en
 * qa/flujo.html (rama dashboard-data). Se incrusta tal cual: una sola vista, la misma que se abre aparte.
 */
const FLOW_URL = 'qa/flujo.html';

function themeParam() {
  return document.documentElement.dataset.theme === 'dark' ? 'oscuro' : 'claro';
}

/** Comprueba que el CI ya publicó el flujo (GET: el servidor local no acepta HEAD) y lo carga en el iframe con el tema del dashboard. */
export async function showFlow({ frame, empty, open }) {
  const ok = await fetch(FLOW_URL, { cache: 'no-store' })
    .then((res) => res.ok)
    .catch(() => false);
  frame.classList.toggle('hidden', !ok);
  empty.classList.toggle('hidden', ok);
  open.classList.toggle('hidden', !ok);
  if (!ok) {
    empty.textContent =
      'El flujo aparece cuando el CI del repo de pruebas publica qa/flujo.html (workflow "Flujo del agente de QA" o ' +
      'npm run flujo:generar en local).';
    return;
  }
  const src = `${FLOW_URL}?tema=${themeParam()}`;
  open.href = src;
  if (frame.getAttribute('src') !== src) frame.setAttribute('src', src);
}
