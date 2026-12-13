/**
 * Gráficos pequeños en SVG/HTML sin librerías: líneas con cursor y tooltip, sparklines, barras segmentadas
 * y barras horizontales ordenadas. Los colores son variables CSS, así cambian solos con el tema claro/oscuro.
 */
import { escapeHtml } from './chart.js';

const NS = 'http://www.w3.org/2000/svg';

/** Mini línea de tendencia para una tarjeta KPI (valores de la más vieja a la más nueva). */
export function sparkline(values, color = 'var(--accent)', { min = null, max = null } = {}) {
  const v = values.filter((x) => typeof x === 'number');
  if (v.length < 2) return '';
  const lo = min ?? Math.min(...v);
  const hi = max ?? Math.max(...v);
  const span = hi - lo || 1;
  const w = 96;
  const h = 28;
  const pts = v.map(
    (x, i) =>
      `${((i / (v.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((x - lo) / span) * (h - 6)).toFixed(1)}`,
  );
  const last = pts.at(-1).split(',');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.5" fill="${color}"/></svg>`;
}

/**
 * Barra segmentada (una parte de un todo) con su leyenda y valores: [{ label, n, color }].
 * Los segmentos en 0 no se dibujan, pero siguen en la leyenda.
 */
export function segmentedBar(parts, { unit = '' } = {}) {
  const total = parts.reduce((n, p) => n + p.n, 0);
  if (!total) return '<p class="run-meta">Sin datos todavía.</p>';
  const segs = parts
    .filter((p) => p.n > 0)
    .map(
      (p) =>
        `<i style="flex:${p.n};background:${p.color}" title="${escapeHtml(p.label)}: ${p.n}${unit}"></i>`,
    )
    .join('');
  const legend = parts
    .map(
      (p) =>
        `<li><i class="swatch" style="background:${p.color}"></i><span>${escapeHtml(p.label)}</span><b>${p.n}${unit}</b><span class="run-meta">${Math.round((p.n / total) * 100)} %</span></li>`,
    )
    .join('');
  return `<div class="segbar" role="img" aria-label="${escapeHtml(parts.map((p) => `${p.label}: ${p.n}`).join(', '))}">${segs}</div><ul class="seg-legend">${legend}</ul>`;
}

/** Barras horizontales ordenadas: [{ label, n, color?, sub?, action? }]. `format` pinta el valor. */
export function rankBars(items, { format = (n) => String(n), max } = {}) {
  if (!items.length) return '<p class="run-meta">Sin datos todavía.</p>';
  const top = max ?? Math.max(1, ...items.map((i) => i.n));
  return `<ul class="hbars">${items
    .map(
      (i) =>
        `<li><span class="hb-label" title="${escapeHtml(i.title || i.label)}">${i.action ? `<button type="button" class="linkish" ${i.action}>${escapeHtml(i.label)}</button>` : escapeHtml(i.label)}${i.sub ? `<span class="run-meta"> ${escapeHtml(i.sub)}</span>` : ''}</span><span class="hb-track" aria-hidden="true"><i style="width:${Math.max(2, Math.round((i.n / top) * 100))}%;${i.color ? `background:${i.color}` : ''}"></i></span><span class="hb-n">${escapeHtml(format(i.n))}</span></li>`,
    )
    .join('')}</ul>`;
}

/** Filas con barra apilada por estado: [{ label, parts: [{ label, n, color }] }] (p. ej. resultados por navegador). */
export function stackedRows(rows) {
  if (!rows.length) return '<p class="run-meta">Sin datos todavía.</p>';
  const max = Math.max(1, ...rows.map((r) => r.parts.reduce((n, p) => n + p.n, 0)));
  return `<ul class="stack-rows">${rows
    .map((r) => {
      const total = r.parts.reduce((n, p) => n + p.n, 0);
      const segs = r.parts
        .filter((p) => p.n)
        .map(
          (p) => `<i style="flex:${p.n};background:${p.color}" title="${escapeHtml(p.label)}: ${p.n}"></i>`,
        )
        .join('');
      const detail = r.parts
        .filter((p) => p.n)
        .map((p) => `${p.n} ${p.label.toLowerCase()}`)
        .join(' · ');
      return `<li><span class="sr-label">${escapeHtml(r.label)}</span><span class="stack" style="width:${Math.max(6, (total / max) * 100)}%" aria-hidden="true">${segs}</span><span class="run-meta sr-detail">${escapeHtml(detail)}</span></li>`;
    })
    .join('')}</ul>`;
}

/**
 * Gráfico de líneas (0..max) con cuadrícula suave, punto final, cursor vertical y tooltip con todas las series.
 * points: [{ date, [key]: number|null }], series: [{ key, label, color }].
 */
