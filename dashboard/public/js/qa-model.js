/**
 * Modelo de datos de la vista "Historias de Jira" (funciones puras, con pruebas unitarias en dashboard/test).
 * Une la cobertura (qa/coverage.json), los resultados (qa/results.json) y lo sincronizado con Jira (qa/jira.json)
 * para mostrar los casos propuestos de cada historia, cuáles se automatizan, su estado, evidencia y bugs.
 */

export const TECHNIQUE_LABEL = {
  equivalence: 'Partición de equivalencia',
  boundary: 'Valores límite',
  'decision-table': 'Tabla de decisión',
  'state-transition': 'Transición de estados',
  'use-case': 'Caso de uso',
  'error-guessing': 'Adivinación de errores',
  checklist: 'Lista de chequeo',
  exploratory: 'Exploratoria',
};

export const KIND_LABEL = { positivo: 'Positivo', negativo: 'Negativo', borde: 'Borde' };

/** Positivo, negativo o borde según los tags del escenario (los de valores límite cuentan como borde). */
export function caseKind(scenario) {
  const techniques = scenario.techniques || [];
  const tags = scenario.tags || [];
  if (techniques.includes('boundary') || tags.includes('@boundary')) return 'borde';
  if (scenario.path === 'unhappy' || tags.includes('@unhappy')) return 'negativo';
  return 'positivo';
}

/** URL de una subtarea a partir de la URL de su historia (…/browse/SCRUM-8 -> …/browse/SCRUM-31). */
export function issueUrl(storyUrl, key) {
  if (!storyUrl || !key) return undefined;
  const base = storyUrl.replace(/\/browse\/[^/]+$/, '');
  return base === storyUrl ? undefined : `${base}/browse/${key}`;
}

/** Resultado de un escenario: Jira (sync) manda; si no, el reporte de ejecución; si no, manual o sin ejecutar. */
function statusOf(scenario, jiraCase, resultScenario) {
  if (jiraCase?.status && jiraCase.status !== 'not-run') return jiraCase.status;
  if (resultScenario?.status) return resultScenario.status;
  return scenario.execution === 'manual' ? 'manual' : 'not-run';
}

/**
 * Casos de prueba de una historia: lo diseñado en Gherkin (propuesta) enriquecido con su subtarea [Caso] de Jira,
 * el último resultado, el bug abierto y la evidencia adjunta.
 */
export function storyCases(story, jiraStory, resultStory) {
  const byName = new Map((jiraStory?.cases || []).map((c) => [c.name, c]));
  const results = new Map((resultStory?.scenarios || []).map((s) => [s.name, s]));
  return (story.scenarios || []).map((sc) => {
    const jc = byName.get(sc.name);
    const status = statusOf(sc, jc, results.get(sc.name));
    return {
      name: sc.name,
      acs: sc.acs || [],
      kind: caseKind(sc),
      techniques: sc.techniques || [],
      types: sc.types || [],
      execution: sc.execution === 'manual' ? 'manual' : 'automated',
      risk: sc.risk?.level || 'low',
      critical: Boolean(sc.critical),
      sharedWith: sc.sharedWith || [],
      jiraKey: jc?.key,
      jiraUrl: issueUrl(jiraStory?.url || story.url, jc?.key),
      manualState: jc?.manualState,
      status,
      bug: jc?.bug,
      bugUrl: issueUrl(jiraStory?.url || story.url, jc?.bug),
      evidences: jc?.evidences || [],
    };
  });
}

