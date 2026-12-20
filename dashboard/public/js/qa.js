/**
 * Vista "Historias de Jira": calidad por historia del repo de pruebas generado desde Jira (qalidai-tests).
 * Lee qa/coverage.json, qa/results.json, qa/jira.json y qa/history.json (rama dashboard-data de ese repo):
 * casos propuestos (positivos, negativos y de borde con su técnica ISTQB), cuáles se automatizan, su subtarea [Caso]
 * en Jira, el último resultado, la evidencia y los bugs. Lanza ejecuciones y el agente QA a través del backend.
 */
import { escapeHtml, renderChart, renderLegend } from './chart.js';
import { lineChart, rankBars, segmentedBar, sparkline, stackedRows } from './viz.js';
import { onThemeChange } from './theme.js';
import {
  QA_ENVIRONMENTS,
  QA_PHASES,
  QA_PROJECTS,
  QA_QUICK_FILTERS,
  normalizeGenerate,
  normalizeQaRun,
} from './qa-catalog.js';
import {
  KIND_LABEL,
  TECHNIQUE_LABEL,
  attentionItems,
  groupAttention,
  buildStories,
  caseStats,
  filterStories,
  perfSeries,
  releaseView,
  techniqueUsage,
  trendSeries,
  unstableView,
  typeMix,
  projectBreakdown,
  slowest,
  triageSummary,
} from './qa-model.js';

const $ = (id) => document.getElementById(id);
const RISK_LABEL = { high: 'Alto', medium: 'Medio', low: 'Bajo' };
const RESULT = {
  passed: { label: 'Pasa', cls: 'passed', icon: '✓' },
  failed: { label: 'Falla', cls: 'failed', icon: '✕' },
  flaky: { label: 'Inestable', cls: 'flaky', icon: '!' },
  skipped: { label: 'Omitida', cls: 'empty', icon: '–' },
  'not-run': { label: 'Sin ejecutar', cls: 'empty', icon: '–' },
  manual: { label: 'Manual', cls: 'cancelled', icon: '✎' },
};

let ctx;
let state = { coverage: null, results: null, jira: null, history: [], config: null, stories: [] };
const open = new Set();

/** Estado actual (lo lee el explorador de casos). */
export function qaState() {
  return state;
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return null;
  return res.json().catch(() => null);
}

