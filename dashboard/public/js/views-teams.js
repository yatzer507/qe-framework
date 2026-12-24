/**
 * Vistas por rol sobre los equipos:
 *  - Sprint (QE): el equipo activo, su sprint, su semáforo y lo que hay que atender.
 *  - Portafolio (liderazgo): todos los equipos visibles de un vistazo, el peor primero.
 *  - Métricas PDLC: los indicadores del equipo por fase del ciclo de vida del producto.
 */
import { escapeHtml } from './chart.js';
import { activeTeam, allowed, session } from './session.js';
import { PHASES, pdlcPhases, portfolio, snapshotFromQa, teamHealth } from './pdlc.js';
import { attentionItems, buildStories, groupAttention } from './qa-model.js';

const $ = (id) => document.getElementById(id);
const esc = escapeHtml;

const LIGHT = {
  verde: { cls: 'good', label: 'Verde' },
  amarillo: { cls: 'warn', label: 'Amarillo' },
  rojo: { cls: 'bad', label: 'Rojo' },
  'sin-dato': { cls: '', label: 'Sin datos' },
};
const STATUS_TONE = { ok: 'tone-good', warn: 'tone-warn', bad: 'tone-bad', na: '' };
const STATUS_TEXT = { ok: 'En meta', warn: 'Atención', bad: 'Fuera de meta', na: 'Sin dato' };

const lightTag = (light) => `<span class="tag ${LIGHT[light].cls}">${LIGHT[light].label}</span>`;

function kpiValue(k) {
  if (k.value === null) return 'Sin dato';
  const n = Number.isInteger(k.value) ? k.value : k.value.toFixed(1);
  return `${n}${k.unit}`;
}
const targetText = (k) => `Meta: ${k.dir === 'min' ? '≥' : '≤'} ${k.target}${k.unit}`;

function kpiCard(k) {
  return `<article class="kpi ${STATUS_TONE[k.status]}">
    <div class="label">${esc(k.label)}</div>
    <div class="value">${esc(kpiValue(k))}</div>
    <div class="sub">${esc(targetText(k))} · ${STATUS_TEXT[k.status]}</div>
    <div class="sub kpi-why">${esc(k.why)}</div>
    <div class="sub kpi-source">Fuente: ${esc(k.source)}</div>
  </article>`;
}

// ---------------------------------------------------------------- datos de cada equipo