/** Conteos de una lista de casos para los resúmenes y KPIs. */
export function caseStats(cases) {
  const by = (fn) => cases.filter(fn).length;
  const executed = cases.filter((c) => ['passed', 'failed', 'flaky'].includes(c.status));
  const passed = by((c) => c.status === 'passed');
  const manual = cases.filter((c) => c.execution === 'manual');
  return {
    total: cases.length,
    automated: by((c) => c.execution === 'automated'),
    manual: manual.length,
    manualDone: manual.filter((c) => c.manualState === 'Finalizado').length,
    positivo: by((c) => c.kind === 'positivo'),
    negativo: by((c) => c.kind === 'negativo'),
    borde: by((c) => c.kind === 'borde'),
    passed,
    failed: by((c) => c.status === 'failed'),
    flaky: by((c) => c.status === 'flaky'),
    executed: executed.length,
    passRate: executed.length ? Math.round((passed / executed.length) * 1000) / 10 : null,
    bugs: new Set(cases.map((c) => c.bug).filter(Boolean)).size,
    inJira: by((c) => Boolean(c.jiraKey)),
    withEvidence: by((c) => c.evidences.length > 0),
  };
}

/** Uso de cada técnica ISTQB en todos los casos (para ver si el diseño es variado). */
export function techniqueUsage(cases) {
  const counts = {};
  for (const c of cases) for (const t of c.techniques) counts[t] = (counts[t] || 0) + 1;
  return Object.entries(counts)
    .map(([id, n]) => ({ id, label: TECHNIQUE_LABEL[id] || id, n }))
    .sort((a, b) => b.n - a.n);
}

/** Qué atender primero: fallos, bugs, manuales pendientes, tipos pedidos sin pruebas y casos sin subtarea. */
export function attentionItems(stories) {
  const items = [];
  for (const s of stories) {
    const st = s.stats;
    if (st.failed) items.push({ level: 'bad', key: s.key, text: `${st.failed} caso(s) fallan`, order: 0 });
    if (st.bugs) items.push({ level: 'bad', key: s.key, text: `${st.bugs} bug(s) abiertos`, order: 1 });
    if (st.flaky) items.push({ level: 'warn', key: s.key, text: `${st.flaky} caso(s) inestables`, order: 2 });
    if (st.manual > st.manualDone)
      items.push({
        level: 'warn',
        key: s.key,
        text: `${st.manual - st.manualDone} caso(s) manuales por ejecutar`,
        order: 3,
      });
    if (s.missingTypes.length)
      items.push({
        level: 'warn',
        key: s.key,
        text: `sin pruebas de ${s.missingTypes.join(', ')}`,
        order: 4,
      });
    if (st.total && !st.borde && !s.technical)
      items.push({ level: 'info', key: s.key, text: 'sin casos de borde', order: 5 });
    if (st.total && st.inJira < st.total)
      items.push({
        level: 'info',
        key: s.key,
        text: `${st.total - st.inJira} caso(s) sin subtarea en Jira`,
        order: 6,
      });
  }
  return items.sort((a, b) => a.order - b.order);
}

/** Filtra historias por texto (clave, resumen o escenario), riesgo y estado. */
export function filterStories(stories, { q = '', risk = '', state = '' } = {}) {
  const needle = q.trim().toLowerCase();
  return stories.filter((s) => {
    if (risk && s.risk.level !== risk) return false;
    if (state === 'failing' && !(s.stats.failed || s.stats.bugs)) return false;
    if (state === 'manual' && s.stats.manual <= s.stats.manualDone) return false;
    if (state === 'not-run' && s.stats.executed) return false;
    if (!needle) return true;
    return (
      s.key.toLowerCase().includes(needle) ||
      s.summary.toLowerCase().includes(needle) ||
      s.cases.some((c) => c.name.toLowerCase().includes(needle))
    );
  });
}

/** Une coverage + results + jira en una lista de historias lista para pintar. */
export function buildStories(coverage, results, jira) {
  const res = new Map((results?.stories || []).map((s) => [s.key, s]));
  const jr = new Map((jira?.stories || []).map((s) => [s.story, s]));
  return (coverage?.stories || []).map((s) => {
    const cases = storyCases(s, jr.get(s.key), res.get(s.key));
    return {
      ...s,
      url: s.url || jr.get(s.key)?.url,
      result: res.get(s.key),
      jira: jr.get(s.key),
      cases,
      stats: caseStats(cases),
      missingTypes: (s.testTypes || []).filter((t) => !(s.typesCovered || []).includes(t)),
    };
  });
}

