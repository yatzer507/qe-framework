/**
 * Vista "Casos y código": explorador de los casos generados desde Jira.
 * A la izquierda, historias y escenarios con su resultado; a la derecha, el escenario elegido en cuatro pestañas:
 *   Gherkin    el .feature con el escenario resaltado (o solo el escenario)
 *   Código     cada paso con la definición que lo implementa y los page objects o clientes de API que usa
 *   Ejecución  resultado por navegador/proyecto, error, captura, video, trace (trace.playwright.dev) y logs
 *   Historial  el resultado del escenario en cada ejecución publicada
 * El código se lee del repo de pruebas a través del backend (/api/qa/tree y /api/qa/source).
 */
import { escapeHtml } from './chart.js';
import {
  blockSteps,
  featureBlocks,
  highlightCode,
  highlightGherkinLine,
  matchStep,
  parseFixtures,
  parseStepDefs,
  fixtureNames,
} from './code-model.js';
import { KIND_LABEL, TECHNIQUE_LABEL, groupEvidence, passRateOf, scenarioTimeline } from './qa-model.js';

const $ = (id) => document.getElementById(id);
const PREFS_KEY = 'qe-dashboard.explorer';
const RESULT = {
  passed: ['Pasa', 'passed', '✓'],
  failed: ['Falla', 'failed', '✕'],
  flaky: ['Inestable', 'flaky', '!'],
  skipped: ['Omitida', 'empty', '–'],
  'not-run': ['Sin ejecutar', 'empty', '–'],
  manual: ['Manual', 'cancelled', '✎'],
};
const TABS = [
  ['gherkin', 'Gherkin'],
  ['code', 'Código'],
  ['run', 'Ejecución'],
  ['history', 'Historial'],
];

let ctx;
let tree = null;
let treeError = '';
const sources = new Map();
let stepDefs = null;
let fixtures = {};
let selected = null;
let prefs = { tab: 'gherkin', full: true, numbers: true, wrap: false, expand: false };

try {
  prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
} catch {
  /* preferencias por defecto */
}
const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

// ---------------------------------------------------------------- datos

async function loadTree() {
  if (tree) return tree;
  try {
    const res = await fetch('api/qa/tree');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    tree = data;
  } catch (err) {
    treeError = err.message;
    tree = { repo: null, files: [] };
  }
  return tree;
}

async function source(path) {
  if (!sources.has(path)) {
    sources.set(
      path,
      fetch(`api/qa/source?path=${encodeURIComponent(path)}`).then(async (res) => {
        if (!res.ok) throw new Error(`No se pudo leer ${path} (${res.status})`);
        return res.text();
      }),
    );
  }
  return sources.get(path);
}

/** Definiciones de pasos de todos los archivos src/steps/*.steps.(ts|js) y el mapa de fixtures. */
async function loadStepDefs() {
  if (stepDefs) return stepDefs;
  const files = (await loadTree()).files.map((f) => f.path);
  const stepFiles = files.filter((f) => f.startsWith('src/steps/') && /\.steps\.(ts|js)$/.test(f));
  const texts = await Promise.all(stepFiles.map((f) => source(f).catch(() => '')));
  stepDefs = texts.flatMap((t, i) => parseStepDefs(t, stepFiles[i]));
  const fx = files.find((f) => /^src\/steps\/fixtures\.(ts|js)$/.test(f));
  fixtures = fx ? parseFixtures(await source(fx).catch(() => ''), files, fx) : {};
  return stepDefs;
}

const ghUrl = (path, line) =>
  tree?.repo
    ? `https://github.com/${tree.repo}/blob/${tree.ref || 'main'}/${path}${line ? `#L${line}` : ''}`
    : null;

/** Escenario de cobertura (archivo, línea, tags, pasos) + caso (resultado, Jira) + ejecuciones de results.json. */
function findScenario(storyKey, name) {
  const state = ctx.getState();
  const story = state.stories.find((s) => s.key === storyKey);
  if (!story) return null;
  const sc = (story.scenarios || []).find((x) => x.name === name);
  const c = story.cases.find((x) => x.name === name);
  if (!sc || !c) return null;
  const result = (story.result?.scenarios || []).find((x) => x.name === name);
  return { story, sc, c, result };
}

// ---------------------------------------------------------------- lista

