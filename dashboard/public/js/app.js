import {
  SUITES,
  BROWSERS,
  ENVIRONMENTS,
  K6_SCENARIOS,
  findSuite,
  describeRun,
  normalizeRequest,
} from './catalog.js';
import { detectBackend, createLocalSource } from './source-local.js';
import { createCloudflareSource, getKey, setKey } from './source-cloudflare.js';
import { renderChart, renderLegend, escapeHtml, SERIES } from './chart.js';
import { initQa, refreshQa, qaState } from './qa.js';
import { initTheme, onThemeChange } from './theme.js';
import { initExplorer, refreshExplorer, openScenario } from './explorer.js';
import { initLive, setLiveActive, refreshLive } from './live.js';
import { showFlow } from './flow.js';
import { allowed, initSession, session, setTeam } from './session.js';
import { showPortfolio, showSprint, showPdlc } from './views-teams.js';
import { showAdmin } from './admin.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 15_000;
const CHART_MAX = 30;

const STATUS = {
  passed: { label: 'Pasó', icon: '✓' },
  failed: { label: 'Falló', icon: '✕' },
  error: { label: 'Error', icon: '!' },
  running: { label: 'En curso', icon: '•' },
  cancelled: { label: 'Cancelada', icon: '–' },
  empty: { label: 'Sin pruebas', icon: '–' },
};

let source;
let runs = [];
let expanded = new Set();
let stopFollowing = null;
let pollTimer = null;

// ---------------------------------------------------------------- arranque

async function init() {
  await initSession();
  const backend = await detectBackend();
  if (!backend) {
    $('mode-badge').textContent = 'Sin servidor';
    showMessage(
      'Esta página necesita su servidor: «npm run dashboard» en tu máquina o el Worker de Cloudflare. Ver dashboard/README.md.',
      true,
    );
    return;
  }
  source = backend.mode === 'local' ? await createLocalSource(backend) : createCloudflareSource(backend);
  $('mode-badge').textContent = source.label;
  $('mode-badge').title =
    source.mode === 'local'
      ? 'Las pruebas corren en esta máquina con el servidor del dashboard'
      : 'Las pruebas corren en GitHub Actions; esta página lee los resultados publicados';

  fillForm();
  fillFilters();
  renderLegend($('legend'));
  bindEvents();
  if (source.needsKey) updateKeyButton();

  bindViews();
  await refresh();
  if (source.running) followRun(source.running);
  window.addEventListener('resize', debounce(renderChartArea, 150));
  onThemeChange(renderChartArea);
  onThemeChange(() => {
    if (current === 'flujo') showFlow(flowElements());
  });
}

function fillForm() {
  const opt = (v, l) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`;
  $('f-suite').innerHTML = SUITES.map((s) => opt(s.id, s.label)).join('');
  $('f-browser').innerHTML = BROWSERS.map((b) => opt(b.id, b.label)).join('');
  $('f-env').innerHTML = ENVIRONMENTS.map((e) => opt(e, e)).join('');
  $('f-k6').innerHTML = K6_SCENARIOS.map((s) => opt(s.id, s.label + (s.heavy ? ' (pesado)' : ''))).join('');

  // Recordar la última selección
  const saved = JSON.parse(localStorage.getItem('qe-dashboard.form') || '{}');
  for (const [k, v] of Object.entries(saved)) {
    const input = $('run-form').elements[k];
    if (input && v !== undefined) input.value = v;
  }
  if (!$('f-suite').value) $('f-suite').value = 'smoke';
  syncFormVisibility();
}

function fillFilters() {
  $('flt-suite').innerHTML += SUITES.map(
    (s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`,
  ).join('');
  $('flt-env').innerHTML += ENVIRONMENTS.map((e) => `<option value="${e}">${e}</option>`).join('');
}

