/**
 * Vista "Ejecuciones" · CI en vivo: las ejecuciones de GitHub Actions del repo de pruebas (o del framework) con
 * sus jobs y pasos en tiempo real, y el log de cada job cuando termina (GitHub no entrega el log mientras corre).
 * Consulta cada 5 s mientras hay algo en curso y la vista está abierta; cada 30 s si no.
 */
import { escapeHtml } from './chart.js';
import { elapsed, parseLog, runProgress } from './code-model.js';

const $ = (id) => document.getElementById(id);
const FAST = 5000;
const SLOW = 30000;

let ctx;
let repo = 'tests';
let active = false;
let timer = null;
let data = null;
let error = '';
const openRuns = new Set();
let log = null;

const ICON = {
  success: ['passed', '✓', 'Correcto'],
  failure: ['failed', '✕', 'Falló'],
  cancelled: ['cancelled', '–', 'Cancelado'],
  skipped: ['empty', '–', 'Omitido'],
  in_progress: ['running', '•', 'En curso'],
  queued: ['empty', '…', 'En cola'],
  waiting: ['empty', '…', 'Esperando'],
  pending: ['empty', '…', 'Pendiente'],
};

function stateOf(x) {
  return x.status === 'completed' ? x.conclusion || 'success' : x.status;
}

function badge(x) {
  const [cls, icon, label] = ICON[stateOf(x)] || ['empty', '?', stateOf(x)];
  return `<span class="status ${cls}"><span class="dot" aria-hidden="true">${icon}</span>${escapeHtml(label)}</span>`;
}

async function load(runId) {
  try {
    const q = new URLSearchParams({ repo });
    if (runId) q.set('run', runId);
    const res = await fetch(`api/live?${q}`, { cache: 'no-store' });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
    // Las ejecuciones terminadas no cambian: se conservan sus jobs ya leídos.
    const prev = new Map((data?.repo === body.repo ? data.runs : []).map((r) => [r.id, r]));
    for (const r of body.runs || []) {
      const old = prev.get(r.id);
      if (r.jobs === undefined && old?.jobs && r.status === 'completed' && old.status === 'completed')
        r.jobs = old.jobs;
    }
    data = body;
    error = body.unsupported || '';
  } catch (err) {
    error = err.message;
  }
  render();
  schedule();
}

function schedule() {
  clearTimeout(timer);
  const running = (data?.runs || []).some((r) => r.status !== 'completed');
  $('live-badge')?.classList.toggle('hidden', !running);
  if (!active || (data?.unsupported && !running)) return;
  timer = setTimeout(() => load(), running ? FAST : SLOW);
}

function stepsHtml(job) {
  if (!job.steps?.length) return '';
  const start = Date.parse(job.startedAt || job.steps[0]?.startedAt || 0);
  const end = Date.parse(job.completedAt || '') || Date.now();
  const span = Math.max(1, end - start);
  return `<ol class="steps">${job.steps
    .map((s) => {
      const s0 = Date.parse(s.startedAt || '') || start;
      const s1 = Date.parse(s.completedAt || '') || (s.status === 'in_progress' ? Date.now() : s0);
      const left = ((s0 - start) / span) * 100;
      const width = Math.max(0.6, ((s1 - s0) / span) * 100);
      return `<li class="step ${stateOf(s)}">${badge(s)}<span class="step-name">${escapeHtml(s.name)}</span>
        <span class="gantt" aria-hidden="true"><i style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"></i></span>
        <span class="run-meta num">${s.startedAt ? elapsed(s.startedAt, s.completedAt) : ''}</span></li>`;
    })
    .join('')}</ol>`;
}

function jobsHtml(run) {
  if (run.jobs === undefined) {
    return `<button type="button" class="btn small ghost" data-load-run="${escapeHtml(run.id)}">Ver jobs y pasos</button>`;
  }
  if (!run.jobs) return '<p class="run-meta">No se pudieron leer los jobs.</p>';
  return `<div class="jobs">${run.jobs
    .map(
      (j) => `<details class="job" ${j.status !== 'completed' || j.conclusion === 'failure' ? 'open' : ''}>
        <summary>${badge(j)}<strong>${escapeHtml(j.name)}</strong>
          <span class="run-meta">${j.startedAt ? elapsed(j.startedAt, j.completedAt) : ''}</span>
          <span class="job-actions">${
            j.status === 'completed'
              ? `<button type="button" class="btn small ghost" data-log="${escapeHtml(j.id)}" data-title="${escapeHtml(j.name)}">Ver log</button>`
              : '<span class="run-meta">log al terminar</span>'
          }<a href="${escapeHtml(j.url)}" target="_blank" rel="noopener" class="btn small ghost">Actions</a></span></summary>
        ${stepsHtml(j)}
      </details>`,
    )
    .join('')}</div>`;
}

