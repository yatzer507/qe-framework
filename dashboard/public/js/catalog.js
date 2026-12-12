/**
 * Catálogo de lo que se puede ejecutar desde el dashboard.
 * Lo comparten el navegador (formulario), el servidor local y el workflow de GitHub Actions,
 * así que agregar una suite aquí la habilita en los tres sitios.
 */

export const SUITES = [
  { id: 'e2e', label: 'E2E (UI)', type: 'playwright', usesBrowser: true },
  { id: 'api', label: 'API', type: 'playwright', projects: ['api'] },
  {
    id: 'mobile',
    label: 'Mobile (emulación)',
    type: 'playwright',
    projects: ['mobile-chrome', 'mobile-safari'],
  },
  { id: 'visual', label: 'Regresión visual', type: 'playwright', projects: ['visual'] },
  { id: 'a11y', label: 'Accesibilidad', type: 'playwright', projects: ['a11y'] },
  { id: 'smoke', label: 'Smoke (@smoke)', type: 'playwright', grep: '@smoke' },
  { id: 'regression', label: 'Regresión (@regression)', type: 'playwright', grep: '@regression' },
  { id: 'all', label: 'Todo Playwright', type: 'playwright' },
  { id: 'k6', label: 'Rendimiento (k6)', type: 'k6' },
];

export const BROWSERS = [
  { id: 'all', label: 'Los tres' },
  { id: 'chromium', label: 'Chromium' },
  { id: 'firefox', label: 'Firefox' },
  { id: 'webkit', label: 'WebKit' },
];

export const ENVIRONMENTS = ['qa', 'dev', 'staging'];

export const K6_SCENARIOS = [
  { id: 'smoke', label: 'Smoke', heavy: false },
  { id: 'load', label: 'Carga', heavy: true },
  { id: 'stress', label: 'Estrés', heavy: true },
  { id: 'spike', label: 'Picos', heavy: true },
  { id: 'soak', label: 'Resistencia', heavy: true },
  { id: 'breakpoint', label: 'Punto de quiebre', heavy: true },
];

const DESKTOP = ['chromium', 'firefox', 'webkit'];

/** Proyecto de Playwright -> navegador que necesita instalado. */
const PROJECT_ENGINE = {
  chromium: 'chromium',
  firefox: 'firefox',
  webkit: 'webkit',
  'mobile-chrome': 'chromium',
  'mobile-safari': 'webkit',
  visual: 'chromium',
  a11y: 'chromium',
  api: null,
};

export function findSuite(id) {
  return SUITES.find((s) => s.id === id);
}

/**
 * Valida y normaliza una petición de ejecución. Lanza Error con un mensaje en español si algo no es válido.
 * Todo lo que llega del formulario pasa por aquí antes de convertirse en argumentos de un proceso.
 */
export function normalizeRequest(input = {}) {
  const suite = findSuite(String(input.suite || ''));
  if (!suite) throw new Error(`Suite no válida: "${input.suite}"`);

  const env = String(input.env || 'qa');
  if (!ENVIRONMENTS.includes(env)) throw new Error(`Entorno no válido: "${env}"`);

  const browser = suite.usesBrowser ? String(input.browser || 'all') : 'all';
  if (!BROWSERS.some((b) => b.id === browser)) throw new Error(`Navegador no válido: "${browser}"`);

  const grep = String(input.grep || '').trim();
  if (grep.length > 200) throw new Error('El filtro es demasiado largo (máximo 200 caracteres)');

  let k6Scenario = '';
  let apiBaseUrl = '';
  if (suite.type === 'k6') {
    k6Scenario = String(input.k6Scenario || 'smoke');
    if (!K6_SCENARIOS.some((s) => s.id === k6Scenario))
      throw new Error(`Escenario k6 no válido: "${k6Scenario}"`);
    apiBaseUrl = String(input.apiBaseUrl || '').trim();
    if (apiBaseUrl && !/^https?:\/\/[^\s"'`]+$/.test(apiBaseUrl))
      throw new Error('La URL de la API no es válida');
  }

  return { suite: suite.id, env, browser, grep: suite.type === 'k6' ? '' : grep, k6Scenario, apiBaseUrl };
}

/** Proyectos de Playwright que corre una petición ya normalizada (vacío = todos). */
export function projectsFor(req) {
  const suite = findSuite(req.suite);
  if (suite.usesBrowser) return req.browser === 'all' ? DESKTOP : [req.browser];
  return suite.projects || [];
}

/** Argumentos para `playwright test`. */
export function playwrightArgs(req) {
  const suite = findSuite(req.suite);
  const args = ['test'];
  for (const p of projectsFor(req)) args.push(`--project=${p}`);
  const greps = [suite.grep, req.grep].filter(Boolean);
  // El filtro es una expresión regular (como --grep). Con la etiqueta de la suite se combinan con AND.
  if (greps.length === 1) args.push('--grep', greps[0]);
  if (greps.length === 2) args.push('--grep', greps.map((g) => `(?=.*(?:${g}))`).join(''));
  return args;
}

/** Argumentos para `k6 run`. */
export function k6Args(req, resultsDir) {
  const args = ['run', '--no-color', '-e', `TEST_ENV=${req.env}`, '-e', `RESULTS_DIR=${resultsDir}`];
  if (req.apiBaseUrl) args.push('-e', `API_BASE_URL=${req.apiBaseUrl}`);
  args.push(`k6/scenarios/${req.k6Scenario}.js`);
  return args;
}

/** Navegadores que hay que instalar para la petición (para `playwright install`). */
export function enginesFor(req) {
  const suite = findSuite(req.suite);
  if (suite.type !== 'playwright') return [];
  const projects = projectsFor(req);
  const list = projects.length ? projects : Object.keys(PROJECT_ENGINE);
  return [...new Set(list.map((p) => PROJECT_ENGINE[p]).filter(Boolean))];
}

/** Texto corto para mostrar una ejecución: "E2E (UI) · chromium · qa". */
export function describeRun(run) {
  const suite = findSuite(run.suite);
  const parts = [suite ? suite.label : run.suite];
  if (suite && suite.usesBrowser && run.browser && run.browser !== 'all') parts.push(run.browser);
  if (run.k6Scenario) parts.push(run.k6Scenario);
  if (run.grep) parts.push(`"${run.grep}"`);
  parts.push(run.env);
  return parts.join(' · ');
}
