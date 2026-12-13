import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attentionItems,
  buildStories,
  caseKind,
  caseStats,
  filterStories,
  groupAttention,
  issueUrl,
  perfSeries,
  releaseView,
  storyCases,
  techniqueUsage,
  trendSeries,
  unstableView,
} from '../public/js/qa-model.js';
import { normalizeGenerate, normalizeQaRun } from '../public/js/qa-catalog.js';

const scenario = (over = {}) => ({
  name: 'Iniciar sesión',
  acs: ['AC1'],
  tags: ['@happy'],
  path: 'happy',
  execution: 'automated',
  techniques: ['equivalence'],
  types: ['ui'],
  risk: { level: 'high' },
  critical: true,
  sharedWith: [],
  ...over,
});

const coverage = {
  stories: [
    {
      key: 'SCRUM-6',
      summary: 'Inicio de sesión',
      url: 'https://jira.example/browse/SCRUM-6',
      risk: { level: 'high', score: 20 },
      testTypes: ['ui', 'a11y'],
      typesCovered: ['ui'],
      scenarios: [
        scenario(),
        scenario({
          name: 'Contraseña vacía',
          path: 'unhappy',
          tags: ['@unhappy'],
          techniques: ['error-guessing'],
        }),
        scenario({ name: 'Límite de caracteres', path: 'unhappy', techniques: ['boundary'] }),
        scenario({ name: 'Exploratoria', execution: 'manual', techniques: ['exploratory'] }),
      ],
    },
    {
      key: 'SCRUM-9',
      summary: 'Ordenar catálogo',
      risk: { level: 'low', score: 4 },
      testTypes: ['ui'],
      typesCovered: ['ui'],
      scenarios: [scenario({ name: 'Ordenar por precio' })],
    },
  ],
};
const jira = {
  stories: [
    {
      story: 'SCRUM-6',
      url: 'https://jira.example/browse/SCRUM-6',
      cases: [
        { key: 'SCRUM-20', name: 'Iniciar sesión', status: 'passed', evidences: ['captura.png'] },
        {
          key: 'SCRUM-21',
          name: 'Contraseña vacía',
          status: 'failed',
          bug: 'SCRUM-30',
          evidences: ['trace.zip'],
        },
        { key: 'SCRUM-22', name: 'Exploratoria', status: 'manual', manualState: 'Por hacer', evidences: [] },
      ],
    },
  ],
};

describe('caseKind', () => {
  test('valores límite cuentan como borde aunque sean unhappy', () => {
    assert.equal(caseKind(scenario({ path: 'unhappy', techniques: ['boundary'] })), 'borde');
  });
  test('unhappy es negativo y happy es positivo', () => {
    assert.equal(caseKind(scenario({ path: 'unhappy' })), 'negativo');
    assert.equal(caseKind(scenario()), 'positivo');
  });
});

describe('issueUrl', () => {
  test('arma la URL de la subtarea desde la de la historia', () => {
    assert.equal(issueUrl('https://x.test/browse/SCRUM-6', 'SCRUM-20'), 'https://x.test/browse/SCRUM-20');
  });
  test('sin URL o sin /browse/ no inventa enlaces', () => {
    assert.equal(issueUrl(undefined, 'SCRUM-20'), undefined);
    assert.equal(issueUrl('https://x.test/otra', 'SCRUM-20'), undefined);
  });
});

describe('storyCases y caseStats', () => {
  const cases = storyCases(coverage.stories[0], jira.stories[0], undefined);
  test('une la propuesta con Jira: subtarea, bug, evidencia y estado', () => {
    assert.equal(cases[0].jiraKey, 'SCRUM-20');
    assert.equal(cases[1].bugUrl, 'https://jira.example/browse/SCRUM-30');
    assert.deepEqual(cases[1].evidences, ['trace.zip']);
    assert.equal(cases[2].status, 'not-run');
    assert.equal(cases[3].status, 'manual');
  });
  test('cuenta positivos, negativos, borde, éxito, bugs y manuales', () => {
    const st = caseStats(cases);
    assert.deepEqual(
      [st.total, st.positivo, st.negativo, st.borde, st.automated, st.manual],
      [4, 2, 1, 1, 3, 1],
    );
    assert.equal(st.passRate, 50);
    assert.equal(st.bugs, 1);
    assert.equal(st.inJira, 3);
    assert.equal(st.manualDone, 0);
  });
  test('el resultado de la ejecución se usa cuando Jira no lo tiene', () => {
    const c = storyCases(coverage.stories[1], undefined, {
      scenarios: [{ name: 'Ordenar por precio', status: 'flaky' }],
    });
    assert.equal(c[0].status, 'flaky');
  });
});