const FILES = ['coverage', 'results', 'jira', 'history', 'release'];
const getJson = (url) =>
  fetch(url, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

/** Instantánea de un equipo: la de muestra del config, o la calculada desde sus reportes qa/*.json. */
async function snapshotOf(team, qaState) {
  if (team.snapshot) return team.snapshot;
  if (!team.testsRepo) return null;
  if (team.id === session.teamId && qaState?.coverage) {
    return snapshotFromQa({
      stories: qaState.stories,
      release: qaState.release,
      history: qaState.history,
      sprint: team.sprint,
    });
  }
  const [coverage, results, jira, history, release] = await Promise.all(
    FILES.map((f) => getJson(`qa/${f}.json?team=${encodeURIComponent(team.id)}`)),
  );
  if (!coverage) return null;
  return snapshotFromQa({
    stories: buildStories(coverage, results, jira),
    release,
    history: history || [],
    sprint: team.sprint,
  });
}

async function withSnapshots(qaState) {
  return Promise.all(session.teams.map(async (t) => ({ ...t, snapshot: await snapshotOf(t, qaState) })));
}

// ---------------------------------------------------------------- Portafolio (liderazgo)

export async function showPortfolio(qaState, goTo) {
  const el = $('pf-body');
  el.innerHTML = '<p class="run-meta">Cargando equipos…</p>';
  const p = portfolio(await withSnapshots(qaState));
  const t = p.totals;
  const kpi = (label, value, sub, tone = '') =>
    `<article class="kpi ${tone}"><div class="label">${label}</div><div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></article>`;
  const rows = p.rows
    .map((r) => {
      const k = r.kpis;
      const cell = (id) =>
        `<td class="num ${STATUS_TONE[k[id].status]}">${k[id].value === null ? '—' : esc(kpiValue(k[id]))}</td>`;
      const sprint = r.team.sprint?.nombre || '';
      return `<tr data-team="${esc(r.team.id)}" tabindex="0">
        <th scope="row"><button type="button" class="link-btn" data-team="${esc(r.team.id)}">${esc(r.team.name)}</button>${r.team.sample ? ' <span class="tag">muestra</span>' : ''}<div class="run-meta">${esc(sprint)}</div></th>
        <td>${lightTag(r.health.light)}</td>
        ${cell('tasa-paso')}${cell('cobertura-criterios')}${cell('riesgo-alto-auto')}${cell('bugs-criticos')}${cell('inestables')}${cell('escapados')}
        <td class="why">${
          r.health.reasons
            .slice(0, 2)
            .map((x) => esc(x.text))
            .join('; ') || '—'
        }</td>
      </tr>`;
    })
    .join('');
  el.innerHTML = `
    <section class="kpis" aria-label="Totales">
      ${kpi('Equipos', t.equipos, `${p.count.rojo} rojo · ${p.count.amarillo} amarillo · ${p.count.verde} verde`)}
      ${kpi('Tasa de paso (ponderada)', t.tasaPaso === null ? 'Sin dato' : `${t.tasaPaso} %`, `${t.casos} casos en ${t.historias} historias`, t.tasaPaso >= 95 ? 'tone-good' : t.tasaPaso >= 85 ? 'tone-warn' : 'tone-bad')}
      ${kpi('Bugs críticos y altos', t.bugsCriticosAltos, 'abiertos en todos los equipos', t.bugsCriticosAltos ? 'tone-bad' : 'tone-good')}
      ${kpi('Riesgo alto sin automatizar', t.riesgoAltoSinAutomatizar, 'historias de riesgo alto', t.riesgoAltoSinAutomatizar ? 'tone-warn' : 'tone-good')}
      ${kpi('Defectos escapados', t.escapados, 'a producción (con dato)', t.escapados ? 'tone-bad' : 'tone-good')}
    </section>
    <section class="card" aria-labelledby="pf-table-title">
      <div class="card-head"><h2 id="pf-table-title">Equipos, el que más atención necesita primero</h2>
        <span class="run-meta">Clic en un equipo para ver su sprint</span></div>
      <div class="table-wrap"><table class="mini-table pf-table"><thead><tr>
        <th scope="col">Equipo</th><th scope="col">Salud</th><th class="num" scope="col">Paso</th><th class="num" scope="col">Criterios</th>
        <th class="num" scope="col">Riesgo alto auto.</th><th class="num" scope="col">Bugs crít./altos</th><th class="num" scope="col">Inestables</th>
        <th class="num" scope="col">Escapados</th><th scope="col">Por qué</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${session.teams.some((x) => x.sample) ? '<p class="hint">Los equipos marcados «muestra» usan datos de ejemplo hasta tener su propio repositorio de pruebas (config/equipos.json).</p>' : ''}
    </section>`;
  el.onclick = (e) => {
    const target = e.target.closest('[data-team]');
    if (target) goTo(target.dataset.team);
  };
}

// ---------------------------------------------------------------- Sprint (QE)

export async function showSprint(qaState) {
  const el = $('sp-body');
  const team = activeTeam();
  if (!team) {
    el.innerHTML =
      '<p class="run-meta">No tienes equipos asignados. Pide acceso a quien administra el dashboard.</p>';
    return;
  }
  const snap = await snapshotOf(team, qaState);
  const health = teamHealth(snap);
  const sprint = team.sprint || {};
  const dates = sprint.inicio ? `${sprint.inicio} → ${sprint.fin}` : '';
  const reasons = health.reasons.length
    ? `<ul class="findings">${health.reasons.map((r) => `<li class="finding ${r.level === 'rojo' ? 'bad' : 'warn'}">${esc(r.text)}</li>`).join('')}</ul>`
    : '<p class="run-meta">Sin alertas: el equipo está dentro de metas.</p>';
  const stories = team.snapshot ? [] : qaState?.stories || [];
  const attention = groupAttention(attentionItems(stories)).slice(0, 8);
  const storyRows = stories
    .map((s) => {
      const st = s.stats;
      const tone = st.failed || st.bugs ? 'bad' : st.executed ? 'good' : 'warn';
      return `<tr><th scope="row">${esc(s.key)}</th><td>${esc(s.summary)}</td><td>${esc(s.risk?.level || '')}</td>
        <td class="num">${st.total}</td><td class="num">${st.passed}</td><td class="num">${st.failed}</td><td class="num">${st.bugs}</td>
        <td><span class="tag ${tone}">${st.failed || st.bugs ? 'Con problemas' : st.executed ? 'Al día' : 'Sin ejecutar'}</span></td></tr>`;
    })
    .join('');
  const kpis = pdlcPhases(snap)
    .flatMap((p) => p.kpis)
    .filter((k) => ['tasa-paso', 'cobertura-criterios', 'riesgo-alto-auto', 'bugs-criticos'].includes(k.id));
  el.innerHTML = `
    <section class="card" aria-labelledby="sp-head">
      <div class="card-head"><h2 id="sp-head">${esc(team.name)} · ${esc(sprint.nombre || 'Sprint')}</h2>
        <span class="run-meta">${esc(dates)} ${lightTag(health.light)}</span></div>
      ${reasons}
      ${team.sample ? '<p class="hint">Datos de muestra: este equipo aún no tiene repositorio de pruebas conectado.</p>' : ''}
    </section>
    <section class="kpis" aria-label="Indicadores del sprint">${kpis.map(kpiCard).join('')}</section>
    ${
      stories.length
        ? `<section class="card" aria-labelledby="sp-stories"><div class="card-head"><h2 id="sp-stories">Historias del sprint</h2>
            <span class="run-meta">${stories.length} historias</span></div>
          <div class="table-wrap"><table class="mini-table"><thead><tr><th scope="col">Historia</th><th scope="col">Resumen</th><th scope="col">Riesgo</th>
          <th class="num" scope="col">Casos</th><th class="num" scope="col">Pasan</th><th class="num" scope="col">Fallan</th><th class="num" scope="col">Bugs</th><th scope="col">Estado</th></tr></thead>
          <tbody>${storyRows}</tbody></table></div></section>
          <section class="card" aria-labelledby="sp-attn"><div class="card-head"><h2 id="sp-attn">Qué atender primero</h2></div>
          <ul class="findings">${attention.map((a) => `<li class="finding ${a.level}"><strong>${esc(a.key)}</strong> ${esc(a.texts.join('; '))}</li>`).join('') || '<li class="run-meta">Nada pendiente.</li>'}</ul></section>`
        : ''
    }
    ${allowed('lanzar.ejecucion') ? '<p><a class="btn primary" href="#lanzar">Ejecutar o generar pruebas</a></p>' : ''}`;
}

// ---------------------------------------------------------------- Métricas PDLC

export async function showPdlc(qaState) {
  const el = $('pdlc-body');
  const team = activeTeam();
  if (!team) {
    el.innerHTML = '<p class="run-meta">Sin equipo seleccionado.</p>';
    return;
  }
  const snap = await snapshotOf(team, qaState);
  const phases = pdlcPhases(snap);
  const health = teamHealth(snap);
  el.innerHTML = `
    <section class="card"><div class="card-head"><h2>${esc(team.name)}</h2><span class="run-meta">${lightTag(health.light)} ${health.coverage ?? 0} % de indicadores con dato</span></div>
      <p class="run-meta">Cada indicador nace de una pregunta de una fase del ciclo de vida del producto. «Sin dato» significa que la fuente aún no lo publica; no se rellena con ceros.</p>
      <ol class="pdlc-flow">${PHASES.map((p) => `<li><a href="#pdlc-${p.id}">${esc(p.label)}</a></li>`).join('')}</ol></section>
    ${phases
      .map(
        (p) => `<section class="card" id="pdlc-${p.id}" aria-labelledby="h-${p.id}">
          <div class="card-head"><h2 id="h-${p.id}">${esc(p.label)}</h2><span class="run-meta">${esc(p.question)}</span></div>
          <div class="kpis">${p.kpis.map(kpiCard).join('')}</div></section>`,
      )
      .join('')}`;
}