function badge(status) {
  const [label, cls, icon] = RESULT[status] || RESULT['not-run'];
  return `<span class="status ${cls}"><span class="dot" aria-hidden="true">${icon}</span>${label}</span>`;
}

function dot(status) {
  const [label, cls, icon] = RESULT[status] || RESULT['not-run'];
  return `<span class="status ${cls} only-dot" title="${label}"><span class="dot" aria-hidden="true">${icon}</span><span class="sr-only">${label}</span></span>`;
}

function matches(story, c, f) {
  if (f.status && c.status !== f.status) return false;
  if (f.type && !c.types.includes(f.type)) return false;
  if (!f.q) return true;
  const sc = (story.scenarios || []).find((x) => x.name === c.name);
  const hay = [story.key, story.summary, c.name, ...(sc?.tags || [])].join(' ').toLowerCase();
  return hay.includes(f.q);
}

function renderTree() {
  const state = ctx.getState();
  const f = Object.fromEntries(new FormData($('ex-filters')));
  f.q = (f.q || '').trim().toLowerCase();
  const groups = state.stories
    .map((s) => ({ s, cases: s.cases.filter((c) => matches(s, c, f)) }))
    .filter((g) => g.cases.length);
  if (!groups.length) {
    $('ex-tree').innerHTML =
      `<p class="run-meta pad">${state.stories.length ? 'Ningún escenario coincide con el filtro.' : 'Todavía no hay casos publicados.'}</p>`;
    return;
  }
  $('ex-tree').innerHTML = groups
    .map(({ s, cases }) => {
      const fails = cases.filter((c) => c.status === 'failed').length;
      const isOpen = f.q || f.status || f.type || selected?.story === s.key || groups.length <= 3;
      return `<details class="ex-group" ${isOpen ? 'open' : ''}>
        <summary><span class="ex-key">${escapeHtml(s.key)}</span><span class="ex-sum">${escapeHtml(s.summary)}</span><span class="ex-count ${fails ? 'bad-ink' : ''}">${fails ? `${fails} ✕` : cases.length}</span></summary>
        <ul role="group">${cases
          .map((c) => {
            const active = selected?.story === s.key && selected?.name === c.name;
            return `<li role="treeitem" aria-selected="${active}"><button type="button" class="ex-item ${active ? 'active' : ''}" data-key="${escapeHtml(s.key)}" data-name="${escapeHtml(c.name)}">${dot(c.status)}<span class="ex-name">${escapeHtml(c.name)}</span><span class="ex-kind k-${c.kind === 'positivo' ? 'pos' : c.kind === 'negativo' ? 'neg' : 'edge'}" title="${KIND_LABEL[c.kind]}">${KIND_LABEL[c.kind][0]}</span></button></li>`;
          })
          .join('')}</ul></details>`;
    })
    .join('');
}

// ---------------------------------------------------------------- detalle

function header(info) {
  const { story, sc, c } = info;
  const tags = (sc.tags || []).map((t) => `<span class="tag mono">${escapeHtml(t)}</span>`).join(' ');
  const file = ghUrl(sc.file, sc.line);
  return `<div class="ex-head">
    <div class="ex-crumb"><a href="${escapeHtml(story.url || '#')}" target="_blank" rel="noopener">${escapeHtml(story.key)}</a> · ${escapeHtml(story.summary)}</div>
    <h2 class="ex-title">${escapeHtml(c.name)}</h2>
    <div class="ex-meta">${badge(c.status)}
      <span class="tag risk-${c.risk}">Riesgo ${escapeHtml(c.risk === 'high' ? 'alto' : c.risk === 'medium' ? 'medio' : 'bajo')}</span>
      <span class="tag">${escapeHtml(KIND_LABEL[c.kind])}</span>
      <span class="tag ${c.execution === 'manual' ? '' : 'good'}">${c.execution === 'manual' ? 'Manual' : 'Automatizado'}</span>
      ${c.techniques.map((t) => `<span class="tag" title="Técnica ISTQB">${escapeHtml(TECHNIQUE_LABEL[t] || t)}</span>`).join(' ')}
      ${c.jiraKey ? `<a class="tag" href="${escapeHtml(c.jiraUrl || '#')}" target="_blank" rel="noopener">Jira ${escapeHtml(c.jiraKey)}</a>` : ''}
      ${c.bug ? `<a class="tag bad" href="${escapeHtml(c.bugUrl || '#')}" target="_blank" rel="noopener">Bug ${escapeHtml(c.bug)}</a>` : ''}
    </div>
    <div class="ex-file run-meta">${file ? `<a href="${escapeHtml(file)}" target="_blank" rel="noopener">${escapeHtml(sc.file)}:${sc.line}</a>` : `${escapeHtml(sc.file)}:${sc.line}`} · criterios ${escapeHtml(c.acs.join(', '))}</div>
    <details class="ex-tags"><summary>Tags (${(sc.tags || []).length})</summary>${tags}</details>
  </div>`;
}

