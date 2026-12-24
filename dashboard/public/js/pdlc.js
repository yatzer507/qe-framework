/**
 * Métricas de calidad por fase del ciclo de vida del producto (PDLC).
 * Código puro: recibe una "instantánea" por equipo y devuelve los indicadores, el semáforo y el portafolio.
 * Un indicador sin dato queda como "sin dato" (status 'na'): no se inventa ni se rellena con ceros.
 */

const round1 = (n) => Math.round(n * 10) / 10;
const pct = (num, den) => (den ? round1((num / den) * 100) : null);
const has = (v) => typeof v === 'number' && Number.isFinite(v);

const SEVERITIES = ['critico', 'alto', 'medio', 'bajo'];

export function openBugsTotal(snapshot) {
  const open = snapshot?.bugs?.abiertos;
  if (!open) return null;
  return Object.values(open).reduce((sum, n) => sum + (has(n) ? n : 0), 0);
}

function bugCount(snapshot, severity) {
  const n = snapshot?.bugs?.abiertos?.[severity];
  return has(n) ? n : 0;
}

/** Instantánea de un equipo con repo propio, a partir de sus historias (buildStories) y reportes de qa/*.json. */
export function snapshotFromQa({ stories = [], release, history = [], sprint } = {}) {
  const cases = stories.flatMap((s) => s.cases);
  const executed = cases.filter((c) => ['passed', 'failed', 'flaky'].includes(c.status));
  const covered = new Set();
  let total = 0;
  for (const s of stories) {
    const own = new Set(s.cases.flatMap((c) => c.acs));
    own.forEach((ac) => covered.add(`${s.key}.${ac}`));
    const declared = s.acceptanceCriteria || s.criteria || s.acs;
    total += Array.isArray(declared) ? Math.max(declared.length, own.size) : own.size;
  }
  const highStories = stories.filter((s) => s.risk?.level === 'high');
  const highAutomated = highStories.filter((s) =>
    s.cases.some((c) => c.risk === 'high' && c.execution === 'automated'),
  );
  const bugKeys = new Set(cases.map((c) => c.bug).filter(Boolean));
  const trend = [...history]
    .slice(0, 10)
    .reverse()
    .map((h) => {
      const t = h.totals || {};
      const ex = (t.passed || 0) + (t.failed || 0) + (t.flaky || 0);
      return ex ? pct(t.passed || 0, ex) : null;
    })
    .filter(has);
  return {
    historias: stories.length,
    criterios: { total, cubiertos: covered.size },
    riesgoAlto: { total: highStories.length, automatizados: highAutomated.length },
    casos: { total: cases.length, automatizados: cases.filter((c) => c.execution === 'automated').length },
    ejecucion: {
      tasaPaso: pct(cases.filter((c) => c.status === 'passed').length, executed.length),
      inestablesPct: pct(cases.filter((c) => c.status === 'flaky').length, executed.length),
      duracionMin: null,
    },
    bugs: {
      abiertos: bugKeys.size ? { sinClasificar: bugKeys.size } : {},
      escapados: null,
      diasCorreccion: null,
    },
    ciclo: { historiaAPruebasDias: null, preguntasPrdAbiertas: null },
    diseno: { diferencias: null },
    semaforo: release?.overall || null,
    tendencia: trend,
    sprint,
  };
}

// ---------------------------------------------------------------- indicadores

/**
 * dir 'min': mejor cuanto más alto (cobertura). dir 'max': mejor cuanto más bajo (bugs).
 * `warn` es el umbral amarillo; pasado ese umbral es rojo.
 */
export function kpiStatus(value, { target, warn, dir }) {
  if (!has(value)) return 'na';
  if (dir === 'min') return value >= target ? 'ok' : value >= warn ? 'warn' : 'bad';
  return value <= target ? 'ok' : value <= warn ? 'warn' : 'bad';
}

function kpi(id, label, value, spec) {
  return {
    id,
    label,
    value: has(value) ? value : null,
    unit: spec.unit || '',
    target: spec.target,
    dir: spec.dir,
    status: kpiStatus(value, spec),
    why: spec.why,
    source: spec.source,
  };
}

export const PHASES = [
  {
    id: 'descubrir',
    label: 'Descubrir y definir',
    question: '¿Sabemos qué hay que probar antes de construir?',
  },
  { id: 'disenar', label: 'Diseñar', question: '¿El diseño de pruebas cubre el riesgo?' },
  { id: 'verificar', label: 'Desarrollar y verificar', question: '¿Las pruebas son confiables y rápidas?' },
  { id: 'liberar', label: 'Liberar', question: '¿Podemos salir con confianza?' },
  { id: 'operar', label: 'Operar y aprender', question: '¿Aprendemos de lo que se escapa?' },
];

