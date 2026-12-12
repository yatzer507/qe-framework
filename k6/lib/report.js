import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/2.4.0/dist/bundle.js';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

/**
 * Genera los reportes al terminar: resumen en consola, HTML, JSON y JUnit (para CI).
 * Se guardan en k6/results/<escenario>-<fecha>.*  (o en RESULTS_DIR si se define).
 */
export function buildSummary(scenarioName) {
  return (data) => {
    const dir = __ENV.RESULTS_DIR || 'k6/results';
    const base = `${dir}/${scenarioName}`;
    return {
      stdout: textSummary(data, { indent: ' ', enableColors: true }),
      [`${base}.html`]: htmlReport(data, { title: `k6 - ${scenarioName}` }),
      [`${base}.json`]: JSON.stringify(data, null, 2),
      [`${base}.junit.xml`]: junit(data, scenarioName),
    };
  };
}

function escapeXml(s) {
  return String(s).replace(
    /[<>&'"]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c],
  );
}

/** Un caso de prueba JUnit por cada umbral: falla si el umbral no se cumplió. */
function junit(data, scenarioName) {
  const cases = [];
  for (const [metric, m] of Object.entries(data.metrics)) {
    for (const [threshold, result] of Object.entries(m.thresholds || {})) {
      const name = escapeXml(`${metric}: ${threshold}`);
      cases.push(
        result.ok
          ? `<testcase classname="k6.${scenarioName}" name="${name}"/>`
          : `<testcase classname="k6.${scenarioName}" name="${name}"><failure message="Umbral incumplido"/></testcase>`,
      );
    }
  }
  const failures = cases.filter((c) => c.includes('<failure')).length;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites><testsuite name="k6-${scenarioName}" ` +
    `tests="${cases.length}" failures="${failures}">\n${cases.join('\n')}\n</testsuite></testsuites>\n`
  );
}