function syncFormVisibility() {
  const suite = findSuite($('f-suite').value);
  const show = { browser: !!suite.usesBrowser, k6: suite.type === 'k6', grep: suite.type !== 'k6' };
  document.querySelectorAll('[data-show]').forEach((node) => {
    node.classList.toggle('hidden', !show[node.dataset.show]);
  });
  const scenario = K6_SCENARIOS.find((s) => s.id === $('f-k6').value);
  let hint = '';
  if (suite.type === 'k6') {
    hint =
      source?.mode === 'local' && !source.k6Available
        ? 'k6 no está instalado en esta máquina: instálalo desde https://grafana.com/docs/k6/latest/set-up/install-k6/ para correr pruebas de rendimiento.'
        : scenario?.heavy
          ? 'Los escenarios pesados se bloquean contra la API pública de demostración: indica la URL de tu propia API.'
          : 'Smoke: 1 usuario durante 30 segundos, seguro contra la API de demostración.';
  } else if (source?.mode === 'cloudflare') {
    hint = 'La ejecución corre en GitHub Actions y tarda unos minutos en aparecer con resultados.';
  }
  $('form-hint').textContent = hint;
}

function bindEvents() {
  $('f-suite').addEventListener('change', syncFormVisibility);
  $('f-k6').addEventListener('change', syncFormVisibility);
  $('run-form').addEventListener('submit', onSubmit);
  $('refresh-btn').addEventListener('click', () => refresh());
  ['flt-suite', 'flt-env', 'flt-range'].forEach((id) => $(id).addEventListener('change', render));
  $('cancel-btn').addEventListener('click', onCancel);
  $('close-console-btn').addEventListener('click', () => $('console').classList.add('hidden'));
  $('history-body').addEventListener('click', onTableClick);

  $('key-btn').addEventListener('click', openKeyDialog);
  $('key-cancel').addEventListener('click', () => $('key-dialog').close());
  $('key-clear').addEventListener('click', () => {
    setKey('');
    updateKeyButton();
    $('key-dialog').close();
  });
  // method="dialog": el formulario cierra el diálogo solo; aquí se guarda la clave
  $('key-dialog')
    .querySelector('form')
    .addEventListener('submit', () => {
      if ($('key-input').value.trim()) setKey($('key-input').value);
      $('key-input').value = '';
      updateKeyButton();
    });
}

// ---------------------------------------------------------------- vistas (menú lateral)

const VIEWS = {
  sprint: 'Sprint del equipo',
  pdlc: 'Métricas por fase del producto (PDLC)',
  portafolio: 'Vista de líderes: todos los equipos',
  usuarios: 'Usuarios y permisos',
  resumen: 'Resumen de calidad',
  historias: 'Historias de Jira',
  casos: 'Casos de prueba y código',
  ejecuciones: 'Ejecuciones',
  diseno: 'Diseño y riesgo',
  flujo: 'Flujo del agente de QA',
  lanzar: 'Ejecutar o generar',
  framework: 'Framework base',
};
/** Enlaces viejos (#qa) siguen funcionando. */
const ALIASES = { qa: 'historias' };

let qaReady = null;
let explorerReady = false;
let current = null;

function ensureQa() {
  qaReady ??= initQa({
    getKey,
    openKeyDialog,
    needsKey: () => !!source.needsKey,
    openScenario: goToScenario,
  });
  return qaReady;
}

/** Abre un escenario en el explorador de casos (desde Historias, Resumen o Ejecuciones). */
async function goToScenario(storyKey, name, tab) {
  location.hash = 'casos';
  await selectView('casos');
  openScenario(storyKey, name, tab);
}

/** Vista de inicio según el rol: liderazgo ve el portafolio; QE, su sprint; el resto, el resumen. */
function defaultView() {
  if (allowed('ver.portafolio') && !allowed('lanzar.ejecucion')) return 'portafolio';
  return allowed('lanzar.ejecucion') && session.authOn ? 'sprint' : 'resumen';
}

/** Permiso que pide cada vista (la que no está aquí es de lectura general). */
const VIEW_PERM = {
  casos: 'ver.codigo',
  lanzar: 'lanzar.ejecucion',
  portafolio: 'ver.portafolio',
  usuarios: 'gestionar.usuarios',
};