/** Indicadores por fase, cada uno con su meta, por qué importa y de dónde sale. */
function descubrirKpis(s) {
  return [
    kpi('prd-abiertas', 'Preguntas de PRD sin resolver', s.ciclo?.preguntasPrdAbiertas, {
      unit: '',
      target: 0,
      warn: 3,
      dir: 'max',
      why: 'Una duda sin responder hoy es un defecto mañana.',
      source: 'prd:revisar',
    }),
    kpi('historia-a-pruebas', 'Días de historia lista a pruebas diseñadas', s.ciclo?.historiaAPruebasDias, {
      unit: ' d',
      target: 2,
      warn: 4,
      dir: 'max',
      why: 'Mide cuánto tarda QA en estar listo para probar.',
      source: 'Jira (fechas de la historia y sus subtareas [Caso])',
    }),
  ];
}

function disenarKpis(s) {
  const coverage = pct(s.criterios?.cubiertos, s.criterios?.total);
  const riskAuto = pct(s.riesgoAlto?.automatizados, s.riesgoAlto?.total);
  return [
    kpi('cobertura-criterios', 'Criterios de aceptación cubiertos', coverage, {
      unit: ' %',
      target: 100,
      warn: 90,
      dir: 'min',
      why: 'Un criterio sin caso no se verifica.',
      source: 'coverage.json',
    }),
    kpi('riesgo-alto-auto', 'Historias de riesgo alto con prueba automatizada', riskAuto, {
      unit: ' %',
      target: 100,
      warn: 80,
      dir: 'min',
      why: 'Lo que más duele si falla debe vigilarse sin intervención humana.',
      source: 'coverage.json',
    }),
    kpi('deriva-diseno', 'Diferencias contra el diseño (Figma)', s.diseno?.diferencias, {
      unit: '',
      target: 0,
      warn: 3,
      dir: 'max',
      why: 'La pantalla real debe parecerse a lo prometido.',
      source: 'design:check',
    }),
  ];
}

function verificarKpis(s) {
  const autoPct = pct(s.casos?.automatizados, s.casos?.total);
  return [
    kpi('tasa-paso', 'Tasa de paso de la última ejecución', s.ejecucion?.tasaPaso, {
      unit: ' %',
      target: 95,
      warn: 85,
      dir: 'min',
      why: 'Una suite que casi siempre falla deja de escucharse.',
      source: 'results.json',
    }),
    kpi('inestables', 'Pruebas inestables (flaky)', s.ejecucion?.inestablesPct, {
      unit: ' %',
      target: 2,
      warn: 5,
      dir: 'max',
      why: 'Una prueba que a veces pasa es peor que no tenerla: nadie le cree.',
      source: 'estabilidad.json',
    }),
    kpi('automatizacion', 'Casos automatizados', autoPct, {
      unit: ' %',
      target: 85,
      warn: 60,
      dir: 'min',
      why: 'Libera tiempo para pruebas exploratorias.',
      source: 'coverage.json',
    }),
    kpi('duracion', 'Duración de la regresión', s.ejecucion?.duracionMin, {
      unit: ' min',
      target: 15,
      warn: 30,
      dir: 'max',
      why: 'Si tarda demasiado, se deja de correr en cada cambio.',
      source: 'CI',
    }),
  ];
}

function liberarKpis(s) {
  const critHigh = bugCount(s, 'critico') + bugCount(s, 'alto');
  const crit = has(s.bugs?.abiertos?.critico) || has(s.bugs?.abiertos?.alto);
  return [
    kpi('bugs-criticos', 'Bugs críticos y altos abiertos', crit ? critHigh : null, {
      unit: '',
      target: 0,
      warn: 2,
      dir: 'max',
      why: 'Bloquean la salida.',
      source: 'Jira',
    }),
    kpi('bugs-abiertos', 'Bugs abiertos (todos)', openBugsTotal(s), {
      unit: '',
      target: 3,
      warn: 8,
      dir: 'max',
      why: 'Deuda de calidad que viaja con la versión.',
      source: 'Jira',
    }),
  ];
}

function operarKpis(s) {
  return [
    kpi('escapados', 'Defectos escapados a producción', s.bugs?.escapados, {
      unit: '',
      target: 0,
      warn: 2,
      dir: 'max',
      why: 'La métrica de verdad: lo que nuestras pruebas no vieron.',
      source: 'Jira (bugs de producción)',
    }),
    kpi('dias-correccion', 'Días promedio para corregir un bug', s.bugs?.diasCorreccion, {
      unit: ' d',
      target: 3,
      warn: 7,
      dir: 'max',
      why: 'El ciclo de aprendizaje: cuánto tarda el equipo en cerrar lo que encontramos.',
      source: 'Jira (creado y resuelto)',
    }),
  ];
}