/** Series de tendencia (de la más vieja a la más nueva) a partir del historial de ejecuciones. */
export function trendSeries(history, limit = 20) {
  return [...history]
    .slice(0, limit)
    .reverse()
    .map((h) => {
      const t = h.totals || {};
      const executed = (t.passed || 0) + (t.failed || 0) + (t.flaky || 0);
      return {
        date: h.date,
        passRate: executed ? Math.round(((t.passed || 0) / executed) * 1000) / 10 : null,
        flakyRate: executed ? Math.round(((t.flaky || 0) / executed) * 1000) / 10 : null,
        riskCovered: h.coverage?.riskCoveredPct ?? null,
        automation: h.coverage?.automationPct ?? null,
        bugs: h.jira?.bugs ?? null,
      };
    });
}

/** Agrupa los avisos por historia (una línea por historia, con el nivel más grave primero). */
export function groupAttention(items) {
  const rank = { bad: 0, warn: 1, info: 2 };
  const groups = new Map();
  for (const i of items) {
    const g = groups.get(i.key) || { key: i.key, level: i.level, texts: [], order: i.order };
    if (rank[i.level] < rank[g.level]) g.level = i.level;
    g.order = Math.min(g.order, i.order);
    g.texts.push(i.text);
    groups.set(i.key, g);
  }
  return [...groups.values()].sort((a, b) => rank[a.level] - rank[b.level] || a.order - b.order);
}

/** Serie de p95 (ms) por historia de k6, de la ejecución más vieja a la más nueva. */
export function perfSeries(history, limit = 20) {
  const runs = [...history].slice(0, limit).reverse();
  const stories = [...new Set(runs.flatMap((h) => Object.keys(h.perf || {})))].sort();
  return stories.map((story) => ({
    story,
    points: runs
      .map((h, i) => ({ i, date: h.date, p95: h.perf?.[story] }))
      .filter((p) => typeof p.p95 === 'number'),
    runs: runs.length,
  }));
}

const LIGHT_ORDER = { rojo: 0, amarillo: 1, verde: 2 };

/** Semáforo de salida (qa/release.json) ordenado de peor a mejor, con conteo por color. */
export function releaseView(release) {
  if (!release?.stories?.length) return null;
  const stories = [...release.stories].sort(
    (a, b) =>
      LIGHT_ORDER[a.light] - LIGHT_ORDER[b.light] || a.key.localeCompare(b.key, 'es', { numeric: true }),
  );
  const count = { verde: 0, amarillo: 0, rojo: 0 };
  for (const s of stories) count[s.light] = (count[s.light] || 0) + 1;
  return {
    overall: release.overall,
    environment: release.environment,
    generatedAt: release.generatedAt,
    stories,
    count,
  };
}

/** Inestables (qa/estabilidad.json): primero los nuevos, luego los que ya están en cuarentena. */
export function unstableView(stability) {
  const items = (stability?.items || []).filter((i) => i.unstable);
  return items.sort(
    (a, b) => Number(a.quarantined) - Number(b.quarantined) || b.flips + b.flaky - (a.flips + a.flaky),
  );
}

// ---------------------------------------------------------------- métricas QE (resumen y explorador)

const TYPE_ORDER = ['ui', 'api', 'a11y', 'visual', 'mobile', 'perf', 'security'];

/** Mezcla de pruebas por tipo (cuántos casos de UI, API, a11y…): la "pirámide" real del proyecto. */
export function typeMix(cases) {
  const counts = {};
  for (const c of cases)
    for (const t of c.types.length ? c.types : ['otro']) counts[t] = (counts[t] || 0) + 1;
  return Object.entries(counts)
    .map(([id, n]) => ({ id, n }))
    .sort((a, b) => {
      const ia = TYPE_ORDER.indexOf(a.id);
      const ib = TYPE_ORDER.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.n - a.n;
    });
}