async function selectView(raw) {
  const wanted = VIEWS[ALIASES[raw] || raw] ? ALIASES[raw] || raw : 'resumen';
  const name = !VIEW_PERM[wanted] || allowed(VIEW_PERM[wanted]) ? wanted : 'resumen';
  current = name;
  for (const view of Object.keys(VIEWS)) {
    $(`view-${view}`).classList.toggle('hidden', view !== name);
  }
  for (const link of document.querySelectorAll('.nav-item')) {
    if (link.dataset.view === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('view-title').textContent = VIEWS[name];
  document.title = `${VIEWS[name]} · QE Dashboard`;
  closeMenu();
  // El aviso "sin datos" y el repo de pruebas solo aplican a las vistas de calidad.
  const isQa = !['framework', 'usuarios', 'portafolio'].includes(name);
  $('qa-repo').classList.toggle('hidden', !isQa);
  if (!isQa) $('qa-empty').classList.add('hidden');
  setLiveActive(name === 'ejecuciones');
  if (isQa) await ensureQa();
  if (name === 'casos' && !explorerReady) {
    explorerReady = true;
    await initExplorer({ getState: qaState, mode: source.mode });
  }
  if (name === 'framework') renderChartArea();
  if (name === 'flujo') await showFlow(flowElements());
  if (name === 'sprint') await showSprint(qaState());
  if (name === 'pdlc') await showPdlc(qaState());
  if (name === 'portafolio') {
    await showPortfolio(qaState(), (teamId) => {
      setTeam(teamId);
      location.hash = 'sprint';
      location.reload();
    });
  }
  if (name === 'usuarios') await showAdmin();
}

function flowElements() {
  return { frame: $('flow-frame'), empty: $('flow-empty'), open: $('flow-open') };
}

function closeMenu() {
  document.body.classList.remove('menu-open');
  $('menu-btn').setAttribute('aria-expanded', 'false');
}

function bindViews() {
  initTheme();
  initLive({ mode: source.mode, onScenario: goToScenario });
  window.addEventListener('hashchange', () => selectView(location.hash.slice(1)));
  $('menu-btn').addEventListener('click', () => {
    const open = !document.body.classList.contains('menu-open');
    document.body.classList.toggle('menu-open', open);
    $('menu-btn').setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
  });
  // Clic fuera del menú (en el fondo oscurecido) lo cierra en pantallas chicas.
  document.addEventListener('click', (e) => {
    if (document.body.classList.contains('menu-open') && !e.target.closest('#sidebar, #menu-btn'))
      closeMenu();
  });
  $('refresh-btn').addEventListener('click', async () => {
    if (!qaReady) return;
    await refreshQa();
    if (explorerReady) refreshExplorer();
    if (current === 'ejecuciones') refreshLive();
  });
  selectView(location.hash.slice(1) || defaultView());
}

// ---------------------------------------------------------------- acciones

async function onSubmit(e) {
  e.preventDefault();
  const form = Object.fromEntries(new FormData($('run-form')));
  localStorage.setItem('qe-dashboard.form', JSON.stringify(form));
  let req;
  try {
    req = normalizeRequest(form);
    const scenario = K6_SCENARIOS.find((s) => s.id === req.k6Scenario);
    if (req.suite === 'k6' && scenario?.heavy && !req.apiBaseUrl) {
      throw new Error(
        'Indica la URL de tu API: los escenarios pesados no se corren contra la API de demostración.',
      );
    }
  } catch (err) {
    return showMessage(err.message, true);
  }
  if (!source.canRun) {
    return showMessage('El Worker no tiene configurado el token de GitHub (secret GITHUB_TOKEN).', true);
  }
  if (source.needsKey && !getKey()) {
    openKeyDialog();
    return showMessage('Escribe la clave del dashboard para lanzar ejecuciones.', true);
  }

  $('run-btn').disabled = true;
  try {
    const run = await source.startRun(req);
    if (source.mode === 'local') {
      showMessage('');
      followRun(run.id);
    } else {
      showMessage(
        `Ejecución enviada a GitHub Actions. <a href="${escapeHtml(run.links.actions)}" target="_blank" rel="noopener">Ver en Actions</a>. Los resultados aparecen aquí al terminar.`,
        false,
        true,
      );
      runs = [run, ...runs.filter((r) => r.id !== run.id)];
      render();
      schedulePoll(true);
    }
    await refresh();
  } catch (err) {
    if (err.status === 401) {
      setKey('');
      updateKeyButton();
      openKeyDialog();
    }
    showMessage(err.message, true);
  } finally {
    $('run-btn').disabled = source.mode === 'local' && !!stopFollowing;
  }
}

function followRun(id) {
  stopFollowing?.();
  const pre = $('console-log');
  pre.textContent = '';
  $('console').classList.remove('hidden');
  $('cancel-btn').classList.remove('hidden');
  $('console-title').textContent = 'Ejecución en curso';
  $('run-btn').disabled = true;
  stopFollowing = source.follow(id, {
    onLog(text) {
      const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
      pre.textContent += text;
      if (atBottom) pre.scrollTop = pre.scrollHeight;
    },
    async onEnd(run) {
      stopFollowing = null;
      $('run-btn').disabled = false;
      $('cancel-btn').classList.add('hidden');
      $('console-title').textContent = run
        ? `Terminó: ${STATUS[run.status]?.label || run.status}`
        : 'Conexión cerrada';
      if (run) expanded.add(run.id);
      await refresh();
    },
  });
}

async function onCancel() {
  const running = runs.find((r) => r.status === 'running');
  if (!running) return;
  try {
    await source.cancel(running.id);
  } catch (err) {
    showMessage(err.message, true);
  }
}

async function onTableClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = btn.dataset.id;
  if (btn.dataset.action === 'toggle') {
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    renderTable();
  } else if (btn.dataset.action === 'log') {
    followRun(id);
    $('console').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } else if (btn.dataset.action === 'delete') {
    const run = runs.find((r) => r.id === id);
    if (!window.confirm(`¿Borrar la ejecución "${describeRun(run)}" y sus reportes?`)) return;
    try {
      await source.remove(id);
      await refresh();
    } catch (err) {
      showMessage(err.message, true);
    }
  }
}

function showMessage(text, isError = false, html = false) {
  const box = $('form-msg');
  box.classList.toggle('hidden', !text);
  box.classList.toggle('error', isError);
  if (html) box.innerHTML = text;
  else box.textContent = text;
}

function openKeyDialog() {
  $('key-input').value = '';
  $('key-clear').classList.toggle('hidden', !getKey());
  $('key-dialog').showModal();
}

function updateKeyButton() {
  const btn = $('key-btn');
  btn.classList.remove('hidden');
  btn.textContent = getKey() ? 'Clave guardada' : 'Escribir clave';
}

// ---------------------------------------------------------------- datos

async function refresh() {
  try {
    runs = await source.getRuns();
  } catch (err) {
    showMessage(`No se pudo leer el historial: ${err.message}`, true);
  }
  render();
  schedulePoll(runs.some((r) => r.status === 'running'));
}

function schedulePoll(active) {
  clearTimeout(pollTimer);
  // En modo local el log en vivo ya avisa; en Cloudflare se consulta cada 15 s mientras haya algo en curso
  if (active && source.mode === 'cloudflare') pollTimer = setTimeout(refresh, POLL_MS);
}

function filtered() {
  const suite = $('flt-suite').value;
  const env = $('flt-env').value;
  const days = Number($('flt-range').value);
  const since = days ? Date.now() - days * 86_400_000 : 0;
  return runs.filter(
    (r) =>
      (!suite || r.suite === suite) &&
      (!env || r.env === env) &&
      (r.status === 'running' || Date.parse(r.finishedAt || r.startedAt) >= since),
  );
}

// ---------------------------------------------------------------- render

function render() {
  renderKpis();
  renderChartArea();
  renderTable();
}

function renderKpis() {
  const done = filtered().filter((r) => r.status !== 'running');
  const last = done[0];
  const okRuns = done.filter((r) => r.status === 'passed').length;
  const durations = done.map((r) => r.durationMs).filter(Boolean);
  const avg = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
  const flaky = done.reduce((n, r) => n + (r.totals?.flaky || 0), 0);
  const tests = done.reduce((n, r) => n + (r.totals?.total || 0), 0);

  const tiles = [
    {
      label: 'Ejecuciones exitosas',
      value: done.length ? `${Math.round((okRuns / done.length) * 100)}%` : '—',
      sub: `${okRuns} de ${done.length} ejecuciones`,
    },
    {
      label: 'Última ejecución',
      value: last ? (STATUS[last.status]?.label ?? last.status) : '—',
      sub: last ? `${describeRun(last)} · ${relTime(last.finishedAt)}` : 'Sin ejecuciones',
    },
    { label: 'Duración media', value: avg ? fmtDuration(avg) : '—', sub: 'por ejecución' },
    { label: 'Pruebas inestables', value: String(flaky), sub: `en ${tests} pruebas ejecutadas` },
  ];
  $('kpis').innerHTML = tiles
    .map(
      (t) =>
        `<div class="kpi"><div class="label">${escapeHtml(t.label)}</div><div class="value">${escapeHtml(t.value)}</div><div class="sub">${escapeHtml(t.sub)}</div></div>`,
    )
    .join('');
}

function renderChartArea() {
  const done = filtered()
    .filter((r) => r.status !== 'running' && r.totals)
    .slice(0, CHART_MAX)
    .reverse();
  renderChart(
    $('chart'),
    $('tooltip'),
    done,
    (r) => ({
      title: describeRun(r),
      subtitle: `${STATUS[r.status]?.label || r.status} · ${fmtDate(r.finishedAt)}`,
    }),
    (r) => {
      expanded.add(r.id);
      renderTable();
      document
        .querySelector(`[data-row="${CSS.escape(r.id)}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  );
}

function statusBadge(status) {
  const s = STATUS[status] || { label: status, icon: '?' };
  return `<span class="status ${escapeHtml(status)}"><span class="dot" aria-hidden="true">${s.icon}</span>${escapeHtml(s.label)}</span>`;
}

function counts(t) {
  if (!t) return '<span class="run-meta">—</span>';
  return `<span class="counts">${SERIES.filter((s) => t[s.key] > 0 || s.key === 'passed')
    .map(
      (s) =>
        `<span title="${s.label}"><i class="swatch" style="background:${s.color}"></i>${t[s.key]} <span class="run-meta">${s.label.toLowerCase()}</span></span>`,
    )
    .join('')}</span>`;
}

function links(run) {
  const L = run.links || {};
  const a = (href, label) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${label}</a>`;
  const items = [];
  if (L.html) items.push(a(L.html, 'Playwright'));
  if (L.allure) items.push(a(L.allure, 'Allure'));
  if (L.k6) items.push(a(L.k6, 'k6'));
  if (L.actions) items.push(a(L.actions, 'Actions'));
  if (source.liveLog && run.source === 'local') {
    items.push(
      `<button type="button" class="expand" data-action="log" data-id="${escapeHtml(run.id)}">Log</button>`,
    );
  }
  if (source.canDelete && run.status !== 'running') {
    items.push(
      `<button type="button" class="expand" data-action="delete" data-id="${escapeHtml(run.id)}">Borrar</button>`,
    );
  }
  return `<span class="links">${items.join('') || '<span class="run-meta">—</span>'}</span>`;
}

function renderTable() {
  const list = filtered();
  $('history-empty').classList.toggle('hidden', list.length > 0);
  $('history-empty').textContent = runs.length
    ? 'Ninguna ejecución coincide con los filtros.'
    : source.mode === 'cloudflare'
      ? 'Todavía no hay ejecuciones publicadas. Lanza la primera con el formulario de arriba.'
      : 'Todavía no hay ejecuciones. Elige una suite y pulsa «Ejecutar pruebas».';

  $('history-body').innerHTML = list
    .map((run) => {
      const id = escapeHtml(run.id);
      const hasDetail = run.failures?.length || run.projects || run.k6 || run.message || run.errors?.length;
      const open = expanded.has(run.id);
      const row = `<tr data-row="${id}">
        <td>${statusBadge(run.status)}</td>
        <td><div class="run-title">${escapeHtml(describeRun(run))}</div>
          <div class="run-meta">${escapeHtml([run.actor, run.sha].filter(Boolean).join(' · '))}
          ${hasDetail ? `<button type="button" class="expand" data-action="toggle" data-id="${id}" aria-expanded="${open}">${open ? 'Ocultar detalle' : 'Ver detalle'}</button>` : ''}</div></td>
        <td class="when" title="${escapeHtml(fmtDate(run.startedAt))}">${escapeHtml(relTime(run.finishedAt || run.startedAt))}</td>
        <td class="num">${run.durationMs ? fmtDuration(run.durationMs) : '—'}</td>
        <td>${run.status === 'running' ? `<span class="run-meta">${escapeHtml(run.message || 'Ejecutándose…')}</span>` : counts(run.totals)}</td>
        <td>${links(run)}</td>
      </tr>`;
      return open && hasDetail ? row + `<tr class="detail"><td colspan="6">${detail(run)}</td></tr>` : row;
    })
    .join('');
}

function detail(run) {
  const parts = [];
  if (run.message) parts.push(`<p class="notice">${escapeHtml(run.message)}</p>`);
  if (run.k6) {
    const k = run.k6;
    const pct = (v) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(2)}%`);
    parts.push(`<div><h3>Métricas k6 (${escapeHtml(k.scenario)})</h3><table class="mini-table"><tbody>
      <tr><th>Peticiones</th><td class="num">${k.requests ?? '—'}</td><th>Peticiones/s</th><td class="num">${k.rps ?? '—'}</td></tr>
      <tr><th>p95</th><td class="num">${k.p95 ?? '—'} ms</td><th>Media</th><td class="num">${k.avg ?? '—'} ms</td></tr>
      <tr><th>Errores HTTP</th><td class="num">${pct(k.errorRate)}</td><th>Checks OK</th><td class="num">${pct(k.checksRate)}</td></tr>
      </tbody></table></div>`);
    if (k.thresholds?.length) {
      parts.push(
        `<div><h3>Umbrales</h3><table class="mini-table"><tbody>${k.thresholds
          .map(
            (t) =>
              `<tr><td>${statusBadge(t.ok ? 'passed' : 'failed')}</td><td>${escapeHtml(t.metric)}</td><td><code>${escapeHtml(t.expr)}</code></td></tr>`,
          )
          .join('')}</tbody></table></div>`,
      );
    }
  }
  if (run.projects && Object.keys(run.projects).length) {
    parts.push(`<div><h3>Por proyecto</h3><table class="mini-table"><thead><tr><th>Proyecto</th>${SERIES.map((s) => `<th class="num">${s.label}</th>`).join('')}</tr></thead><tbody>
      ${Object.entries(run.projects)
        .map(
          ([name, c]) =>
            `<tr><td>${escapeHtml(name)}</td>${SERIES.map((s) => `<td class="num">${c[s.key] || 0}</td>`).join('')}</tr>`,
        )
        .join('')}</tbody></table></div>`);
  }
  if (run.errors?.length) {
    parts.push(
      `<div><h3>Errores de la ejecución</h3>${run.errors.map((e) => `<div class="failure"><pre>${escapeHtml(e)}</pre></div>`).join('')}</div>`,
    );
  }
  if (run.failures?.length && !run.k6) {
    parts.push(
      `<div><h3>Pruebas fallidas (${run.failures.length})</h3>${run.failures
        .map(
          (f) => `<div class="failure"><div class="f-title">${escapeHtml(f.title)}</div>
          <div class="f-meta">${escapeHtml(f.project)} · ${escapeHtml(f.file)}</div>
          ${f.error ? `<pre>${escapeHtml(f.error)}</pre>` : ''}</div>`,
        )
        .join('')}</div>`,
    );
  }
  return `<div class="detail-grid">${parts.join('')}</div>`;
}

// ---------------------------------------------------------------- formato

function fmtDuration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function fmtDate(iso) {
  return iso ? new Date(iso).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

function relTime(iso) {
  if (!iso) return '';
  const diff = (Date.now() - Date.parse(iso)) / 1000;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  if (diff < 60) return 'hace un momento';
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86_400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (diff < 7 * 86_400) return rtf.format(-Math.round(diff / 86_400), 'day');
  return new Date(iso).toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

init();