function tabsBar() {
  return `<div class="ex-tabs" role="tablist" aria-label="Vista del escenario">${TABS.map(
    ([id, label]) =>
      `<button type="button" role="tab" id="ex-tab-${id}" aria-selected="${prefs.tab === id}" aria-controls="ex-panel" data-tab="${id}">${label}</button>`,
  ).join('')}</div>`;
}

function toolbar() {
  if (prefs.tab === 'gherkin') {
    return `<div class="ex-tools">
      <div class="seg small" role="radiogroup" aria-label="Alcance">
        <button type="button" role="radio" data-pref="full" data-value="true" aria-checked="${prefs.full}">Archivo completo</button>
        <button type="button" role="radio" data-pref="full" data-value="false" aria-checked="${!prefs.full}">Solo el escenario</button>
      </div>
      <label class="check"><input type="checkbox" data-pref="numbers" ${prefs.numbers ? 'checked' : ''}/> Números de línea</label>
      <label class="check"><input type="checkbox" data-pref="wrap" ${prefs.wrap ? 'checked' : ''}/> Ajustar líneas</label>
    </div>`;
  }
  if (prefs.tab === 'code') {
    return `<div class="ex-tools"><label class="check"><input type="checkbox" data-pref="expand" ${prefs.expand ? 'checked' : ''}/> Mostrar el código de todos los pasos</label>
      <label class="check"><input type="checkbox" data-pref="numbers" ${prefs.numbers ? 'checked' : ''}/> Números de línea</label>
      <label class="check"><input type="checkbox" data-pref="wrap" ${prefs.wrap ? 'checked' : ''}/> Ajustar líneas</label></div>`;
  }
  return '';
}

/** Bloque de código con números de línea y líneas resaltadas. lines: HTML por línea. */
function codeBlock(lines, { first = 1, highlight = [], id = '' } = {}) {
  const hl = new Set(highlight);
  return `<pre class="code ${prefs.numbers ? 'numbers' : ''} ${prefs.wrap ? 'wrap' : ''}" ${id ? `id="${id}"` : ''}><code>${lines
    .map(
      (l, i) => `<span class="cl ${hl.has(first + i) ? 'hl' : ''}" data-n="${first + i}">${l || ' '}</span>`,
    )
    .join('')}</code></pre>`;
}

async function gherkinPanel(info) {
  const text = await source(info.sc.file);
  const lines = text.split('\n');
  const blocks = featureBlocks(text);
  const block = blocks.find((b) => b.line === info.sc.line) || blocks.find((b) => b.name === info.sc.name);
  const bg = blocks.find((b) => b.kind === 'Antecedentes' || b.kind === 'Background');
  const range = block ? [block.start, block.end] : [info.sc.line, info.sc.line];
  const hl = [];
  for (let n = range[0]; n <= range[1]; n++) hl.push(n);
  if (prefs.full) {
    return codeBlock(lines.map(highlightGherkinLine), { highlight: hl, id: 'ex-code' });
  }
  const parts = [];
  if (bg)
    parts.push(codeBlock(lines.slice(bg.start - 1, bg.end).map(highlightGherkinLine), { first: bg.start }));
  parts.push(
    codeBlock(lines.slice(range[0] - 1, range[1]).map(highlightGherkinLine), {
      first: range[0],
      highlight: hl,
    }),
  );
  return parts.join('');
}

