import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { kpiStatus, pdlcPhases, portfolio, snapshotFromQa, teamHealth } from '../public/js/pdlc.js';

const base = () => ({
  historias: 10,
  criterios: { total: 40, cubiertos: 40 },
  riesgoAlto: { total: 4, automatizados: 4 },
  casos: { total: 100, automatizados: 90 },
  ejecucion: { tasaPaso: 98, inestablesPct: 1, duracionMin: 10 },
  bugs: { abiertos: { critico: 0, alto: 0, medio: 1, bajo: 1 }, escapados: 0, diasCorreccion: 2 },
  ciclo: { historiaAPruebasDias: 1, preguntasPrdAbiertas: 0 },
  diseno: { diferencias: 0 },
  semaforo: 'verde',
});

describe('kpiStatus', () => {
  test('dir min: más alto es mejor', () => {
    const spec = { target: 95, warn: 85, dir: 'min' };
    assert.equal(kpiStatus(95, spec), 'ok');
    assert.equal(kpiStatus(90, spec), 'warn');
    assert.equal(kpiStatus(70, spec), 'bad');
  });
  test('dir max: más bajo es mejor', () => {
    const spec = { target: 0, warn: 2, dir: 'max' };
    assert.equal(kpiStatus(0, spec), 'ok');
    assert.equal(kpiStatus(2, spec), 'warn');
    assert.equal(kpiStatus(3, spec), 'bad');
  });
  test('sin dato no es ni bueno ni malo', () => {
    assert.equal(kpiStatus(null, { target: 1, warn: 2, dir: 'max' }), 'na');
    assert.equal(kpiStatus(Number.NaN, { target: 1, warn: 2, dir: 'max' }), 'na');
  });
});

describe('teamHealth', () => {
  test('equipo sano es verde y sin motivos', () => {
    const h = teamHealth(base());
    assert.equal(h.light, 'verde');
    assert.deepEqual(h.reasons, []);
  });
  test('un bug crítico abierto pone el equipo en rojo', () => {
    const s = base();
    s.bugs.abiertos.critico = 1;
    assert.equal(teamHealth(s).light, 'rojo');
  });
  test('bugs altos sin críticos dejan en amarillo', () => {
    const s = base();
    s.bugs.abiertos.alto = 2;
    assert.equal(teamHealth(s).light, 'amarillo');
  });
  test('el peor entre el cálculo y el semáforo de salida gana', () => {
    assert.equal(teamHealth({ ...base(), semaforo: 'rojo' }).light, 'rojo');
  });
  test('sin ningún dato no inventa un color', () => {
    assert.equal(teamHealth({}).light, 'sin-dato');
    assert.equal(teamHealth(null).light, 'sin-dato');
  });
  test('los datos que faltan no cuentan como cero', () => {
    const s = base();
    s.bugs.escapados = null;
    const kpi = pdlcPhases(s)
      .flatMap((p) => p.kpis)
      .find((k) => k.id === 'escapados');
    assert.equal(kpi.status, 'na');
    assert.equal(teamHealth(s).light, 'verde');
  });
});

describe('portfolio', () => {
  const teams = [
    { id: 'a', name: 'Alfa', snapshot: base() },
    { id: 'b', name: 'Beta', snapshot: { ...base(), bugs: { abiertos: { critico: 2 }, escapados: 1 } } },
    { id: 'c', name: 'Gamma', snapshot: null },
  ];
  test('ordena de peor a mejor y cuenta por color', () => {
    const p = portfolio(teams);
    assert.deepEqual(
      p.rows.map((r) => r.team.id),
      ['b', 'a', 'c'],
    );
    assert.deepEqual(p.count, { rojo: 1, amarillo: 0, verde: 1, 'sin-dato': 1 });
  });
  test('suma totales de todos los equipos', () => {
    const t = portfolio(teams).totals;
    assert.equal(t.equipos, 3);
    assert.equal(t.bugsCriticosAltos, 2);
    assert.equal(t.escapados, 1);
    assert.equal(t.tasaPaso, 98);
  });
});

describe('snapshotFromQa', () => {
  const stories = [
    {
      key: 'S-1',
      risk: { level: 'high' },
      acs: ['AC1', 'AC2'],
      cases: [
        { acs: ['AC1'], risk: 'high', execution: 'automated', status: 'passed', bug: undefined },
        { acs: ['AC1'], risk: 'high', execution: 'automated', status: 'failed', bug: 'S-9' },
        { acs: [], risk: 'low', execution: 'manual', status: 'manual' },
      ],
    },
  ];
  test('calcula cobertura, riesgo y tasa de paso a partir de las historias', () => {
    const s = snapshotFromQa({ stories, release: { overall: 'amarillo' } });
    assert.deepEqual(s.criterios, { total: 2, cubiertos: 1 });
    assert.deepEqual(s.riesgoAlto, { total: 1, automatizados: 1 });
    assert.equal(s.ejecucion.tasaPaso, 50);
    assert.deepEqual(s.bugs.abiertos, { sinClasificar: 1 });
    assert.equal(s.semaforo, 'amarillo');
    assert.equal(s.ciclo.preguntasPrdAbiertas, null);
  });
});
