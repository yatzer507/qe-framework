/**
 * Opciones y validación de la vista "Historias de Jira" (repo de pruebas qalidai-tests).
 * Lo comparten la página y el Worker, así las mismas reglas protegen ambos lados.
 */

export const QA_ENVIRONMENTS = ['qa', 'dev', 'staging'];

export const QA_PROJECTS = [
  { id: 'all', label: 'Todo (UI, mobile, a11y, visual, API y k6)' },
  { id: 'ui-chromium', label: 'UI · Chromium' },
  { id: 'ui-chromium,ui-firefox,ui-webkit', label: 'UI · los tres navegadores' },
  { id: 'api', label: 'API' },
  { id: 'a11y', label: 'Accesibilidad' },
  { id: 'visual', label: 'Visual' },
  { id: 'mobile', label: 'Mobile' },
  { id: 'perf', label: 'Rendimiento (k6)' },
];

export const QA_QUICK_FILTERS = [
  { grep: '@smoke', label: 'Smoke' },
  { grep: '@critical-path', label: 'Camino crítico' },
  { grep: '@risk-high', label: 'Riesgo alto' },
  { grep: '@unhappy', label: 'Unhappy paths' },
  { grep: '@regression', label: 'Regresión completa' },
];

const TEST_TYPES = ['ui', 'api', 'a11y', 'visual', 'perf', 'mobile'];

/** Fases del agente QA (las mismas que disparan las reglas de Jira Automation por estado de la historia). */
export const QA_PHASES = [
  { id: 'diseno', label: 'Diseño: casos y subtareas [Caso] (HU en Por hacer)' },
  {
    id: 'automatizacion',
    label: 'Automatización: implementar, ejecutar y evidencia (HU en Control de calidad)',
  },
];

function cleanUrl(value, label) {
  const v = String(value || '').trim();
  if (!v) return '';
  let url;
  try {
    url = new URL(v);
  } catch {
    throw new Error(`${label} no es una URL válida`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`${label} debe ser http(s)`);
  return url.toString().replace(/\/$/, '');
}

/** Valida la petición de ejecución. Lanza Error con un mensaje para la persona si algo no cuadra. */
export function normalizeQaRun(input = {}) {
  const env = QA_ENVIRONMENTS.includes(input.env) ? input.env : 'qa';
  const projects = QA_PROJECTS.some((p) => p.id === input.projects) ? input.projects : 'all';
  const grep = String(input.grep || '').trim();
  if (grep.length > 200) throw new Error('El filtro es demasiado largo');
  if (/[`$\\|;&<>]/.test(grep)) throw new Error('El filtro tiene caracteres no permitidos');
  return { env, projects, grep, baseUrl: cleanUrl(input.baseUrl, 'La URL de la app') };
}

export function normalizeGenerate(input = {}) {
  const keys = String(input.keys || '')
    .toUpperCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!keys.length) throw new Error('Escribe al menos una clave de Jira (ej. SCRUM-11)');
  if (keys.length > 10) throw new Error('Máximo 10 historias por generación');
  const bad = keys.filter((k) => !/^[A-Z][A-Z0-9]+-\d+$/.test(k));
  if (bad.length) throw new Error(`Claves no válidas: ${bad.join(', ')}`);
  const types = String(input.types || '')
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  const badTypes = types.filter((t) => !TEST_TYPES.includes(t));
  if (badTypes.length)
    throw new Error(`Tipos no válidos: ${badTypes.join(', ')}. Usa: ${TEST_TYPES.join(', ')}`);
  const phase = QA_PHASES.some((p) => p.id === input.phase) ? input.phase : 'diseno';
  const env = QA_ENVIRONMENTS.includes(input.env) ? input.env : 'qa';
  return { keys: [...new Set(keys)].join(' '), types: [...new Set(types)].join(','), phase, env };
}