function defBlock(def) {
  const url = ghUrl(def.file, def.line);
  const used = fixtureNames(def.code)
    .map((n) => fixtures[n] && { n, ...fixtures[n] })
    .filter(Boolean);
  const usedHtml = used.length
    ? `<div class="run-meta">Usa: ${used
        .map(
          (u) =>
            `<button type="button" class="linkish" data-open-file="${escapeHtml(u.file)}" title="${escapeHtml(u.file)}">${escapeHtml(u.className)}</button>`,
        )
        .join(', ')}</div>`
    : '';
  return `<div class="def-meta"><span class="mono">${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(def.file)}:${def.line}</a>` : `${escapeHtml(def.file)}:${def.line}`}</span>${usedHtml}</div>
    ${codeBlock(highlightCode(def.code), { first: def.line })}`;
}

async function codePanel(info) {
  const [text, defs] = await Promise.all([source(info.sc.file), loadStepDefs()]);
  const blocks = featureBlocks(text);
  const block = blocks.find((b) => b.line === info.sc.line) || blocks.find((b) => b.name === info.sc.name);
  const bg = blocks.find((b) => b.kind === 'Antecedentes' || b.kind === 'Background');
  const steps = [...blockSteps(text, bg).map((s) => ({ ...s, bg: true })), ...blockSteps(text, block)];
  if (!steps.length) return '<p class="run-meta">No se encontraron pasos en el escenario.</p>';
  const missing = steps.filter((s) => !matchStep(s.text, defs)).length;
  const summary = `<p class="run-meta">${steps.length} pasos · ${steps.length - missing} implementados${missing ? ` · <b class="bad-ink">${missing} sin implementar</b>` : ''} · definiciones en ${new Set(defs.map((d) => d.file)).size} archivos de pasos</p>`;
  const items = steps
    .map((s) => {
      const def = matchStep(s.text, defs);
      return `<details class="step-item" ${!def || prefs.expand ? 'open' : ''}>
        <summary>${s.bg ? '<span class="tag">Antecedentes</span> ' : ''}<span class="g-line">${highlightGherkinLine(s.text)}</span>
          ${def ? `<span class="run-meta mono">${escapeHtml(def.file.split('/').pop())}:${def.line}</span>` : '<span class="tag bad">Sin implementar</span>'}</summary>
        ${def ? defBlock(def) : '<p class="run-meta">Ningún Given/When/Then coincide con este paso. npx bddgen lo reportaría como faltante (qa-step-implementer lo crea).</p>'}
      </details>`;
    })
    .join('');
  return summary + items;
}

/** URL servible de un adjunto: publicado en la rama de datos (Cloudflare) o archivo local del repo de pruebas. */
function attUrl(a) {
  if (a.url) return a.url;
  if (a.path && ctx.mode === 'local') return `api/qa/file?path=${encodeURIComponent(a.path)}`;
  return null;
}

function traceLink(url) {
  const abs = new URL(url, location.href).href;
  return `https://trace.playwright.dev/?trace=${encodeURIComponent(abs)}`;
}

function fmtMs(ms) {
  if (typeof ms !== 'number') return '';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
}

function evidenceHtml(run) {
  const g = groupEvidence(run.attachments || []);
  const parts = [];
  const unpublished = (run.attachments || []).filter((a) => !attUrl(a)).length;
  if (g.images.length) {
    parts.push(
      `<div class="ev-images">${g.images
        .map((a) => {
          const u = attUrl(a);
          return u
            ? `<button type="button" class="ev-thumb" data-view-image="${escapeHtml(u)}" data-title="${escapeHtml(a.name)}"><img src="${escapeHtml(u)}" alt="${escapeHtml(a.name)} (${escapeHtml(run.project)})" loading="lazy"/><span>${escapeHtml(a.name)}</span></button>`
            : '';
        })
        .join('')}</div>`,
    );
  }
  for (const a of g.videos) {
    const u = attUrl(a);
    if (u) parts.push(`<video class="ev-video" controls preload="metadata" src="${escapeHtml(u)}"></video>`);
  }
  const buttons = [];
  for (const a of g.traces) {
    const u = attUrl(a);
    if (u) {
      buttons.push(
        `<a class="btn small primary" href="${escapeHtml(traceLink(u))}" target="_blank" rel="noopener">Abrir trace</a> <a class="btn small ghost" href="${escapeHtml(u)}" download>Descargar trace</a>`,
      );
    }
  }
  for (const a of g.logs) {
    const u = attUrl(a);
    if (u)
      buttons.push(
        `<button type="button" class="btn small ghost" data-view-text="${escapeHtml(u)}" data-title="${escapeHtml(a.name)} · ${escapeHtml(run.project)}">${escapeHtml(a.name)}</button>`,
      );
  }
  if (buttons.length) parts.push(`<div class="ev-buttons">${buttons.join(' ')}</div>`);
  if (unpublished)
    parts.push(`<p class="run-meta">${unpublished} adjunto(s) solo en los artefactos de GitHub Actions.</p>`);
  return parts.join('') || '<p class="run-meta">Sin evidencia publicada para esta ejecución.</p>';
}

