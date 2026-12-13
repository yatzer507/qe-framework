import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  flatRuns,
  groupEvidence,
  passRateOf,
  percentile,
  projectBreakdown,
  scenarioTimeline,
  slowest,
  triageSummary,
  typeMix,
} from '../public/js/qa-model.js';

const results = {
  stories: [
    {
      key: 'SCRUM-6',
      scenarios: [
        {
          id: 'f:1',
          name: 'Login',
          runs: [
            { project: 'ui-chromium', status: 'passed', duration: 1200 },
            { project: 'ui-firefox', status: 'failed', duration: 5000 },
          ],
        },
        { id: 'f:2', name: 'Manual', runs: [] },
      ],
    },
    {
      key: 'SCRUM-10',
      scenarios: [
        {
          id: 'f:3',
          name: 'API',
          runs: [
            { project: 'api', status: 'passed', duration: 300 },
            { project: 'api', status: 'flaky' },
            { project: 'ui-chromium', status: 'skipped', duration: 0 },
          ],
        },
      ],
    },
  ],
};

describe('métricas QE', () => {
  test('typeMix cuenta casos por tipo en orden de pirámide', () => {
    const cases = [
      { types: ['api'] },
      { types: ['ui'] },
      { types: ['ui', 'a11y'] },
      { types: [] },
      { types: ['zzz'] },
    ];
    assert.deepEqual(typeMix(cases), [
      { id: 'ui', n: 2 },
      { id: 'api', n: 1 },
      { id: 'a11y', n: 1 },
      { id: 'otro', n: 1 },
      { id: 'zzz', n: 1 },
    ]);
  });
  test('flatRuns aplana escenario y proyecto', () => {
    const runs = flatRuns(results);
    assert.equal(runs.length, 5);
    assert.deepEqual(runs[0], {
      story: 'SCRUM-6',
      scenario: 'Login',
      id: 'f:1',
      project: 'ui-chromium',
      status: 'passed',
      duration: 1200,
    });
    assert.deepEqual(flatRuns(null), []);
  });
  test('projectBreakdown: primero el proyecto con más fallos', () => {
    const b = projectBreakdown(results);
    assert.deepEqual(
      b.map((p) => [p.project, p.passed, p.failed, p.flaky, p.skipped, p.total]),
      [
        ['api', 1, 0, 1, 0, 2],
        ['ui-firefox', 0, 1, 0, 0, 1],
        ['ui-chromium', 1, 0, 0, 1, 2],
      ],
    );
  });
  test('slowest ordena por duración e ignora las que no la tienen', () => {
    assert.deepEqual(
      slowest(results, 2).map((r) => [r.scenario, r.duration]),
      [
        ['Login', 5000],
        ['Login', 1200],
      ],
    );
    assert.equal(slowest(results).length, 4);
  });
  test('percentile por rango más cercano', () => {
    assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
    assert.equal(percentile([5, 1, 3, 2, 4], 95), 5);
    assert.equal(percentile([5, 1], 0), 1);
    assert.equal(percentile([], 95), null);
  });
  test('scenarioTimeline: de la más vieja a la más nueva y solo donde corrió', () => {
    const history = [
      { id: '3', date: 'd3', scenarios: { 'SCRUM-6::Login': 'failed' } },
      { id: '2', date: 'd2', scenarios: {} },
      { id: '1', date: 'd1', url: 'u1', scenarios: { 'SCRUM-6::Login': 'passed' } },
    ];
    assert.deepEqual(scenarioTimeline(history, 'SCRUM-6', 'Login'), [
      { id: '1', date: 'd1', url: 'u1', status: 'passed' },
      { id: '3', date: 'd3', url: undefined, status: 'failed' },
    ]);
    assert.equal(scenarioTimeline(history, 'SCRUM-6', 'Login', 1).length, 1);
  });
  test('triageSummary mantiene el orden fijo de clases', () => {
    const t = triageSummary({ counts: { prueba: 2, producto: 1 }, items: [{ story: 'S' }] });
    assert.equal(t.total, 3);
    assert.deepEqual(
      t.classes.map((c) => [c.id, c.n]),
      [
        ['producto', 1],
        ['prueba', 2],
        ['ambiente', 0],
        ['inestable', 0],
        ['desconocido', 0],
      ],
    );
    assert.equal(triageSummary(null), null);
  });
  test('groupEvidence separa imágenes, videos, traces y logs', () => {
    const g = groupEvidence([
      { name: 'screenshot', contentType: 'image/png' },
      { name: 'video', contentType: 'video/webm' },
      { name: 'trace', contentType: 'application/zip' },
      { name: 'red.log', contentType: 'text/plain' },
      { name: 'api.json', contentType: 'application/json' },
      { name: 'raro', contentType: 'application/octet-stream' },
    ]);
    assert.deepEqual(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length])), {
      images: 1,
      videos: 1,
      traces: 1,
      logs: 2,
      other: 1,
    });
    assert.deepEqual(groupEvidence().images, []);
  });
  test('passRateOf ignora omitidos y sin ejecutar', () => {
    assert.equal(passRateOf(['passed', 'failed', 'skipped', 'passed']), 66.7);
    assert.equal(passRateOf(['skipped', 'not-run']), null);
    assert.equal(passRateOf(['passed']), 100);
  });
});