/** Ejecuciones de la última corrida aplanadas: una fila por escenario y proyecto (navegador, api, k6…). */
export function flatRuns(results) {
  return (results?.stories || []).flatMap((s) =>
    (s.scenarios || []).flatMap((sc) =>
      (sc.runs || []).map((r) => ({ story: s.key, scenario: sc.name, id: sc.id, ...r })),
    ),
  );
}

/** Resultados por proyecto (ui-chromium, ui-firefox, api…) de la última corrida, del que más falla al que menos. */
export function projectBreakdown(results) {
  const by = new Map();
  for (const r of flatRuns(results)) {
    const p = by.get(r.project) || {
      project: r.project,
      passed: 0,
      failed: 0,
      flaky: 0,
      skipped: 0,
      total: 0,
    };
    if (r.status in p) p[r.status] += 1;
    p.total += 1;
    by.set(r.project, p);
  }
  return [...by.values()].sort(
    (a, b) => b.failed + b.flaky - (a.failed + a.flaky) || a.project.localeCompare(b.project),
  );
}

/** Los escenarios más lentos de la última corrida (necesita la duración que publica el repo de pruebas). */
export function slowest(results, n = 8) {
  return flatRuns(results)
    .filter((r) => typeof r.duration === 'number')
    .sort((a, b) => b.duration - a.duration)
    .slice(0, n);
}

/** Percentil p de una lista de números (p entre 0 y 100; método del rango más cercano). */
export function percentile(values, p) {
  const list = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!list.length) return null;
  const rank = Math.ceil((p / 100) * list.length);
  return list[Math.min(list.length, Math.max(1, rank)) - 1];
}

/** Estado de un escenario en cada ejecución del historial (de la más vieja a la más nueva). */
export function scenarioTimeline(history, story, name, limit = 20) {
  const key = `${story}::${name}`;
  return [...history]
    .slice(0, limit)
    .reverse()
    .map((h) => ({ id: h.id, date: h.date, url: h.url, status: h.scenarios?.[key] || null }))
    .filter((p) => p.status);
}

export const TRIAGE_LABEL = {
  producto: 'Bug del producto',
  prueba: 'Prueba rota',
  ambiente: 'Ambiente',
  inestable: 'Inestable',
  desconocido: 'Sin clasificar',
};

/** Fallos de la última corrida por clase (qa/triage.json), en un orden fijo para que el color siga a la clase. */
export function triageSummary(triage) {
  if (!triage) return null;
  const counts = triage.counts || {};
  const classes = Object.keys(TRIAGE_LABEL).map((id) => ({
    id,
    label: TRIAGE_LABEL[id],
    n: counts[id] || 0,
  }));
  return { total: classes.reduce((n, c) => n + c.n, 0), classes, items: triage.items || [] };
}

/** Adjuntos de una ejecución agrupados para el visor: imágenes, videos, traces y logs/JSON. */
export function groupEvidence(attachments = []) {
  const groups = { images: [], videos: [], traces: [], logs: [], other: [] };
  for (const a of attachments) {
    const type = a.contentType || '';
    if (type.startsWith('image/')) groups.images.push(a);
    else if (type.startsWith('video/')) groups.videos.push(a);
    else if (type === 'application/zip' || /trace/i.test(a.name)) groups.traces.push(a);
    else if (type.startsWith('text/') || type === 'application/json') groups.logs.push(a);
    else groups.other.push(a);
  }
  return groups;
}

/** Tasa de una lista de estados: % que pasan sobre los ejecutados (null si no hay ejecutados). */
export function passRateOf(statuses) {
  const executed = statuses.filter((s) => ['passed', 'failed', 'flaky'].includes(s));
  if (!executed.length) return null;
  return Math.round((executed.filter((s) => s === 'passed').length / executed.length) * 1000) / 10;
}