async function post(url, body) {
  const key = ctx.getKey();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Dashboard-Key': key } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

const opt = (v, l) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`;

export async function initQa(context) {
  ctx = context;
  $('qa-env').innerHTML = QA_ENVIRONMENTS.map((e) => opt(e, e)).join('');
  $('qa-gen-env').innerHTML = QA_ENVIRONMENTS.map((e) => opt(e, e)).join('');
  $('qa-gen-phase').innerHTML = QA_PHASES.map((p) => opt(p.id, p.label)).join('');
  $('qa-projects').innerHTML = QA_PROJECTS.map((p) => opt(p.id, p.label)).join('');
  $('qa-chips').innerHTML = QA_QUICK_FILTERS.map(
    (f) =>
      `<button type="button" class="chip" data-grep="${escapeHtml(f.grep)}">${escapeHtml(f.label)}</button>`,
  ).join('');
  $('qa-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-grep]');
    if (chip) $('qa-grep').value = chip.dataset.grep;
  });
  $('qa-run-form').addEventListener('submit', (e) => {
    e.preventDefault();
    run(Object.fromEntries(new FormData($('qa-run-form'))));
  });
  $('qa-gen-form').addEventListener('submit', onGenerate);
  $('qa-stories').addEventListener('click', onStoryClick);
  $('qa-attention').addEventListener('click', onStoryClick);
  $('qa-release').addEventListener('click', onStoryClick);
  $('qa-filters').addEventListener('input', renderStories);
  $('qa-filters').addEventListener('submit', (e) => e.preventDefault());
  for (const id of ['qa-unstable', 'qa-slow', 'qa-triage']) $(id).addEventListener('click', onStoryClick);
  renderLegend($('qa-runs-legend'));
  onThemeChange(() => state.coverage && renderCharts());
  window.addEventListener(
    'resize',
    debounce(() => state.coverage && renderCharts(), 200),
  );
  await refreshQa();
}

export async function refreshQa() {
  const [config, coverage, results, jira, history, release, stability, triage] = await Promise.all([
    getJson('api/qa/config'),
    getJson('qa/coverage.json'),
    getJson('qa/results.json'),
    getJson('qa/jira.json'),
    getJson('qa/history.json'),
    getJson('qa/release.json'),
    getJson('qa/estabilidad.json'),
    getJson('qa/triage.json'),
  ]);
  state = {
    config,
    coverage,
    results,
    jira,
    release,
    stability,
    triage,
    history: history || [],
    stories: buildStories(coverage, results, jira),
  };
  const repo = config?.repo
    ? `Repo de pruebas: <a href="https://github.com/${escapeHtml(config.repo)}" target="_blank" rel="noopener">${escapeHtml(config.repo)}</a>`
    : '';
  const synced = jira?.generatedAt
    ? `Jira sincronizado ${escapeHtml(new Date(jira.generatedAt).toLocaleString('es'))}`
    : '';
  const motor = config?.agent ? `Agente: ${escapeHtml(config.agent)}` : '';
  $('qa-repo').innerHTML = [repo, motor, synced].filter(Boolean).join(' · ');
  render();
}

function message(id, text, isError = false, html = false) {
  const el = $(id);
  el.classList.toggle('hidden', !text);
  el.classList.toggle('error', isError);
  if (html) el.innerHTML = text;
  else el.textContent = text;
}

function canLaunch(msgId, what) {
  if (!state.config?.canRun) {
    message(
      msgId,
      state.config?.reason || 'Este backend no puede lanzar acciones del repo de pruebas.',
      true,
    );
    return false;
  }
  if (ctx.needsKey() && !ctx.getKey()) {
    ctx.openKeyDialog();
    message(msgId, `Escribe la clave del dashboard para ${what}.`, true);
    return false;
  }
  return true;
}

async function run(form) {
  let req;
  try {
    req = normalizeQaRun(form);
  } catch (err) {
    return message('qa-msg', err.message, true);
  }
  if (!canLaunch('qa-msg', 'lanzar ejecuciones')) return;
  $('qa-run-btn').disabled = true;
  try {
    const out = await post('api/qa/runs', req);
    message(
      'qa-msg',
      `Ejecución enviada (${escapeHtml(req.env)}${req.grep ? ` · ${escapeHtml(req.grep)}` : ''}). <a href="${escapeHtml(out.url)}" target="_blank" rel="noopener">Ver en GitHub Actions</a>. Las subtareas, la evidencia y este tablero se actualizan al terminar.`,
      false,
      true,
    );
  } catch (err) {
    message('qa-msg', err.message, true);
  } finally {
    $('qa-run-btn').disabled = false;
  }
}

async function onGenerate(e) {
  e.preventDefault();
  let req;
  try {
    req = normalizeGenerate(Object.fromEntries(new FormData($('qa-gen-form'))));
  } catch (err) {
    return message('qa-gen-msg', err.message, true);
  }
  if (!canLaunch('qa-gen-msg', 'lanzar el agente')) return;
  $('qa-gen-btn').disabled = true;
  try {
    const out = await post('api/qa/generate', req);
    const what =
      req.phase === 'automatizacion'
        ? 'implementa, ejecuta en ' + escapeHtml(req.env) + ', sube evidencia y abre bugs'
        : 'diseña los casos y crea las subtareas [Caso]';
    message(
      'qa-gen-msg',
      `Agente en marcha para ${escapeHtml(req.keys)}: ${what}. <a href="${escapeHtml(out.url)}" target="_blank" rel="noopener">Seguir en GitHub Actions</a>.`,
      false,
      true,
    );
  } catch (err) {
    message('qa-gen-msg', err.message, true);
  } finally {
    $('qa-gen-btn').disabled = false;
  }
}

function onStoryClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const key = btn.dataset.key;
  const action = btn.dataset.action;
  if (action === 'explore') {
    ctx.openScenario?.(key, btn.dataset.name, btn.dataset.tab);
    return;
  }
  if (action === 'toggle' || action === 'focus') {
    if (action === 'focus') {
      open.add(key);
      $('qa-q').value = key;
    } else if (open.has(key)) open.delete(key);
    else open.add(key);
    renderStories();
    if (action === 'focus') $('qa-stories-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const grep = action === 'smoke' ? `(?=.*@${key}(?![0-9]))(?=.*@smoke)` : `@${key}(?![0-9])`;
  if (action === 'design' || action === 'automate') {
    $('qa-gen-keys').value = key;
    $('qa-gen-phase').value = action === 'design' ? 'diseno' : 'automatizacion';
    $('qa-actions-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('qa-gen-keys').focus();
    return;
  }
  run({ env: $('qa-env').value, projects: 'all', grep, baseUrl: $('qa-base-url').value });
}

// ---------------------------------------------------------------- render

function render() {
  const empty = !state.coverage;
  $('qa-empty').classList.toggle('hidden', !empty);
  if (empty) {
    for (const id of [
      'qa-kpis',
      'qa-heatmap',
      'qa-findings',
      'qa-stories',
      'qa-history',
      'qa-attention',
      'qa-trend',
      'qa-techniques',
      'qa-release',
      'qa-unstable',
      'qa-perf',
      'qa-verdict',
      'qa-runs-chart',
      'qa-mix',
      'qa-by-project',
      'qa-design',
      'qa-triage',
      'qa-slow',
    ])
      $(id).innerHTML = '';
    $('qa-empty').textContent =
      'Todavía no hay datos. Se publican cuando el CI del repo de pruebas corre en main, o al lanzar el agente desde aquí.';
    return;
  }
  renderKpis();
  renderVerdict();
  renderAttention();
  renderCharts();
  renderMix();
  renderByProject();
  renderDesign();
  renderTriage();
  renderSlow();
  renderRelease();
  renderUnstable();
  renderPerf();
  renderStories();
  renderHeatmap();
  renderTechniques();
  renderFindings();
  renderHistory();
}

const tone = (pct) => (pct >= 95 ? 'tone-good' : pct >= 80 ? 'tone-warn' : 'tone-bad');

function renderKpis() {
  const t = state.coverage.totals;
  const all = caseStats(state.stories.flatMap((s) => s.cases));
  const results = state.results?.stories || [];
  const mitigated = results.length
    ? Math.round((results.reduce((n, s) => n + s.riskMitigatedPct, 0) / results.length) * 10) / 10
    : null;
  const trend = trendSeries(state.history);
  const serie = (key) => trend.map((p) => p[key]);
  const tiles = [
    {
      label: 'Cobertura de criterios',
      value: `${t.coveragePct} %`,
      sub: `${t.acCovered}/${t.acTotal} criterios · ${t.stories} historias`,
      tone: tone(t.coveragePct),
    },
    {
      label: 'Casos propuestos',
      value: all.total,
      sub: `${all.positivo} positivos · ${all.negativo} negativos · ${all.borde} borde`,
    },
    {
      label: 'Automatizados',
      value: all.total ? `${Math.round((all.automated / all.total) * 100)} %` : '—',
      sub: `${all.automated} automáticos · ${all.manual} manuales`,
      tone: all.total ? tone((all.automated / all.total) * 100) : '',
    },
    {
      label: 'Tasa de éxito',
      value: all.passRate === null ? '—' : `${all.passRate} %`,
      sub: all.executed ? `${all.passed}/${all.executed} casos ejecutados` : 'sin ejecuciones',
      tone: all.passRate === null ? '' : tone(all.passRate),
      spark: sparkline(serie('passRate'), 'var(--good)', { min: 0, max: 100 }),
    },
    {
      label: 'Riesgo mitigado',
      value: mitigated === null ? '—' : `${mitigated} %`,
      sub: `riesgo cubierto ${t.riskCoveredPct} %`,
      tone: mitigated === null ? '' : tone(mitigated),
      spark: sparkline(serie('riskCovered'), 'var(--accent)', { min: 0, max: 100 }),
    },
    {
      label: 'Bugs abiertos',
      value: all.bugs,
      sub: all.failed ? `${all.failed} caso(s) fallando` : 'sin fallos',
      tone: all.bugs ? 'tone-bad' : 'tone-good',
      spark: sparkline(serie('bugs'), 'var(--critical)', { min: 0 }),
    },
    {
      label: 'Manuales pendientes',
      value: all.manual - all.manualDone,
      sub: `${all.manualDone}/${all.manual} ejecutados en Jira`,
      tone: all.manual > all.manualDone ? 'tone-warn' : 'tone-good',
    },
    {
      label: 'Trazabilidad Jira',
      value: all.total ? `${Math.round((all.inJira / all.total) * 100)} %` : '—',
      sub: `${all.inJira} casos con subtarea · ${all.withEvidence} con evidencia`,
      tone: all.total ? tone((all.inJira / all.total) * 100) : '',
    },
  ];
  $('qa-kpis').innerHTML = tiles
    .map(
      (k) =>
        `<div class="kpi ${k.tone || ''}"><div class="label">${escapeHtml(k.label)}</div><div class="kpi-row"><div class="value">${escapeHtml(String(k.value))}</div>${k.spark || ''}</div><div class="sub">${escapeHtml(k.sub)}</div></div>`,
    )
    .join('');
}

function renderAttention() {
  const items = groupAttention(attentionItems(state.stories)).slice(0, 8);
  const cls = { bad: 'bad', warn: 'warn', info: '' };
  const label = { bad: 'Urgente', warn: 'Revisar', info: 'Mejora' };
  $('qa-attention').innerHTML = items.length
    ? items
        .map(
          (i) =>
            `<li><span class="tag ${cls[i.level]}">${label[i.level]}</span> <button type="button" class="linkish" data-action="focus" data-key="${escapeHtml(i.key)}">${escapeHtml(i.key)}</button> ${escapeHtml(i.texts.join(' · '))}</li>`,
        )
        .join('')
    : '<li class="ok"><span class="tag good">OK</span> Nada pendiente: todo ejecutado, sin bugs ni huecos.</li>';
}

/** Tendencia (líneas con cursor) y resultados por ejecución (barras apiladas): se repintan al cambiar el tema. */
function renderCharts() {
  lineChart($('qa-trend'), trendSeries(state.history), [
    { key: 'passRate', label: 'Éxito', color: 'var(--series-1)' },
    { key: 'riskCovered', label: 'Riesgo cubierto', color: 'var(--series-3)' },
    { key: 'automation', label: 'Automatización', color: 'var(--series-7)' },
    { key: 'flakyRate', label: 'Inestables', color: 'var(--series-2)' },
  ]);
  const runs = [...state.history]
    .slice(0, 30)
    .reverse()
    .map((h) => {
      const t = h.totals || {};
      const total = (t.passed || 0) + (t.failed || 0) + (t.flaky || 0) + (t.skipped || 0);
      return { ...h, finishedAt: h.date, totals: { ...t, total } };
    });
  renderChart(
    $('qa-runs-chart'),
    $('qa-runs-tooltip'),
    runs,
    (r) => ({
      title: `${r.environment} · ${r.projects}${r.grep ? ` · ${r.grep}` : ''}`,
      subtitle: `${r.event}${r.sha ? ` · ${r.sha}` : ''} · ${new Date(r.date).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}`,
    }),
    (r) => r.url && window.open(r.url, '_blank', 'noopener'),
  );
}

const LIGHT_LABEL = { verde: 'Se puede salir', amarillo: 'Salir con riesgos', rojo: 'No salir' };

/** Veredicto de salida arriba del resumen: lo primero que pregunta un QE lead. */
function renderVerdict() {
  const view = releaseView(state.release);
  const all = caseStats(state.stories.flatMap((s) => s.cases));
  const lastRun = state.history[0];
  const when = lastRun
    ? new Date(lastRun.date).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })
    : '';
  const l = LIGHT[view?.overall] || null;
  $('qa-verdict').innerHTML = `
    <div class="verdict-main ${l ? `v-${l.cls}` : ''}">
      <span class="verdict-light" aria-hidden="true"></span>
      <div>
        <div class="verdict-label">${l ? escapeHtml(LIGHT_LABEL[view.overall]) : 'Sin semáforo de salida'}</div>
        <div class="run-meta">${
          view
            ? `${view.count.verde} verde · ${view.count.amarillo} amarillo · ${view.count.rojo} rojo · ambiente ${escapeHtml(view.environment || 'qa')}`
            : 'Aparece cuando el CI publica qa/release.json'
        }</div>
      </div>
    </div>
    <dl class="verdict-facts">
      <div><dt>Última ejecución</dt><dd>${lastRun ? `${escapeHtml(when)}${lastRun.url ? ` · <a href="${escapeHtml(lastRun.url)}" target="_blank" rel="noopener">Actions</a>` : ''}` : '—'}</dd></div>
      <div><dt>Casos</dt><dd>${all.total} · ${all.automated} automatizados</dd></div>
      <div><dt>Historias</dt><dd>${state.stories.length}</dd></div>
      <div><dt>Bugs abiertos</dt><dd>${all.bugs}</dd></div>
    </dl>
    <a class="btn small ghost" href="#historias">Ver por historia</a>`;
}

const TYPE_LABEL = {
  ui: 'UI web',
  api: 'API',
  a11y: 'Accesibilidad',
  visual: 'Visual',
  mobile: 'Mobile',
  perf: 'Rendimiento',
  security: 'Seguridad',
  otro: 'Otro',
};

function renderMix() {
  const cases = state.stories.flatMap((s) => s.cases);
  const mix = typeMix(cases);
  $('qa-mix').innerHTML =
    rankBars(
      mix.map((m, i) => ({ label: TYPE_LABEL[m.id] || m.id, n: m.n, color: `var(--series-${(i % 8) + 1})` })),
    ) + `<p class="hint">Más API que UI hace la suite más rápida y estable (pirámide de pruebas).</p>`;
}

const STATUS_PARTS = [
  ['passed', 'Pasan', 'var(--good)'],
  ['flaky', 'Inestables', 'var(--warning)'],
  ['failed', 'Fallan', 'var(--critical)'],
  ['skipped', 'Omitidas', 'var(--neutral)'],
];

function renderByProject() {
  const rows = projectBreakdown(state.results).map((p) => ({
    label: p.project,
    parts: STATUS_PARTS.map(([k, label, color]) => ({ label, n: p[k], color })),
  }));
  $('qa-by-project').innerHTML = rows.length
    ? stackedRows(rows) +
      `<div class="legend">${STATUS_PARTS.map(([, label, color]) => `<span><i class="swatch" style="background:${color}"></i>${label}</span>`).join('')}</div>`
    : '<p class="run-meta">Aparece cuando hay resultados publicados.</p>';
}

function renderDesign() {
  const all = caseStats(state.stories.flatMap((s) => s.cases));
  $('qa-design').innerHTML =
    segmentedBar([
      { label: 'Positivos', n: all.positivo, color: 'var(--series-1)' },
      { label: 'Negativos', n: all.negativo, color: 'var(--series-2)' },
      { label: 'Borde', n: all.borde, color: 'var(--series-3)' },
    ]) +
    `<div class="mini-sep"></div>` +
    segmentedBar([
      { label: 'Automatizados', n: all.automated, color: 'var(--series-7)' },
      { label: 'Manuales', n: all.manual, color: 'var(--neutral)' },
    ]);
}

const TRIAGE_COLOR = {
  producto: 'var(--critical)',
  prueba: 'var(--series-7)',
  ambiente: 'var(--series-1)',
  inestable: 'var(--warning)',
  desconocido: 'var(--neutral)',
};

function renderTriage() {
  const t = triageSummary(state.triage);
  if (!t) {
    $('qa-triage').innerHTML =
      '<p class="run-meta">Aparece cuando el CI publica qa/triage.json (npm run triage).</p>';
    return;
  }
  if (!t.total) {
    $('qa-triage').innerHTML =
      '<p class="run-meta"><span class="tag good">OK</span> Sin fallos en la última ejecución.</p>';
    return;
  }
  $('qa-triage').innerHTML =
    segmentedBar(t.classes.map((c) => ({ label: c.label, n: c.n, color: TRIAGE_COLOR[c.id] }))) +
    `<ul class="findings">${t.items
      .slice(0, 6)
      .map(
        (i) =>
          `<li><span class="tag ${i.category === 'producto' ? 'bad' : 'warn'}">${escapeHtml(i.category)}</span> <button type="button" class="linkish" data-action="explore" data-key="${escapeHtml(i.story)}" data-name="${escapeHtml(i.name)}" data-tab="run">${escapeHtml(i.story)} · ${escapeHtml(i.name)}</button> <span class="run-meta">${escapeHtml(i.reason)}</span></li>`,
      )
      .join('')}</ul>`;
}

function renderSlow() {
  const list = slowest(state.results, 8);
  $('qa-slow').innerHTML = list.length
    ? rankBars(
        list.map((r) => ({
          label: r.scenario,
          title: `${r.story} · ${r.scenario} (${r.project})`,
          sub: r.project,
          n: r.duration,
          color: 'var(--series-1)',
          action: `data-action="explore" data-key="${escapeHtml(r.story)}" data-name="${escapeHtml(r.scenario)}" data-tab="run"`,
        })),
        { format: (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`) },
      )
    : '<p class="run-meta">Aparece cuando el repo de pruebas publica la duración de cada escenario.</p>';
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function resultBadge(status) {
  const r = RESULT[status] || RESULT['not-run'];
  return `<span class="status ${r.cls}"><span class="dot" aria-hidden="true">${r.icon}</span>${r.label}</span>`;
}

