/**
 * Barras apiladas (SVG a mano, sin librerías): una columna por ejecución con
 * pasadas / inestables / fallidas / omitidas. Tooltip al pasar el mouse o con el teclado.
 */

export const SERIES = [
  { key: 'passed', label: 'Pasadas', color: 'var(--good)' },
  { key: 'flaky', label: 'Inestables', color: 'var(--warning)' },
  { key: 'failed', label: 'Fallidas', color: 'var(--critical)' },
  { key: 'skipped', label: 'Omitidas', color: 'var(--neutral)' },
];

const NS = 'http://www.w3.org/2000/svg';
const H = 240;
const PAD = { top: 12, right: 8, bottom: 26, left: 36 };
const GAP = 2;

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => v / s <= 4) || 10 * pow;
  return Math.ceil(v / step) * step;
}

/** Barra con solo las esquinas superiores redondeadas. */
function topRounded(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function renderLegend(container) {
  container.innerHTML = SERIES.map(
    (s) => `<span><i class="swatch" style="background:${s.color}"></i>${s.label}</span>`,
  ).join('');
}

/**
 * @param container elemento donde va el SVG
 * @param tooltip elemento del tooltip (posicionado dentro de la tarjeta)
 * @param runs ejecuciones terminadas, de la más vieja a la más nueva
 * @param describe (run) => { title, subtitle }
 * @param onSelect (run) => void  al hacer clic en una columna
 */
export function renderChart(container, tooltip, runs, describe, onSelect) {
  container.innerHTML = '';
  if (!runs.length) {
    container.innerHTML = '<p class="empty">Todavía no hay ejecuciones terminadas para graficar.</p>';
    return;
  }
  const W = Math.max(container.clientWidth, 320);
  const svg = el(
    'svg',
    { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Resultados por ejecución' },
    container,
  );
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const max = niceMax(Math.max(...runs.map((r) => r.totals?.total || 0), 1));
  const y = (v) => PAD.top + plotH - (v / max) * plotH;

  const grid = el('g', { class: 'grid' }, svg);
  for (let i = 1; i <= 4; i++) {
    const v = (max / 4) * i;
    el('line', { x1: PAD.left, x2: W - PAD.right, y1: y(v), y2: y(v) }, grid);
    const t = el('text', { x: PAD.left - 6, y: y(v) + 4, 'text-anchor': 'end' }, svg);
    t.textContent = Number.isInteger(v) ? v : v.toFixed(1);
  }
  el('line', { class: 'baseline', x1: PAD.left, x2: W - PAD.right, y1: y(0), y2: y(0) }, svg);
  el('text', { x: PAD.left - 6, y: y(0) + 4, 'text-anchor': 'end' }, svg).textContent = '0';

  const slot = plotW / runs.length;
  const barW = Math.max(4, Math.min(28, slot * 0.6));
  const sameDay = new Set(runs.map((r) => String(r.finishedAt || r.startedAt).slice(0, 10))).size === 1;
  const labelEvery = Math.ceil(runs.length / Math.max(1, Math.floor(plotW / 70)));

  runs.forEach((run, i) => {
    const cx = PAD.left + slot * i + slot / 2;
    const col = el('g', { class: 'col', tabindex: 0, role: 'button' }, svg);
    const info = describe(run);
    col.setAttribute(
      'aria-label',
      `${info.title}, ${info.subtitle}. ${SERIES.map((s) => `${s.label}: ${run.totals?.[s.key] || 0}`).join(', ')}`,
    );
    el('rect', { class: 'hit', x: cx - slot / 2, y: PAD.top, width: slot, height: plotH, rx: 4 }, col);

    const segs = SERIES.map((s) => ({ ...s, v: run.totals?.[s.key] || 0 })).filter((s) => s.v > 0);
    let acc = 0;
    segs.forEach((s, idx) => {
      const y0 = y(acc);
      const y1 = y(acc + s.v);
      acc += s.v;
      const isTop = idx === segs.length - 1;
      const h = Math.max(1, y0 - y1 - (isTop ? 0 : GAP));
      const yy = isTop ? y1 : y1 + GAP;
      if (isTop) el('path', { d: topRounded(cx - barW / 2, yy, barW, h, 4), fill: s.color }, col);
      else el('rect', { x: cx - barW / 2, y: yy, width: barW, height: h, fill: s.color }, col);
    });

    if (i % labelEvery === 0 || i === runs.length - 1) {
      const t = el('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, svg);
      const iso = run.finishedAt || run.startedAt;
      t.textContent =
        sameDay && iso
          ? new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
          : shortDate(iso);
    }

    const show = () => {
      tooltip.innerHTML =
        `<div class="tt-title">${escapeHtml(info.title)}</div>` +
        `<div class="run-meta">${escapeHtml(info.subtitle)}</div>` +
        SERIES.map(
          (s) =>
            `<div class="tt-row"><span><i class="swatch" style="background:${s.color}"></i>${s.label}</span><b>${run.totals?.[s.key] || 0}</b></div>`,
        ).join('');
      tooltip.classList.remove('hidden');
      const card = container.closest('.card').getBoundingClientRect();
      const box = col.getBoundingClientRect();
      const tw = tooltip.offsetWidth;
      let left = box.left - card.left + box.width / 2 - tw / 2;
      left = Math.max(8, Math.min(left, card.width - tw - 8));
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${container.offsetTop + Math.max(0, y(run.totals?.total || 0) - tooltip.offsetHeight - 8)}px`;
    };
    const hide = () => tooltip.classList.add('hidden');
    col.addEventListener('mouseenter', show);
    col.addEventListener('focus', show);
    col.addEventListener('mouseleave', hide);
    col.addEventListener('blur', hide);
    col.addEventListener('click', () => onSelect(run));
    col.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect(run);
      }
    });
  });
}

function shortDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('es', { day: '2-digit', month: 'short' });
}

export function escapeHtml(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