describe('buildStories, attentionItems y filterStories', () => {
  const stories = buildStories(coverage, null, jira);
  test('marca los tipos pedidos sin pruebas', () => {
    assert.deepEqual(stories[0].missingTypes, ['a11y']);
  });
  test('prioriza fallos y bugs antes que mejoras', () => {
    const items = attentionItems(stories);
    assert.equal(items[0].text, '1 caso(s) fallan');
    assert.ok(items.some((i) => i.text.includes('manuales por ejecutar')));
    assert.ok(items.some((i) => i.key === 'SCRUM-9' && i.text === 'sin casos de borde'));
  });
  test('agrupa los avisos en una línea por historia, la más grave primero', () => {
    const groups = groupAttention(attentionItems(stories));
    assert.deepEqual(
      groups.map((g) => [g.key, g.level]),
      [
        ['SCRUM-6', 'bad'],
        ['SCRUM-9', 'info'],
      ],
    );
    assert.ok(groups[0].texts.length >= 3);
  });
  test('filtra por texto, riesgo y estado', () => {
    assert.deepEqual(
      filterStories(stories, { q: 'precio' }).map((s) => s.key),
      ['SCRUM-9'],
    );
    assert.deepEqual(
      filterStories(stories, { risk: 'high' }).map((s) => s.key),
      ['SCRUM-6'],
    );
    assert.deepEqual(
      filterStories(stories, { state: 'failing' }).map((s) => s.key),
      ['SCRUM-6'],
    );
    assert.deepEqual(
      filterStories(stories, { state: 'not-run' }).map((s) => s.key),
      ['SCRUM-9'],
    );
  });
});

describe('techniqueUsage y trendSeries', () => {
  test('cuenta técnicas de mayor a menor', () => {
    const usage = techniqueUsage(buildStories(coverage, null, jira).flatMap((s) => s.cases));
    assert.equal(usage[0].id, 'equivalence');
    assert.equal(usage[0].n, 2);
  });
  test('la tendencia va de la ejecución más vieja a la más nueva', () => {
    const series = trendSeries([
      { date: '2', totals: { passed: 9, failed: 1 }, coverage: { riskCoveredPct: 100 } },
      { date: '1', totals: { passed: 1, failed: 1, flaky: 2 } },
    ]);
    assert.deepEqual(
      series.map((p) => [p.date, p.passRate, p.flakyRate, p.riskCovered]),
      [
        ['1', 25, 50, null],
        ['2', 90, 0, 100],
      ],
    );
  });
});

describe('validación de formularios', () => {
  test('generar: fase y ambiente válidos, por defecto diseño en qa', () => {
    assert.deepEqual(normalizeGenerate({ keys: 'scrum-11, SCRUM-11', phase: 'automatizacion', env: 'dev' }), {
      keys: 'SCRUM-11',
      types: '',
      phase: 'automatizacion',
      env: 'dev',
    });
    assert.equal(normalizeGenerate({ keys: 'SCRUM-1', phase: 'borrar' }).phase, 'diseno');
  });
  test('generar: rechaza claves y tipos no válidos', () => {
    assert.throws(() => normalizeGenerate({ keys: '' }), /al menos una clave/);
    assert.throws(() => normalizeGenerate({ keys: 'SCRUM-1', types: 'ui,sql' }), /Tipos no válidos/);
  });
  test('ejecutar: bloquea inyección en el filtro y URLs no http', () => {
    assert.throws(() => normalizeQaRun({ grep: '@smoke; rm -rf' }), /caracteres no permitidos/);
    assert.throws(() => normalizeQaRun({ baseUrl: 'file:///etc' }), /http/);
  });
});

describe('perfSeries', () => {
  test('una serie por historia, de la ejecución más vieja a la más nueva', () => {
    const history = [
      { date: '2026-12-13', perf: { 'SCRUM-40': 230, 'SCRUM-10': 210 } },
      { date: '2026-12-12', perf: { 'SCRUM-40': 217 } },
    ];
    const series = perfSeries(history);
    assert.deepEqual(
      series.map((s) => s.story),
      ['SCRUM-10', 'SCRUM-40'],
    );
    const s40 = series.find((s) => s.story === 'SCRUM-40');
    assert.deepEqual(
      s40.points.map((p) => p.p95),
      [217, 230],
    );
  });
  test('sin datos de k6 no hay series', () => {
    assert.deepEqual(perfSeries([{ date: 'x' }]), []);
  });
});

describe('releaseView', () => {
  test('ordena de rojo a verde y cuenta por color', () => {
    const view = releaseView({
      overall: 'rojo',
      stories: [
        { key: 'SCRUM-6', light: 'verde', reasons: [] },
        { key: 'SCRUM-9', light: 'rojo', reasons: [] },
        { key: 'SCRUM-7', light: 'amarillo', reasons: [] },
      ],
    });
    assert.deepEqual(
      view.stories.map((s) => s.key),
      ['SCRUM-9', 'SCRUM-7', 'SCRUM-6'],
    );
    assert.deepEqual(view.count, { verde: 1, amarillo: 1, rojo: 1 });
  });
  test('sin semáforo publicado devuelve null', () => {
    assert.equal(releaseView(null), null);
  });
});

describe('unstableView', () => {
  test('solo inestables, los nuevos antes que los de cuarentena', () => {
    const items = unstableView({
      items: [
        { id: 'a', unstable: true, quarantined: true, flips: 3, flaky: 0 },
        { id: 'b', unstable: false, quarantined: false, flips: 0, flaky: 0 },
        { id: 'c', unstable: true, quarantined: false, flips: 2, flaky: 0 },
      ],
    });
    assert.deepEqual(
      items.map((i) => i.id),
      ['c', 'a'],
    );
  });
});