function runPanel(info) {
  const { result, c } = info;
  if (c.execution === 'manual') {
    return `<p class="run-meta">Caso manual: se ejecuta en Jira${c.jiraKey ? ` (${escapeHtml(c.jiraKey)})` : ''}. Estado: ${escapeHtml(c.manualState || 'pendiente')}.</p>`;
  }
  const runs = result?.runs || [];
  if (!runs.length) {
    return '<p class="run-meta">Sin ejecuciones publicadas para este escenario. Lánzalo desde Historias o Ejecutar.</p>';
  }
  const state = ctx.getState();
  const meta = `<p class="run-meta">Última ejecución publicada${state.results?.generatedAt ? ` · ${escapeHtml(new Date(state.results.generatedAt).toLocaleString('es'))}` : ''}${state.results?.environment ? ` · ambiente ${escapeHtml(state.results.environment)}` : ''}${c.evidences.length ? ` · ${c.evidences.length} archivo(s) adjuntos en Jira` : ''}</p>`;
  return (
    meta +
    runs
      .map(
        (r) => `<article class="run-card ${r.status}">
        <header>${badge(r.status)} <strong>${escapeHtml(r.project)}</strong>
          <span class="run-meta">${fmtMs(r.duration)}${r.retries ? ` · ${r.retries} reintento(s)` : ''}</span></header>
        ${r.error ? `<pre class="error-box">${escapeHtml(r.error)}</pre>` : ''}
        ${evidenceHtml(r)}
      </article>`,
      )
      .join('')
  );
}

function historyPanel(info) {
  const state = ctx.getState();
  const points = scenarioTimeline(state.history, info.story.key, info.c.name, 30);
  if (!points.length) return '<p class="run-meta">Sin historial publicado para este escenario.</p>';
  const rate = passRateOf(points.map((p) => p.status));
  const flips = points.reduce(
    (n, p, i) => n + (i && (p.status === 'passed') !== (points[i - 1].status === 'passed') ? 1 : 0),
    0,
  );
  return `<div class="hist-stats"><div><b>${rate === null ? '—' : `${rate} %`}</b><span class="run-meta">éxito</span></div>
      <div><b>${points.length}</b><span class="run-meta">ejecuciones</span></div>
      <div><b>${flips}</b><span class="run-meta">cambios pasa/falla</span></div></div>
    <ol class="timeline" aria-label="Resultado por ejecución, de la más vieja a la más nueva">${points
      .map((p) => {
        const [label, cls] = RESULT[p.status] || RESULT['not-run'];
        const when = new Date(p.date).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });
        const inner = `<span class="tl-dot ${cls}" aria-hidden="true"></span><span class="sr-only">${label}, ${when}</span>`;
        return `<li title="${label} · ${when}">${p.url ? `<a href="${escapeHtml(p.url)}" target="_blank" rel="noopener">${inner}</a>` : inner}</li>`;
      })
      .join('')}</ol>
    <p class="hint">Cada punto es una ejecución publicada (clic para abrirla en Actions). Muchos cambios pasa/falla sin cambios de código = inestable.</p>`;
}

const PANELS = { gherkin: gherkinPanel, code: codePanel, run: runPanel, history: historyPanel };

async function renderDetail() {
  const box = $('ex-detail');
  if (!selected) {
    box.innerHTML = `<div class="ex-empty"><h2>Elige un escenario</h2><p class="run-meta">Verás su Gherkin, el código que lo implementa, cómo le fue en cada navegador (con captura, video y trace) y su historial.</p>${treeError ? `<p class="notice error">No se pudo leer el código del repo de pruebas: ${escapeHtml(treeError)}</p>` : ''}</div>`;
    return;
  }
  const info = findScenario(selected.story, selected.name);
  if (!info) {
    box.innerHTML = '<p class="run-meta">Ese escenario ya no está en la cobertura publicada.</p>';
    return;
  }
  box.innerHTML = `${header(info)}${tabsBar()}${toolbar()}<div id="ex-panel" role="tabpanel" aria-labelledby="ex-tab-${prefs.tab}" class="ex-panel"><p class="run-meta">Cargando…</p></div>`;
  const panel = $('ex-panel');
  const want = `${selected.story}::${selected.name}::${prefs.tab}`;
  try {
    const html = await PANELS[prefs.tab](info);
    if (want !== `${selected.story}::${selected.name}::${prefs.tab}`) return;
    panel.innerHTML = html;
    // Lleva el escenario a la vista dentro del bloque de código, sin mover la página.
    const hl = prefs.tab === 'gherkin' && prefs.full ? panel.querySelector('.cl.hl') : null;
    if (hl) hl.closest('pre').scrollTop = Math.max(0, hl.offsetTop - 40);
  } catch (err) {
    panel.innerHTML = `<p class="notice error">${escapeHtml(err.message)}</p>`;
  }
}