function bar(pct) {
  return `<span class="nowrap"><span class="bar" aria-hidden="true"><i style="width:${Math.min(100, pct)}%"></i></span> ${pct} %</span>`;
}

const link = (url, text) =>
  url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`
    : escapeHtml(text);

function storyStatus(s) {
  if (s.stats.failed) return 'failed';
  if (s.stats.flaky) return 'flaky';
  return s.result?.status || (s.stats.executed ? 'passed' : 'not-run');
}

function renderStories() {
  const filters = Object.fromEntries(new FormData($('qa-filters')));
  const list = filterStories(state.stories, filters);
  if (!list.length) {
    $('qa-stories').innerHTML =
      '<tr><td colspan="8" class="run-meta">Ninguna historia coincide con el filtro.</td></tr>';
    return;
  }
  $('qa-stories').innerHTML = list
    .map((s) => {
      const m = s.metrics;
      const st = s.stats;
      const isOpen = open.has(s.key);
      const k = escapeHtml(s.key);
      const row = `<tr>
        <td><div class="run-title">${link(s.url, s.key)} ${escapeHtml(s.summary)}</div>
          <div class="run-meta">${s.technical ? 'Historia técnica · ' : ''}${escapeHtml(s.priority || '')}
          ${s.typesCovered.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join(' ')}${s.missingTypes.map((t) => `<span class="tag bad" title="Pedido en Jira sin escenarios">${escapeHtml(t)}</span>`).join(' ')}
          <button type="button" class="expand" data-action="toggle" data-key="${k}" aria-expanded="${isOpen}">${isOpen ? 'Ocultar casos' : `Ver ${st.total} casos`}</button></div></td>
        <td><span class="tag risk-${s.risk.level}">${RISK_LABEL[s.risk.level]} · ${s.risk.score}</span></td>
        <td>${bar(m.coveragePct)}<div class="run-meta">${m.acCovered}/${m.acTotal}</div></td>
        <td><span class="kinds" title="Positivos, negativos y de borde"><span class="k-pos">${st.positivo}</span><span class="k-neg">${st.negativo}</span><span class="k-edge">${st.borde}</span></span>
          <div class="run-meta">${st.inJira}/${st.total} en Jira${st.bugs ? ` · <b class="bad-ink">${st.bugs} bug(s)</b>` : ''}</div></td>
        <td>${bar(st.total ? Math.round((st.automated / st.total) * 100) : 0)}<div class="run-meta">${st.automated} auto · ${st.manual} manual</div></td>
        <td>${s.result ? bar(s.result.riskMitigatedPct) : '<span class="run-meta">—</span>'}</td>
        <td>${resultBadge(storyStatus(s))}${st.passRate === null ? '' : `<div class="run-meta">${st.passRate} % éxito</div>`}</td>
        <td class="links">
          <button type="button" class="btn small" data-action="run" data-key="${k}">Ejecutar</button>
          <button type="button" class="btn small ghost" data-action="smoke" data-key="${k}">Smoke</button>
          <button type="button" class="btn small ghost" data-action="${st.total ? 'automate' : 'design'}" data-key="${k}" title="Lanzar el agente QA para esta historia">Agente</button>
        </td>
      </tr>`;
      return isOpen ? `${row}<tr class="detail"><td colspan="8">${storyDetail(s)}</td></tr>` : row;
    })
    .join('');
}

function caseRow(c, story) {
  const kind = { positivo: 'k-pos', negativo: 'k-neg', borde: 'k-edge' }[c.kind];
  const manual =
    c.execution === 'manual'
      ? `<span class="tag">Manual</span>${c.manualState ? `<div class="run-meta">${escapeHtml(c.manualState)}</div>` : ''}`
      : '<span class="tag good">Automatizado</span>';
  const evidence = c.evidences.length
    ? `<span title="${escapeHtml(c.evidences.join('\n'))}">${c.evidences.length} archivo(s)</span>`
    : '<span class="run-meta">—</span>';
  return `<tr>
    <td>${c.jiraKey ? link(c.jiraUrl, c.jiraKey) : '<span class="run-meta" title="Se crea en la fase de diseño">sin subtarea</span>'}</td>
    <td><button type="button" class="linkish" data-action="explore" data-key="${escapeHtml(story.key)}" data-name="${escapeHtml(c.name)}" title="Ver Gherkin, código y ejecución">${escapeHtml(c.name)}</button>${c.sharedWith.length ? `<div class="run-meta">compartido con ${c.sharedWith.map(escapeHtml).join(', ')}</div>` : ''}</td>
    <td>${c.acs.map(escapeHtml).join(', ')}</td>
    <td><span class="kind ${kind}">${KIND_LABEL[c.kind]}</span></td>
    <td>${c.techniques.map((t) => `<span class="tag" title="${escapeHtml(TECHNIQUE_LABEL[t] || t)}">${escapeHtml(t)}</span>`).join(' ') || '<span class="run-meta">—</span>'}</td>
    <td>${c.types.map(escapeHtml).join(', ')}</td>
    <td>${manual}</td>
    <td><span class="tag risk-${c.risk}">${RISK_LABEL[c.risk]}</span></td>
    <td>${resultBadge(c.status)}</td>
    <td>${c.bug ? link(c.bugUrl, c.bug) : '<span class="run-meta">—</span>'}</td>
    <td>${evidence}</td>
  </tr>`;
}

function storyDetail(story) {
  const acResult = new Map((story.result?.acceptanceCriteria || []).map((a) => [a.id, a.status]));
  const cases = story.cases.map((c) => caseRow(c, story)).join('');
  const acs = story.acceptanceCriteria
    .map((ac) => {
      const n = story.cases.filter((c) => c.acs.some((a) => a === ac.id || a.endsWith(`.${ac.id}`))).length;
      return `<tr><th scope="row">${escapeHtml(ac.id)}</th><td>${escapeHtml(ac.text)}</td>
        <td class="num">${n}</td><td><span class="tag risk-${ac.risk}">${RISK_LABEL[ac.risk]}</span></td>
        <td>${escapeHtml(ac.status)}</td><td>${resultBadge(acResult.get(ac.id) || (ac.status === 'solo-manual' ? 'manual' : 'not-run'))}</td></tr>`;
    })
    .join('');
  const exec = story.jira?.execution
    ? `<p class="run-meta">Última ejecución en Jira: ${link(
        story.jira.url
          ? story.jira.url.slice(0, story.jira.url.lastIndexOf('/') + 1) + story.jira.execution
          : undefined,
        story.jira.execution,
      )} (${escapeHtml(story.jira.environment || '')})</p>`
    : '';
  return `<div class="detail-block">
    <h3>Casos de prueba propuestos</h3>${exec}
    <div class="table-wrap"><table class="mini-table cases-table"><thead><tr><th>Caso</th><th>Escenario</th><th>Criterios</th><th>Tipo de caso</th><th>Técnica</th><th>Prueba</th><th>Ejecución</th><th>Riesgo</th><th>Resultado</th><th>Bug</th><th>Evidencia</th></tr></thead><tbody>${cases || '<tr><td colspan="11" class="run-meta">Sin casos diseñados: lanza el agente en fase de diseño.</td></tr>'}</tbody></table></div>
    <h3>Criterios de aceptación</h3>
    <table class="mini-table ac-table"><thead><tr><th>Criterio</th><th>Texto</th><th class="num">Casos</th><th>Riesgo</th><th>Cobertura</th><th>Resultado</th></tr></thead><tbody>${acs}</tbody></table>
  </div>`;
}

function renderHeatmap() {
  const cells = new Map(state.coverage.riskMatrix.map((c) => [`${c.impact}x${c.probability}`, c.scenarios]));
  const max = Math.max(1, ...cells.values());
  let html = '<table class="heatmap"><thead><tr><th scope="col"><span class="sr-only">Impacto</span></th>';
  for (let p = 1; p <= 5; p++) html += `<th scope="col">P${p}</th>`;
  html += '</tr></thead><tbody>';
  for (let i = 5; i >= 1; i--) {
    html += `<tr><th scope="row">I${i}</th>`;
    for (let p = 1; p <= 5; p++) {
      const n = cells.get(`${i}x${p}`) || 0;
      const score = i * p;
      const level = score >= 15 ? 'high' : score >= 8 ? 'medium' : 'low';
      const alpha = n ? 0.25 + 0.75 * (n / max) : 0.08;
      html += `<td class="risk-${level}" style="--a:${alpha.toFixed(2)}" title="Impacto ${i} × probabilidad ${p} = ${score} (${RISK_LABEL[level]}): ${n} escenario(s)">${n || ''}</td>`;
    }
    html += '</tr>';
  }
  html +=
    '</tbody></table><p class="hint">Filas: impacto (I). Columnas: probabilidad (P). Riesgo alto ≥ 15, medio ≥ 8.</p>';
  $('qa-heatmap').innerHTML = html;
}

function renderTechniques() {
  const usage = techniqueUsage(state.stories.flatMap((s) => s.cases));
  const max = Math.max(1, ...usage.map((u) => u.n));
  $('qa-techniques').innerHTML = usage.length
    ? `<ul class="hbars">${usage
        .map(
          (u) =>
            `<li><span class="hb-label">${escapeHtml(u.label)}</span><span class="hb-track" aria-hidden="true"><i style="width:${Math.round((u.n / max) * 100)}%"></i></span><span class="hb-n">${u.n}</span></li>`,
        )
        .join('')}</ul>`
    : '<p class="run-meta">Los escenarios aún no tienen tags de técnica (@equivalence, @boundary…).</p>';
}

function renderFindings() {
  const f = state.coverage.findings;
  $('qa-findings').innerHTML = f.length
    ? f
        .map(
          (x) =>
            `<li class="${x.level}"><span class="tag ${x.level === 'error' ? 'bad' : 'warn'}">${x.level === 'error' ? 'Error' : 'Aviso'}</span> ${escapeHtml(x.message)}</li>`,
        )
        .join('')
    : '<li class="ok"><span class="tag good">OK</span> Todos los criterios cubiertos y el riesgo es coherente con los tags.</li>';
}

function renderHistory() {
  const rows = state.history.slice(0, 15);
  $('qa-history').innerHTML = rows.length
    ? rows
        .map((h) => {
          const t = h.totals || {};
          const executed = (t.passed || 0) + (t.failed || 0) + (t.flaky || 0);
          const rate = executed ? `${Math.round(((t.passed || 0) / executed) * 1000) / 10} %` : '—';
          return `<tr><td class="when">${escapeHtml(new Date(h.date).toLocaleString('es'))}</td>
            <td>${escapeHtml(h.environment)}</td>
            <td>${escapeHtml(h.projects)}${h.grep ? ` · <code>${escapeHtml(h.grep)}</code>` : ''}<div class="run-meta">${escapeHtml(h.event)}${h.sha ? ` · ${escapeHtml(h.sha)}` : ''}</div></td>
            <td><span class="counts"><span>✓ ${t.passed || 0}</span> <span>✕ ${t.failed || 0}</span> <span>– ${t.skipped || 0}</span></span></td>
            <td class="num">${rate}</td>
            <td class="num">${t.flaky ? `<span class="tag warn">${t.flaky}</span>` : '0'}</td>
            <td class="num">${h.coverage ? `${h.coverage.riskCoveredPct} %` : '—'}</td>
            <td class="num">${h.jira ? h.jira.bugs : '—'}</td>
            <td>${h.url ? `<a href="${escapeHtml(h.url)}" target="_blank" rel="noopener">Actions</a>` : '—'}</td></tr>`;
        })
        .join('')
    : '<tr><td colspan="9" class="run-meta">Sin ejecuciones publicadas todavía.</td></tr>';
}

const LIGHT = {
  verde: { cls: 'good', label: 'Verde', icon: '●' },
  amarillo: { cls: 'warn', label: 'Amarillo', icon: '●' },
  rojo: { cls: 'bad', label: 'Rojo', icon: '●' },
};

/** Semáforo de salida: veredicto del conjunto y una fila por historia con el motivo. */
function renderRelease() {
  const view = releaseView(state.release);
  if (!view) {
    $('qa-release').innerHTML =
      '<p class="run-meta">El semáforo aparece cuando el CI publica qa/release.json (npm run release:gate).</p>';
    return;
  }
  const l = LIGHT[view.overall] || LIGHT.amarillo;
  const when = view.generatedAt ? ` · ${escapeHtml(new Date(view.generatedAt).toLocaleString('es'))}` : '';
  $('qa-release').innerHTML = `<p class="release-overall"><span class="tag ${l.cls}">${l.label}</span>
      <span class="run-meta">${view.count.verde} verde · ${view.count.amarillo} amarillo · ${view.count.rojo} rojo · ambiente ${escapeHtml(view.environment || 'qa')}${when}</span></p>
    <ul class="findings">${view.stories
      .map((s) => {
        const sl = LIGHT[s.light] || LIGHT.amarillo;
        return `<li><span class="tag ${sl.cls}">${sl.label}</span> <button type="button" class="linkish" data-action="focus" data-key="${escapeHtml(s.key)}">${escapeHtml(s.key)}</button> ${escapeHtml(s.reasons.join(' · '))}</li>`;
      })
      .join('')}</ul>`;
}

/** Escenarios inestables y su estado de cuarentena (@flaky). */
function renderUnstable() {
  const items = unstableView(state.stability);
  if (!state.stability) {
    $('qa-unstable').innerHTML =
      '<p class="run-meta">Aparece cuando el CI publica qa/estabilidad.json (npm run estabilidad).</p>';
    return;
  }
  $('qa-unstable').innerHTML = items.length
    ? `<ul class="findings">${items
        .map(
          (i) =>
            `<li><span class="tag ${i.quarantined ? 'warn' : 'bad'}">${i.quarantined ? 'En cuarentena' : 'Nuevo'}</span> <button type="button" class="linkish" data-action="explore" data-key="${escapeHtml(i.story)}" data-name="${escapeHtml(i.name)}" data-tab="history">${escapeHtml(i.story)} · ${escapeHtml(i.name)}</button> <span class="run-meta">${i.failed} fallos · ${i.flaky} flaky · ${i.flips} cambios en ${i.executed} ejecuciones</span></li>`,
        )
        .join('')}</ul>`
    : `<p class="run-meta"><span class="tag good">OK</span> Sin escenarios inestables en las últimas ${escapeHtml(String(state.stability.runs || ''))} ejecuciones.</p>`;
}

/** p95 de k6 por historia en las últimas ejecuciones (líneas en SVG, una por historia). */
function renderPerf() {
  const series = perfSeries(state.history).filter((s) => s.points.length);
  if (!series.length || series.every((s) => s.points.length < 2)) {
    $('qa-perf').innerHTML =
      '<p class="run-meta">La tendencia de p95 aparece con dos ejecuciones de k6 publicadas.</p>';
    return;
  }
  const colors = ['var(--accent)', 'var(--good)', 'var(--warning)', 'var(--critical)'];
  const w = 520;
  const h = 160;
  const pad = 36;
  const runs = series[0].runs;
  const max = Math.max(...series.flatMap((s) => s.points.map((p) => p.p95)), 1);
  const top = Math.ceil(max / 100) * 100;
  const x = (i) => pad + (runs > 1 ? (i * (w - pad - 8)) / (runs - 1) : 0);
  const y = (v) => h - 24 - (v / top) * (h - 24 - 8);
  const grid = [0, top / 2, top]
    .map(
      (v) =>
        `<line x1="${pad}" x2="${w - 8}" y1="${y(v)}" y2="${y(v)}" class="grid-line"/><text x="${pad - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`,
    )
    .join('');
  const lines = series
    .map(
      (s, k) =>
        `<polyline fill="none" stroke="${colors[k % colors.length]}" stroke-width="2" points="${s.points.map((p) => `${x(p.i).toFixed(1)},${y(p.p95).toFixed(1)}`).join(' ')}"><title>${escapeHtml(s.story)}</title></polyline>`,
    )
    .join('');
  const last = series.map((s) => `${s.story}: ${s.points.at(-1).p95} ms`).join(', ');
  $('qa-perf').innerHTML =
    `<svg class="trend" viewBox="0 0 ${w} ${h}" role="img" aria-label="p95 en milisegundos por historia. Último: ${escapeHtml(last)}">${grid}${lines}</svg>
    <div class="legend">${series.map((s, k) => `<span><i class="swatch" style="background:${colors[k % colors.length]}"></i>${escapeHtml(s.story)} ${s.points.at(-1).p95} ms</span>`).join('')}</div>`;
}
