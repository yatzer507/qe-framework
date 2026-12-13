/**
 * Vista "Historias de Jira": cobertura, riesgo y resultados del repo de pruebas generado desde Jira (qalidai-tests).
 * Lee qa/coverage.json, qa/results.json y qa/history.json (publicados por el CI de ese repo en su rama dashboard-data)
 * y lanza ejecuciones o generación de pruebas con IA a través del backend (Worker o servidor local).
 */
import { escapeHtml } from './chart.js';
import {
  QA_ENVIRONMENTS,
  QA_PROJECTS,
  QA_QUICK_FILTERS,
  normalizeGenerate,
  normalizeQaRun,
} from './qa-catalog.js';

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
let state = { coverage: null, results: null, history: [], config: null };
const open = new Set();

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) return null;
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

export async function initQa(context) {
  ctx = context;
  const opt = (v, l) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`;
  $('qa-env').innerHTML = QA_ENVIRONMENTS.map((e) => opt(e, e)).join('');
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
  await refreshQa();
}

export async function refreshQa() {
  const [config, coverage, results, history] = await Promise.all([
    getJson('api/qa/config'),
    getJson('qa/coverage.json'),
    getJson('qa/results.json'),
    getJson('qa/history.json'),
  ]);
  state = { config, coverage, results, history: history || [] };
  $('qa-repo').innerHTML = config?.repo
    ? `Repo de pruebas: <a href="https://github.com/${escapeHtml(config.repo)}" target="_blank" rel="noopener">${escapeHtml(config.repo)}</a>`
    : '';
  render();
}

function message(id, text, isError = false, html = false) {
  const el = $(id);
  el.classList.toggle('hidden', !text);
  el.classList.toggle('error', isError);
  if (html) el.innerHTML = text;
  else el.textContent = text;
}

async function run(form) {
  let req;
  try {
    req = normalizeQaRun(form);
  } catch (err) {
    return message('qa-msg', err.message, true);
  }
  if (!state.config?.canRun) {
    return message(
      'qa-msg',
      state.config?.reason || 'Este backend no puede lanzar ejecuciones del repo de pruebas.',
      true,
    );
  }
  if (ctx.needsKey() && !ctx.getKey()) {
    ctx.openKeyDialog();
    return message('qa-msg', 'Escribe la clave del dashboard para lanzar ejecuciones.', true);
  }
  $('qa-run-btn').disabled = true;
  try {
    const out = await post('api/qa/runs', req);
    message(
      'qa-msg',
      `Ejecución enviada (${escapeHtml(req.env)}${req.grep ? ` · ${escapeHtml(req.grep)}` : ''}). <a href="${escapeHtml(out.url)}" target="_blank" rel="noopener">Ver en GitHub Actions</a>. La cobertura y Jira se actualizan al terminar.`,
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
  if (!state.config?.canRun)
    return message('qa-gen-msg', state.config?.reason || 'No disponible en este backend.', true);
  if (ctx.needsKey() && !ctx.getKey()) {
    ctx.openKeyDialog();
    return message('qa-gen-msg', 'Escribe la clave del dashboard para lanzar la generación.', true);
  }
  $('qa-gen-btn').disabled = true;
  try {
    const out = await post('api/qa/generate', req);
    message(
      'qa-gen-msg',
      `Generación en curso para ${escapeHtml(req.keys)}. Al terminar se abre un pull request en el repo de pruebas. <a href="${escapeHtml(out.url)}" target="_blank" rel="noopener">Seguir en GitHub Actions</a>.`,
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
  if (btn.dataset.action === 'toggle') {
    if (open.has(key)) open.delete(key);
    else open.add(key);
    renderStories();
  } else if (btn.dataset.action === 'run') {
    run({
      env: $('qa-env').value,
      projects: 'all',
      grep: `@${key}(?![0-9])`,
      baseUrl: $('qa-base-url').value,
    });
  } else if (btn.dataset.action === 'smoke') {
    run({
      env: $('qa-env').value,
      projects: 'all',
      grep: `(?=.*@${key}(?![0-9]))(?=.*@smoke)`,
      baseUrl: $('qa-base-url').value,
    });
  }
}

// ---------------------------------------------------------------- render

function render() {
  if (!state.coverage) {
    $('qa-kpis').innerHTML = '';
    $('qa-heatmap').innerHTML = '';
    $('qa-findings').innerHTML = '';
    $('qa-stories').innerHTML = '';
    $('qa-history').innerHTML = '';
    $('qa-empty').classList.remove('hidden');
    $('qa-empty').textContent =
      'Todavía no hay datos de cobertura. Se publican cuando el CI del repo de pruebas corre en main o se lanza desde aquí.';
    return;
  }
  $('qa-empty').classList.add('hidden');
  renderKpis();
  renderHeatmap();
  renderFindings();
  renderStories();
  renderHistory();
}

function renderKpis() {
  const t = state.coverage.totals;
  const results = state.results?.stories || [];
  const mitigated = results.length
    ? Math.round((results.reduce((n, s) => n + s.riskMitigatedPct, 0) / results.length) * 10) / 10
    : null;
  const tiles = [
    { label: 'Historias', value: t.stories, sub: `${t.acTotal} criterios de aceptación` },
    {
      label: 'Cobertura de criterios',
      value: `${t.coveragePct} %`,
      sub: `${t.acCovered}/${t.acTotal} con escenarios`,
      tone: tone(t.coveragePct),
    },
    {
      label: 'Criterios automatizados',
      value: `${t.automationPct} %`,
      sub: `${t.automatedCases} casos automatizados`,
      tone: tone(t.automationPct),
    },
    {
      label: 'Riesgo cubierto',
      value: `${t.riskCoveredPct} %`,
      sub: `automatizado ${t.riskAutomatedPct} %`,
      tone: tone(t.riskCoveredPct),
    },
    {
      label: 'Riesgo mitigado',
      value: mitigated === null ? '—' : `${mitigated} %`,
      sub: state.results ? `última ejecución en ${state.results.environment}` : 'sin ejecuciones',
      tone: mitigated === null ? '' : tone(mitigated),
    },
    {
      label: 'Escenarios',
      value: `${t.automatedScenarios} / ${t.manualScenarios}`,
      sub: `automatizados / manuales · ${t.happy} happy, ${t.unhappy} unhappy`,
    },
  ];
  $('qa-kpis').innerHTML = tiles
    .map(
      (k) =>
        `<div class="kpi ${k.tone || ''}"><div class="label">${escapeHtml(k.label)}</div><div class="value">${escapeHtml(String(k.value))}</div><div class="sub">${escapeHtml(k.sub)}</div></div>`,
    )
    .join('');
}

const tone = (pct) => (pct >= 95 ? 'tone-good' : pct >= 80 ? 'tone-warn' : 'tone-bad');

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

function resultBadge(status) {
  const r = RESULT[status] || RESULT['not-run'];
  return `<span class="status ${r.cls}"><span class="dot" aria-hidden="true">${r.icon}</span>${r.label}</span>`;
}

function bar(pct) {
  return `<span class="nowrap"><span class="bar" aria-hidden="true"><i style="width:${Math.min(100, pct)}%"></i></span> ${pct} %</span>`;
}

function renderStories() {
  const results = new Map((state.results?.stories || []).map((s) => [s.key, s]));
  $('qa-stories').innerHTML = state.coverage.stories
    .map((s) => {
      const r = results.get(s.key);
      const m = s.metrics;
      const isOpen = open.has(s.key);
      const missing = s.testTypes.filter((t) => !s.typesCovered.includes(t));
      const title = s.url
        ? `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.key)}</a>`
        : escapeHtml(s.key);
      const row = `<tr>
        <td><div class="run-title">${title} ${escapeHtml(s.summary)}</div>
          <div class="run-meta">${s.technical ? 'Historia técnica · ' : ''}${escapeHtml(s.priority)}
          <button type="button" class="expand" data-action="toggle" data-key="${escapeHtml(s.key)}" aria-expanded="${isOpen}">${isOpen ? 'Ocultar criterios' : 'Ver criterios'}</button></div></td>
        <td><span class="tag risk-${s.risk.level}">${RISK_LABEL[s.risk.level]} · ${s.risk.score}</span></td>
        <td>${bar(m.coveragePct)}<div class="run-meta">${m.acCovered}/${m.acTotal}</div></td>
        <td>${bar(m.automationPct)}<div class="run-meta">${m.automatedScenarios} auto · ${m.manualScenarios} manual</div></td>
        <td>${r ? bar(r.riskMitigatedPct) : '<span class="run-meta">—</span>'}</td>
        <td>${s.typesCovered.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join(' ')}${missing.map((t) => `<span class="tag bad" title="Pedido en Jira sin escenarios">${escapeHtml(t)}</span>`).join(' ')}</td>
        <td>${resultBadge(r?.status || 'not-run')}</td>
        <td class="links"><button type="button" class="btn small" data-action="run" data-key="${escapeHtml(s.key)}">Ejecutar</button>
          <button type="button" class="btn small ghost" data-action="smoke" data-key="${escapeHtml(s.key)}">Smoke</button></td>
      </tr>`;
      return isOpen ? `${row}<tr class="detail"><td colspan="8">${storyDetail(s, r)}</td></tr>` : row;
    })
    .join('');
}

function storyDetail(story, result) {
  const acResult = new Map((result?.acceptanceCriteria || []).map((a) => [a.id, a.status]));
  const rows = story.acceptanceCriteria
    .map((ac) => {
      const scen = story.scenarios.filter((s) => s.acs.includes(ac.id));
      return `<tr><th scope="row">${escapeHtml(ac.id)}</th><td>${escapeHtml(ac.text)}
        <ul class="scenarios">${
          scen
            .map(
              (s) =>
                `<li>${escapeHtml(s.name)} <span class="run-meta">${s.tags
                  .filter((t) => !/^@(SCRUM|AC)/.test(t))
                  .map(escapeHtml)
                  .join(' ')}</span></li>`,
            )
            .join('') || '<li class="run-meta">Sin escenarios</li>'
        }</ul></td>
        <td><span class="tag risk-${ac.risk}">${RISK_LABEL[ac.risk]}</span></td>
        <td>${escapeHtml(ac.status)}</td><td>${resultBadge(acResult.get(ac.id) || (ac.status === 'solo-manual' ? 'manual' : 'not-run'))}</td></tr>`;
    })
    .join('');
  return `<table class="mini-table ac-table"><thead><tr><th>Criterio</th><th>Texto y escenarios</th><th>Riesgo</th><th>Cobertura</th><th>Resultado</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderHistory() {
  const rows = state.history.slice(0, 15);
  $('qa-history').innerHTML = rows.length
    ? rows
        .map((h) => {
          const t = h.totals || {};
          return `<tr><td class="when">${escapeHtml(new Date(h.date).toLocaleString('es'))}</td>
            <td>${escapeHtml(h.environment)}</td>
            <td>${escapeHtml(h.projects)}${h.grep ? ` · <code>${escapeHtml(h.grep)}</code>` : ''}<div class="run-meta">${escapeHtml(h.event)}${h.sha ? ` · ${escapeHtml(h.sha)}` : ''}</div></td>
            <td><span class="counts"><span>✓ ${t.passed || 0}</span> <span>✕ ${t.failed || 0}</span> <span>– ${t.skipped || 0}</span></span></td>
            <td class="num">${t.flaky ? `<span class="tag warn">${t.flaky}</span>` : '0'}</td>
            <td class="num">${h.coverage ? `${h.coverage.riskCoveredPct} %` : '—'}</td>
            <td>${h.url ? `<a href="${escapeHtml(h.url)}" target="_blank" rel="noopener">Actions</a>` : '—'}</td></tr>`;
        })
        .join('')
    : '<tr><td colspan="7" class="run-meta">Sin ejecuciones publicadas todavía.</td></tr>';
}
