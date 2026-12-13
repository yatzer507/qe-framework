/**
 * Convierte los reportes crudos (JSON de Playwright y resumen JSON de k6) en el resumen
 * compacto que guarda el historial del dashboard.
 */
import fs from 'node:fs';

const MAX_FAILURES = 50;
const MAX_ERROR_CHARS = 1500;

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
export const stripAnsi = (s) => String(s ?? '').replace(ANSI, '');

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Resumen de un reporte JSON de Playwright (reporter 'json'). */
export function summarizePlaywright(report) {
  if (!report) return null;
  const totals = { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 };
  const projects = {};
  const failures = [];

  // eslint-disable-next-line complexity -- deuda técnica registrada en docs/CALIDAD.md (dividir en handlers por ruta)
  const visit = (suite, path) => {
    const here =
      suite.title && !suite.title.endsWith('.ts') && !suite.title.endsWith('.js')
        ? [...path, suite.title]
        : path;
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const key = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' }[
          test.status
        ];
        if (!key) continue;
        const project = test.projectName || 'default';
        projects[project] ??= { passed: 0, failed: 0, flaky: 0, skipped: 0 };
        projects[project][key] += 1;
        totals[key] += 1;
        totals.total += 1;
        if (key === 'failed' && failures.length < MAX_FAILURES) {
          const last = (test.results || []).at(-1) || {};
          const err = last.error || (last.errors || [])[0] || {};
          failures.push({
            title: [...here, spec.title].join(' › '),
            file: `${spec.file}:${spec.line}`,
            project,
            error: stripAnsi(err.message || err.value || '').slice(0, MAX_ERROR_CHARS),
          });
        }
      }
    }
    for (const child of suite.suites || []) visit(child, here);
  };
  for (const suite of report.suites || []) visit(suite, []);

  const runErrors = (report.errors || []).map((e) => stripAnsi(e.message || '').slice(0, MAX_ERROR_CHARS));
  return {
    totals,
    projects,
    failures,
    errors: runErrors,
    durationMs: Math.round(report.stats?.duration || 0),
    status: totals.failed > 0 || runErrors.length > 0 ? 'failed' : totals.total === 0 ? 'empty' : 'passed',
  };
}

/** Resumen del JSON que escribe handleSummary de k6 (k6/lib/report.js). */
export function summarizeK6(data, scenario) {
  if (!data || !data.metrics) return null;
  const m = data.metrics;
  const v = (name, key) => m[name]?.values?.[key] ?? m[name]?.[key] ?? null;
  const thresholds = [];
  for (const [metric, def] of Object.entries(m)) {
    for (const [expr, res] of Object.entries(def.thresholds || {})) {
      thresholds.push({ metric, expr, ok: !!res.ok });
    }
  }
  const failedThresholds = thresholds.filter((t) => !t.ok);
  const checksRate = v('checks', 'rate');
  return {
    k6: {
      scenario,
      requests: v('http_reqs', 'count'),
      rps: round(v('http_reqs', 'rate'), 2),
      p95: round(v('http_req_duration', 'p(95)'), 1),
      avg: round(v('http_req_duration', 'avg'), 1),
      errorRate: round(v('http_req_failed', 'rate'), 4),
      checksRate: round(checksRate, 4),
      vusMax: v('vus_max', 'max') ?? v('vus_max', 'value'),
      thresholds,
    },
    totals: {
      total: thresholds.length,
      passed: thresholds.length - failedThresholds.length,
      failed: failedThresholds.length,
      flaky: 0,
      skipped: 0,
    },
    failures: failedThresholds.map((t) => ({
      title: `Umbral ${t.metric}: ${t.expr}`,
      project: 'k6',
      file: '',
      error: '',
    })),
    durationMs: Math.round(data.state?.testRunDurationMs || 0),
    status: failedThresholds.length ? 'failed' : 'passed',
  };
}

function round(n, digits) {
  if (n === null || n === undefined || Number.isNaN(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
