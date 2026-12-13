/**
 * Modelo del explorador de casos (funciones puras, con pruebas en dashboard/test/code-model.test.js):
 * qué archivos del repo de pruebas se pueden leer, resaltado de Gherkin, definiciones de pasos de playwright-bdd
 * y a qué definición corresponde cada paso de un escenario. Lo usan la página, el Worker y el servidor local.
 */

/** Carpetas y extensiones del repo de pruebas que el dashboard puede mostrar (nada de .env ni configuración). */
const SOURCE_DIRS = ['features', 'src', 'perf', 'requirements'];
const SOURCE_EXT = ['feature', 'ts', 'js', 'mjs', 'json', 'md'];

export function isAllowedSourcePath(p) {
  if (typeof p !== 'string' || p.length > 300) return false;
  const parts = p.split('/');
  if (parts.length < 2 || !SOURCE_DIRS.includes(parts[0])) return false;
  if (parts.some((seg) => !seg || seg === '.' || seg === '..' || seg.startsWith('.'))) return false;
  if (/[\\\0<>:"|?*]/.test(p)) return false;
  const ext = p.slice(p.lastIndexOf('.') + 1).toLowerCase();
  return SOURCE_EXT.includes(ext);
}

// ---------------------------------------------------------------- Gherkin

const BLOCK_KW = [
  'Esquema del escenario',
  'Característica',
  'Caracteristica',
  'Antecedentes',
  'Escenario',
  'Ejemplos',
  'Regla',
  'Scenario Outline',
  'Background',
  'Scenario',
  'Examples',
  'Feature',
  'Rule',
];
const STEP_KW = [
  'Dados',
  'Dadas',
  'Dado',
  'Dada',
  'Cuando',
  'Entonces',
  'Pero',
  'Y',
  'E',
  'Given',
  'When',
  'Then',
  'And',
  'But',
  '*',
];

/** "  Escenario: Pagar" -> { ws: '  ', kw: 'Escenario', rest: ' Pagar' } (o null si no es un bloque). */
function blockOf(line) {
  const body = line.trimStart();
  const ws = line.slice(0, line.length - body.length);
  const kw = BLOCK_KW.find((k) => body.startsWith(`${k}:`));
  return kw ? { ws, kw, rest: body.slice(kw.length + 1) } : null;
}

/** "    Cuando paga" -> { ws, kw: 'Cuando', rest: ' paga' } (o null si no es un paso). */
function stepOf(line) {
  const body = line.trimStart();
  const ws = line.slice(0, line.length - body.length);
  const kw = STEP_KW.find((k) => body.startsWith(`${k} `));
  return kw ? { ws, kw, rest: body.slice(kw.length) } : null;
}

function esc(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

/** Resalta cadenas "…" y parámetros <…> dentro de un texto ya separado. */
function inline(text) {
  let html = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const close = ch === '"' || ch === '<' ? text.indexOf(ch === '"' ? '"' : '>', i + 1) : -1;
    const isParam = ch === '<' && close > i + 1 && !/\s/.test(text.slice(i + 1, close));
    if ((ch === '"' && close > i) || isParam) {
      html += `<span class="${ch === '"' ? 'g-str' : 'g-param'}">${esc(text.slice(i, close + 1))}</span>`;
      i = close + 1;
    } else {
      html += esc(ch);
      i += 1;
    }
  }
  return html;
}

/** Una línea de Gherkin como HTML con clases g-* (keyword, tag, comentario, cadena, tabla…). */
export function highlightGherkinLine(line) {
  const trimmed = line.trim();
  if (trimmed.startsWith('#')) return `<span class="g-comment">${esc(line)}</span>`;
  if (trimmed.startsWith('@')) {
    return line.replace(/(@[^\s]+)|([^@]+)/g, (m, tag) =>
      tag ? `<span class="g-tag">${esc(tag)}</span>` : esc(m),
    );
  }
  if (trimmed.startsWith('|')) {
    return line
      .split('|')
      .map((cell, i, all) => (i === 0 || i === all.length - 1 ? esc(cell) : inline(cell)))
      .join('<span class="g-pipe">|</span>');
  }
  if (trimmed.startsWith('"""') || trimmed.startsWith('```'))
    return `<span class="g-doc">${esc(line)}</span>`;
  const block = blockOf(line);
  if (block) {
    return `${block.ws}<span class="g-kw">${esc(block.kw)}:</span><span class="g-title">${esc(block.rest)}</span>`;
  }
  const step = stepOf(line);
  if (step) return `${step.ws}<span class="g-step">${esc(step.kw)}</span>${inline(step.rest)}`;
  return esc(line);
}

/**
 * Bloques de un .feature: Antecedentes y cada Escenario con sus líneas (1-based, desde los tags hasta antes del
 * siguiente bloque). Sirve para resaltar el escenario elegido y mostrar "solo este escenario".
 */
export function featureBlocks(text) {
  const lines = String(text ?? '').split('\n');
  const blocks = [];
  let pendingTags = null;
  lines.forEach((line, i) => {
    const n = i + 1;
    const t = line.trim();
    if (t.startsWith('@')) {
      if (pendingTags === null) pendingTags = n;
      return;
    }
    const m = blockOf(line);
    if (m && m.kw !== 'Ejemplos' && m.kw !== 'Examples') {
      const prev = blocks.at(-1);
      const start = pendingTags ?? n;
      if (prev) prev.end = start - 1;
      blocks.push({ kind: m.kw, name: m.rest.trim(), start, line: n, end: lines.length });
    }
    if (t && !t.startsWith('#')) pendingTags = null;
  });
  // Quitar líneas vacías del final de cada bloque
  for (const b of blocks) {
    while (b.end > b.line && !lines[b.end - 1].trim()) b.end -= 1;
  }
  return blocks;
}

// ---------------------------------------------------------------- definiciones de pasos

const STEP_CALL = /\b(Given|When|Then|Step)\(/g;

/** Lee el literal que empieza en text[i] ('…', "…", `…` o /…/) y devuelve { value, regex } o null. */
function readLiteral(text, i) {
  const q = text[i];
  if (!["'", '"', '`', '/'].includes(q)) return null;
  let value = '';
  for (let j = i + 1; j < text.length; j++) {
    const ch = text[j];
    if (ch === '\\') {
      value += ch + (text[j + 1] ?? '');
      j += 1;
    } else if (ch === q) {
      return { value, regex: q === '/' };
    } else if (ch === '\n' && q !== '`') {
      return null;
    } else {
      value += ch;
    }
  }
  return null;
}

/** Una palabra de una expresión de Cucumber a RegExp: parámetros {x}, texto opcional (s) y alternativas a/b. */
function wordToRe(word) {
  if (word.includes('/') && !word.includes('{') && !word.includes('(')) {
    return `(?:${word.split('/').map(escRe).join('|')})`;
  }
  let out = '';
  let i = 0;
  while (i < word.length) {
    const ch = word[i];
    const close = ch === '{' ? word.indexOf('}', i) : ch === '(' ? word.indexOf(')', i) : -1;
    if (close < 0) {
      out += escRe(ch);
      i += 1;
      continue;
    }
    const inner = word.slice(i + 1, close);
    out += ch === '(' ? `(?:${escRe(inner)})?` : (PARAMS[inner] ?? '.*');
    i = close + 1;
  }
  return out;
}

const PARAMS = {
  string: `(?:"[^"]*"|'[^']*')`,
  int: '-?\\d+',
  float: '-?\\d*\\.?\\d+',
  word: '[^\\s]+',
};

/** Expresión de Cucumber ("agrega {string} al carrito") a RegExp. Soporta {string} {int} {float} {word} {} (opcional) y a/b. */
export function cucumberToRegExp(expr) {
  const out = String(expr)
    .split(' ')
    .map((w) => wordToRe(w))
    .join(' ');
  return new RegExp(`^${out}$`);
}

function escRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const isCallEnd = (line) => ['})', '});'].includes(String(line).replace(/\s+/g, ''));

/** Definiciones Given/When/Then de un archivo de pasos con su línea y el bloque de código (hasta el cierre `});`). */
export function parseStepDefs(source, file) {
  const text = String(source ?? '');
  const lines = text.split('\n');
  const defs = [];
  for (const m of text.matchAll(STEP_CALL)) {
    let i = m.index + m[0].length;
    while (/\s/.test(text[i] ?? '')) i += 1;
    const lit = readLiteral(text, i);
    if (!lit) continue;
    const line = text.slice(0, m.index).split('\n').length;
    let end = line;
    while (end < lines.length && end - line < 60 && !isCallEnd(lines[end - 1])) end += 1;
    let regex;
    try {
      regex = lit.regex ? new RegExp(lit.value) : cucumberToRegExp(lit.value.replace(/\\(.)/g, '$1'));
    } catch {
      regex = null;
    }
    defs.push({
      keyword: m[1],
      pattern: lit.value,
      regex,
      file,
      line,
      end,
      code: lines.slice(line - 1, end).join('\n'),
    });
  }
  return defs;
}

/** Texto de un paso sin su palabra clave ("Cuando inicia sesión como "x"" -> "inicia sesión como "x""). */
export function stepText(step) {
  const line = String(step ?? '').trim();
  const s = stepOf(line);
  return s ? s.rest.trim() : line;
}

/** La definición que implementa un paso de Gherkin, o null si falta (bddgen la reportaría como faltante). */
export function matchStep(step, defs) {
  const text = stepText(step);
  return defs.find((d) => d.regex && d.regex.test(text)) || null;
}

// ---------------------------------------------------------------- CI en vivo y logs

/** Progreso de una ejecución de Actions a partir de sus jobs y pasos. */
export function runProgress(run) {
  const jobs = run?.jobs || [];
  const steps = jobs.flatMap((j) => j.steps || []);
  const done = steps.filter((s) => s.status === 'completed').length;
  const failed = jobs.filter((j) => j.conclusion === 'failure').length;
  const current = jobs
    .filter((j) => j.status === 'in_progress')
    .map((j) => {
      const step = (j.steps || []).find((s) => s.status === 'in_progress');
      return step ? `${j.name} › ${step.name}` : j.name;
    });
  return {
    jobs: jobs.length,
    jobsDone: jobs.filter((j) => j.status === 'completed').length,
    failed,
    steps: steps.length,
    stepsDone: done,
    pct: steps.length ? Math.round((done / steps.length) * 100) : run?.status === 'completed' ? 100 : 0,
    current,
  };
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s?/;
// eslint-disable-next-line no-control-regex -- quitar códigos de color ANSI del log
const ANSI = /\u001b\[[0-9;]*m/g;

/**
 * Líneas de un log de GitHub Actions listas para pintar: sin colores ANSI, con su hora aparte y su tipo
 * (group, error, warning, pass, fail, cmd o normal). `filter` deja solo las que contienen ese texto.
 */
export function parseLog(text, { filter = '', onlyProblems = false } = {}) {
  const needle = filter.trim().toLowerCase();
  return String(text ?? '')
    .split(/\r?\n/)
    .map((raw, i) => {
      const ts = TIMESTAMP.exec(raw)?.[0]?.trim() || '';
      let line = raw.replace(TIMESTAMP, '').replace(ANSI, '');
      let kind = 'normal';
      if (line.startsWith('##[group]')) {
        kind = 'group';
        line = line.slice(9);
      } else if (line.startsWith('##[endgroup]')) return null;
      else if (line.startsWith('##[error]')) {
        kind = 'error';
        line = line.slice(9);
      } else if (line.startsWith('##[warning]')) {
        kind = 'warning';
        line = line.slice(11);
      } else if (/^\s*(✓|✔|ok \d+)/.test(line)) kind = 'pass';
      else if (/^\s*(?:✘|✗|×|not ok \d)/.test(line) || /\d failed\b|Error:|FAILED/.test(line)) kind = 'fail';
      else if (/^\[command\]|^\s*\$ /.test(line)) kind = 'cmd';
      return { n: i + 1, ts, text: line, kind };
    })
    .filter(Boolean)
    .filter((l) => !onlyProblems || ['error', 'warning', 'fail'].includes(l.kind))
    .filter((l) => !needle || l.text.toLowerCase().includes(needle));
}

/** Duración legible entre dos fechas ISO (o hasta ahora). */
export function elapsed(from, to) {
  if (!from) return '';
  const ms = Math.max(0, (to ? Date.parse(to) : Date.now()) - Date.parse(from));
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** Pasos (línea y texto) dentro de un bloque de featureBlocks: Dado/Cuando/Entonces/Y… sin tablas ni docstrings. */
export function blockSteps(text, block) {
  if (!block) return [];
  const lines = String(text ?? '').split('\n');
  const out = [];
  for (let n = block.line + 1; n <= block.end; n++) {
    const line = lines[n - 1] ?? '';
    if (stepOf(line)) out.push({ line: n, text: line.trim() });
  }
  return out;
}

const TS_KEYWORDS = new Set(
  'async await const let var function return if else for of in new throw try catch import from export default class extends interface type readonly private public this true false null undefined'.split(
    ' ',
  ),
);

/** Fin de una cadena que empieza en line[i] (comilla incluida), o el final de la línea. */
function stringEnd(line, i) {
  const q = line[i];
  let j = i + 1;
  while (j < line.length && line[j] !== q) j += line[j] === '\\' ? 2 : 1;
  return Math.min(line.length, j + 1);
}

function highlightLine(line) {
  let html = '';
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '/' && line[i + 1] === '/') {
      html += `<span class="c-com">${esc(line.slice(i))}</span>`;
      break;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const end = stringEnd(line, i);
      html += `<span class="c-str">${esc(line.slice(i, end))}</span>`;
      i = end;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*|^\d+(?:\.\d+)?/.exec(line.slice(i))?.[0];
    if (word) {
      const cls = /^\d/.test(word) ? 'c-num' : TS_KEYWORDS.has(word) ? 'c-kw' : '';
      html += cls ? `<span class="${cls}">${word}</span>` : word;
      i += word.length;
      continue;
    }
    html += esc(ch);
    i += 1;
  }
  return html;
}

/**
 * Resaltado mínimo de TypeScript/JavaScript (comentarios, cadenas, palabras clave, números) para el visor de código.
 * Devuelve una línea HTML por línea del texto.
 */
export function highlightCode(text) {
  return String(text ?? '')
    .split('\n')
    .map(highlightLine);
}

/** Fixtures que usa una definición de paso: `async ({ loginPage, ctx }, alias) =>` -> ['loginPage', 'ctx']. */
export function fixtureNames(code) {
  const m = /\(\s*\{([^}]*)\}/.exec(String(code ?? ''));
  if (!m) return [];
  return m[1]
    .split(',')
    .map((x) => x.split(':')[0].trim())
    .filter((x) => /^[A-Za-z_$][\w$]*$/.test(x));
}

/** Une una ruta relativa de import a la carpeta del archivo ('src/steps' + '../pages/LoginPage' -> 'src/pages/LoginPage'). */
export function joinPath(dir, rel) {
  const out = dir.split('/').filter(Boolean);
  for (const seg of rel.split('/')) {
    if (seg === '..') out.pop();
    else if (seg !== '.' && seg) out.push(seg);
  }
  return out.join('/');
}

/**
 * Fixtures de playwright-bdd declaradas en src/steps/fixtures.ts -> { loginPage: { className, file } }, para enlazar
 * cada paso con el page object o cliente de API que usa. `files` es la lista de rutas del repo.
 */
export function parseFixtures(source, files, fixturesPath = 'src/steps/fixtures.ts') {
  const text = String(source ?? '');
  const dir = fixturesPath.slice(0, fixturesPath.lastIndexOf('/'));
  const classFile = {};
  for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)) {
    if (!m[2].startsWith('.')) continue;
    const base = joinPath(dir, m[2]);
    const file = [base, `${base}.ts`, `${base}.js`, `${base}/index.ts`].find((f) => files.includes(f));
    for (const name of m[1].split(',')) {
      const cls = name
        .replace(/^\s*type\s+/, '')
        .split(' as ')
        .pop()
        .trim();
      if (cls && file) classFile[cls] = file;
    }
  }
  const map = {};
  for (const raw of text.split('\n')) {
    const m = /^(\w+): ?([A-Z]\w*);$/.exec(raw.trim());
    if (m && classFile[m[2]]) map[m[1]] = { className: m[2], file: classFile[m[2]] };
  }
  return map;
}