export function pdlcPhases(snapshot) {
  const s = snapshot || {};
  const kpis = {
    descubrir: descubrirKpis(s),
    disenar: disenarKpis(s),
    verificar: verificarKpis(s),
    liberar: liberarKpis(s),
    operar: operarKpis(s),
  };
  return PHASES.map((p) => ({ ...p, kpis: kpis[p.id] }));
}

// ---------------------------------------------------------------- semáforo y portafolio

const LIGHT_RANK = { verde: 0, amarillo: 1, rojo: 2 };
const worst = (a, b) => (LIGHT_RANK[a] >= LIGHT_RANK[b] ? a : b);

/** Semáforo de un equipo con sus motivos. Si el release gate ya dio color, gana el peor de los dos. */
export function teamHealth(snapshot) {
  const reasons = [];
  let light = 'verde';
  const mark = (level, text) => {
    light = worst(light, level);
    reasons.push({ level, text });
  };
  const all = pdlcPhases(snapshot).flatMap((p) => p.kpis);
  const get = (id) => all.find((k) => k.id === id);
  const critHigh = get('bugs-criticos');
  if (critHigh.value > 0) {
    mark(
      bugCount(snapshot, 'critico') > 0 ? 'rojo' : 'amarillo',
      `${critHigh.value} bug(s) crítico(s) o alto(s) abiertos`,
    );
  }
  const pass = get('tasa-paso');
  if (pass.status === 'bad') mark('rojo', `Tasa de paso de ${pass.value} %`);
  else if (pass.status === 'warn') mark('amarillo', `Tasa de paso de ${pass.value} %`);
  const risk = get('riesgo-alto-auto');
  if (risk.status === 'bad') mark('rojo', 'Riesgo alto sin automatizar');
  else if (risk.status === 'warn') mark('amarillo', 'Riesgo alto sin automatizar del todo');
  const cov = get('cobertura-criterios');
  if (cov.status === 'bad') mark('rojo', `Solo ${cov.value} % de criterios cubiertos`);
  else if (cov.status === 'warn') mark('amarillo', `${cov.value} % de criterios cubiertos`);
  const flaky = get('inestables');
  if (flaky.status === 'bad') mark('amarillo', `${flaky.value} % de pruebas inestables`);
  const escaped = get('escapados');
  if (escaped.status === 'bad') mark('rojo', `${escaped.value} defectos escapados`);
  else if (escaped.status === 'warn') mark('amarillo', `${escaped.value} defecto(s) escapado(s)`);
  if (snapshot?.semaforo && snapshot.semaforo in LIGHT_RANK && snapshot.semaforo !== 'verde') {
    mark(snapshot.semaforo, `El semáforo de salida está en ${snapshot.semaforo}`);
  }
  const withData = all.filter((k) => k.status !== 'na').length;
  if (!withData)
    return {
      light: 'sin-dato',
      reasons: [{ level: 'info', text: 'Aún no hay datos de este equipo' }],
      coverage: 0,
    };
  return { light, reasons, coverage: Math.round((withData / all.length) * 100) };
}

/** Portafolio de equipos para liderazgo: una fila por equipo (peor primero) y totales. */
export function portfolio(teams) {
  const order = { rojo: 0, amarillo: 1, verde: 2, 'sin-dato': 3 };
  const rows = teams
    .map((t) => {
      const health = teamHealth(t.snapshot);
      return {
        team: t,
        health,
        kpis: Object.fromEntries(
          pdlcPhases(t.snapshot)
            .flatMap((p) => p.kpis)
            .map((k) => [k.id, k]),
        ),
      };
    })
    .sort(
      (a, b) => order[a.health.light] - order[b.health.light] || a.team.name.localeCompare(b.team.name, 'es'),
    );
  const count = { rojo: 0, amarillo: 0, verde: 0, 'sin-dato': 0 };
  for (const r of rows) count[r.health.light] += 1;
  const sum = (fn) => rows.reduce((acc, r) => acc + (fn(r.team.snapshot) || 0), 0);
  const totalCases = sum((s) => s?.casos?.total);
  const passWeighted = rows.reduce(
    (acc, r) => {
      const rate = r.team.snapshot?.ejecucion?.tasaPaso;
      const weight = r.team.snapshot?.casos?.total || 0;
      return has(rate) ? { n: acc.n + rate * weight, d: acc.d + weight } : acc;
    },
    { n: 0, d: 0 },
  );
  return {
    rows,
    count,
    totals: {
      equipos: rows.length,
      historias: sum((s) => s?.historias),
      casos: totalCases,
      tasaPaso: passWeighted.d ? round1(passWeighted.n / passWeighted.d) : null,
      bugsCriticosAltos: sum((s) => bugCount(s, 'critico') + bugCount(s, 'alto')),
      escapados: sum((s) => s?.bugs?.escapados),
      riesgoAltoSinAutomatizar: sum((s) => (s?.riesgoAlto?.total || 0) - (s?.riesgoAlto?.automatizados || 0)),
    },
  };
}

export { SEVERITIES };