export function lineChart(container, points, series, { max = 100, unit = ' %', height = 200 } = {}) {
  container.innerHTML = '';
  if (points.length < 2) {
    container.innerHTML =
      '<p class="run-meta">La tendencia aparece a partir de dos ejecuciones publicadas.</p>';
    return;
  }
  const W = Math.max(container.clientWidth || 520, 280);
  const H = height;
  const pad = { l: 34, r: 12, t: 10, b: 22 };
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / (points.length - 1);
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'line-chart');
  svg.setAttribute('role', 'img');
  const last = points.at(-1);
  svg.setAttribute(
    'aria-label',
    `Tendencia de ${points.length} ejecuciones. Última: ${series.map((s) => `${s.label} ${last[s.key] ?? 'sin dato'}${unit}`).join(', ')}`,
  );
  let html = '';
  for (const v of [0, max / 2, max]) {
    html += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'axis-line' : 'grid-line'}"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  const every = Math.ceil(points.length / Math.max(1, Math.floor((W - pad.l) / 80)));
  const sameDay = new Set(points.map((p) => String(p.date).slice(0, 10))).size === 1;
  points.forEach((p, i) => {
    if (i % every === 0 || i === points.length - 1) {
      const anchor = i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle';
      html += `<text x="${x(i)}" y="${H - 6}" text-anchor="${anchor}">${escapeHtml(sameDay ? shortTime(p.date) : shortDate(p.date))}</text>`;
    }
  });
  for (const s of series) {
    const pts = points.map((p, i) =>
      p[s.key] === null || p[s.key] === undefined ? null : [x(i), y(p[s.key])],
    );
    const d = pts.reduce(
      (acc, pt, i) =>
        pt ? `${acc}${acc && pts[i - 1] ? 'L' : 'M'}${pt[0].toFixed(1)},${pt[1].toFixed(1)}` : acc,
      '',
    );
    if (d)
      html += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const end = pts.findLast(Boolean);
    if (end)
      html += `<circle cx="${end[0]}" cy="${end[1]}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`;
  }
  html += `<line class="cursor hidden" y1="${pad.t}" y2="${H - pad.b}"/><g class="cursor-dots"></g>`;
  html += `<rect class="hit-area" x="${pad.l}" y="${pad.t}" width="${W - pad.l - pad.r}" height="${H - pad.t - pad.b}" fill="transparent"/>`;
  svg.innerHTML = html;
  container.appendChild(svg);

  const tip = document.createElement('div');
  tip.className = 'tooltip hidden';
  tip.setAttribute('role', 'tooltip');
  container.appendChild(tip);
  const legend = document.createElement('div');
  legend.className = 'legend';
  legend.innerHTML = series
    .map(
      (s) =>
        `<span><i class="swatch" style="background:${s.color}"></i>${escapeHtml(s.label)} <b>${last[s.key] ?? '—'}${last[s.key] === null || last[s.key] === undefined ? '' : unit}</b></span>`,
    )
    .join('');
  container.appendChild(legend);

  const cursor = svg.querySelector('.cursor');
  const dots = svg.querySelector('.cursor-dots');
  const show = (i) => {
    const p = points[i];
    cursor.classList.remove('hidden');
    cursor.setAttribute('x1', x(i));
    cursor.setAttribute('x2', x(i));
    dots.innerHTML = series
      .filter((s) => typeof p[s.key] === 'number')
      .map(
        (s) =>
          `<circle cx="${x(i)}" cy="${y(p[s.key])}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`,
      )
      .join('');
    tip.innerHTML =
      `<div class="tt-title">${escapeHtml(new Date(p.date).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }))}</div>` +
      series
        .map(
          (s) =>
            `<div class="tt-row"><span><i class="swatch" style="background:${s.color}"></i>${escapeHtml(s.label)}</span><b>${p[s.key] ?? '—'}${typeof p[s.key] === 'number' ? unit : ''}</b></div>`,
        )
        .join('');
    tip.classList.remove('hidden');
    const scale = svg.getBoundingClientRect().width / W;
    const left = x(i) * scale;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.max(4, Math.min(left - tw / 2, container.clientWidth - tw - 4))}px`;
    tip.style.top = '0px';
  };
  const hide = () => {
    cursor.classList.add('hidden');
    dots.innerHTML = '';
    tip.classList.add('hidden');
  };
  const nearest = (clientX) => {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    return Math.max(
      0,
      Math.min(points.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (points.length - 1))),
    );
  };
  svg.addEventListener('pointermove', (e) => show(nearest(e.clientX)));
  svg.addEventListener('pointerleave', hide);
  // Teclado: flechas recorren las ejecuciones
  svg.setAttribute('tabindex', '0');
  let idx = points.length - 1;
  svg.addEventListener('focus', () => show(idx));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    idx = Math.max(0, Math.min(points.length - 1, idx + (e.key === 'ArrowRight' ? 1 : -1)));
    show(idx);
  });
}

function shortTime(iso) {
  return iso ? new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : '';
}

function shortDate(iso) {
  return iso ? new Date(iso).toLocaleDateString('es', { day: '2-digit', month: 'short' }) : '';
}