// ---------------------------------------------------------------- visor (imagen, log, archivo)

async function openViewer(title, html, href) {
  $('viewer-title').textContent = title;
  $('viewer-body').innerHTML = html;
  $('viewer-open').classList.toggle('hidden', !href);
  if (href) $('viewer-open').href = href;
  $('viewer').classList.remove('hidden');
  $('viewer-close').focus();
}

function closeViewer() {
  $('viewer').classList.add('hidden');
  $('viewer-body').innerHTML = '';
}

async function onDetailClick(e) {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    prefs.tab = tab.dataset.tab;
    savePrefs();
    return renderDetail();
  }
  const pref = e.target.closest('button[data-pref]');
  if (pref) {
    prefs[pref.dataset.pref] = pref.dataset.value === 'true';
    savePrefs();
    return renderDetail();
  }
  const img = e.target.closest('[data-view-image]');
  if (img)
    return openViewer(
      img.dataset.title,
      `<img class="viewer-img" src="${escapeHtml(img.dataset.viewImage)}" alt="${escapeHtml(img.dataset.title)}"/>`,
      img.dataset.viewImage,
    );
  const txt = e.target.closest('[data-view-text]');
  if (txt) {
    const res = await fetch(txt.dataset.viewText).catch(() => null);
    const body = res?.ok ? await res.text() : 'No se pudo leer el archivo.';
    return openViewer(
      txt.dataset.title,
      `<pre class="code wrap"><code>${escapeHtml(body)}</code></pre>`,
      txt.dataset.viewText,
    );
  }
  const file = e.target.closest('[data-open-file]');
  if (file) {
    const path = file.dataset.openFile;
    const body = await source(path).catch((err) => err.message);
    return openViewer(path, codeBlock(highlightCode(body)), ghUrl(path));
  }
}

function onDetailChange(e) {
  const input = e.target.closest('input[data-pref]');
  if (!input) return;
  prefs[input.dataset.pref] = input.checked;
  savePrefs();
  renderDetail();
}

// ---------------------------------------------------------------- API

export async function initExplorer(context) {
  ctx = context;
  const types = [...new Set(ctx.getState().stories.flatMap((s) => s.cases.flatMap((c) => c.types)))].sort();
  $('ex-type').innerHTML += types
    .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
    .join('');
  $('ex-filters').addEventListener('input', renderTree);
  $('ex-filters').addEventListener('submit', (e) => e.preventDefault());
  $('ex-tree').addEventListener('click', (e) => {
    const item = e.target.closest('.ex-item');
    if (item) openScenario(item.dataset.key, item.dataset.name);
  });
  $('ex-detail').addEventListener('click', onDetailClick);
  $('ex-detail').addEventListener('change', onDetailChange);
  $('viewer-close').addEventListener('click', closeViewer);
  $('viewer').addEventListener('click', (e) => e.target.id === 'viewer' && closeViewer());
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeViewer());
  if (!selected) {
    const all = ctx.getState().stories.flatMap((s) => s.cases.map((c) => ({ s, c })));
    const first = all.find((x) => x.c.status === 'failed') || all[0];
    if (first) selected = { story: first.s.key, name: first.c.name };
  }
  renderTree();
  loadTree().then(renderDetail);
}

export function refreshExplorer() {
  sources.clear();
  tree = null;
  stepDefs = null;
  renderTree();
  renderDetail();
}

export function openScenario(story, name, tab) {
  if (!story || !name) return;
  selected = { story, name };
  if (tab && PANELS[tab]) prefs.tab = tab;
  if (ctx) {
    renderTree();
    renderDetail();
    document.querySelector('.ex-item.active')?.scrollIntoView({ block: 'nearest' });
  }
}