function runHtml(run) {
  const p = runProgress(run);
  const isOpen = openRuns.has(run.id) || run.status !== 'completed';
  const current = p.current.length
    ? `<div class="run-meta now">Ahora: ${escapeHtml(p.current.join(' · '))}</div>`
    : '';
  return `<article class="live-run ${stateOf(run)}">
    <header>
      ${badge(run)}
      <div class="lr-title"><strong>${escapeHtml(run.workflow)}</strong> <span>${escapeHtml(run.title || '')}</span>
        <div class="run-meta">${escapeHtml(run.event)} · ${escapeHtml(run.branch || '')} ${run.sha ? `· ${escapeHtml(run.sha)}` : ''} ${run.actor ? `· ${escapeHtml(run.actor)}` : ''} · ${escapeHtml(new Date(run.createdAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }))} · ${elapsed(run.startedAt || run.createdAt, run.status === 'completed' ? run.updatedAt : null)}</div>
        ${current}
      </div>
      <div class="lr-actions">
        ${run.jobs ? `<span class="progress" title="${p.stepsDone}/${p.steps} pasos"><i style="width:${p.pct}%"></i></span><span class="run-meta">${p.jobsDone}/${p.jobs} jobs</span>` : ''}
        <button type="button" class="expand" data-toggle-run="${escapeHtml(run.id)}" aria-expanded="${isOpen}">${isOpen ? 'Ocultar' : 'Detalle'}</button>
        <a href="${escapeHtml(run.url)}" target="_blank" rel="noopener" class="btn small ghost">Actions</a>
      </div>
    </header>
    ${isOpen ? jobsHtml(run) : ''}
  </article>`;
}

function render() {
  const meta = data?.fetchedAt
    ? `actualizado ${new Date(data.fetchedAt).toLocaleTimeString('es')}${data.repo ? ` · ${data.repo}` : ''}`
    : '';
  $('live-meta').textContent = meta;
  const runs = data?.runs || [];
  const notice = error
    ? `<p class="notice ${data?.unsupported ? '' : 'error'}">${escapeHtml(error)}</p>`
    : '';
  $('live-runs').innerHTML =
    notice +
    (runs.length
      ? runs.map(runHtml).join('')
      : error
        ? ''
        : '<p class="run-meta">Sin ejecuciones recientes.</p>');
}

// ---------------------------------------------------------------- log

async function openLog(jobId, title) {
  $('log-card').classList.remove('hidden');
  $('log-title').textContent = `Log · ${title}`;
  $('log-view').innerHTML = '<p class="run-meta">Descargando log…</p>';
  $('log-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const res = await fetch(`api/live/log?repo=${repo}&job=${encodeURIComponent(jobId)}`);
    const text = await res.text();
    if (!res.ok) throw new Error(JSON.parse(text || '{}').error || `Error ${res.status}`);
    log = text;
  } catch (err) {
    log = null;
    $('log-view').innerHTML = `<p class="notice error">${escapeHtml(err.message)}</p>`;
    return;
  }
  renderLog();
}

function renderLog() {
  if (log === null) return;
  const lines = parseLog(log, { filter: $('log-filter').value, onlyProblems: $('log-problems').checked });
  const ts = $('log-ts').checked;
  $('log-view').classList.toggle('wrap', $('log-wrap').checked);
  const MAX = 5000;
  const shown = lines.slice(-MAX);
  $('log-view').innerHTML =
    (lines.length > MAX
      ? `<p class="run-meta">Se muestran las últimas ${MAX} de ${lines.length} líneas.</p>`
      : '') +
    `<pre><code>${shown
      .map(
        (l) =>
          `<span class="ll ${l.kind}"><span class="ln">${l.n}</span>${ts && l.ts ? `<span class="lts">${escapeHtml(l.ts.slice(11, 19))}</span>` : ''}${escapeHtml(l.text) || ' '}</span>`,
      )
      .join('')}</code></pre>` +
    (shown.length ? '' : '<p class="run-meta">Ninguna línea coincide.</p>');
  // Lleva el primer error a la vista dentro del log, sin mover la página.
  const first = $('log-view').querySelector('.ll.error, .ll.fail');
  if (first && !$('log-problems').checked) $('log-view').scrollTop = Math.max(0, first.offsetTop - 80);
}

// ---------------------------------------------------------------- API

export function initLive(context) {
  ctx = context;
  $('live-repo').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-repo]');
    if (!btn) return;
    repo = btn.dataset.repo;
    for (const b of $('live-repo').querySelectorAll('[data-repo]')) {
      b.setAttribute('aria-checked', String(b === btn));
    }
    data = null;
    $('live-runs').innerHTML = '<p class="run-meta">Cargando…</p>';
    load();
  });
  $('live-runs').addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle-run]');
    if (toggle) {
      const id = toggle.dataset.toggleRun;
      if (openRuns.has(id)) openRuns.delete(id);
      else openRuns.add(id);
      const run = data?.runs.find((r) => r.id === id);
      if (openRuns.has(id) && run && run.jobs === undefined) load(id);
      else render();
      return;
    }
    const loadRun = e.target.closest('[data-load-run]');
    if (loadRun) return load(loadRun.dataset.loadRun);
    const logBtn = e.target.closest('[data-log]');
    if (logBtn) openLog(logBtn.dataset.log, logBtn.dataset.title);
  });
  for (const id of ['log-filter', 'log-problems', 'log-ts', 'log-wrap'])
    $(id).addEventListener('input', renderLog);
  $('log-close').addEventListener('click', () => {
    $('log-card').classList.add('hidden');
    log = null;
  });
  // Primera lectura en segundo plano para el aviso "en vivo" del menú.
  if (ctx.mode === 'cloudflare') load();
}

export function setLiveActive(on) {
  const was = active;
  active = on;
  if (on && !was) load();
  if (!on) clearTimeout(timer);
}

export function refreshLive() {
  load();
}
