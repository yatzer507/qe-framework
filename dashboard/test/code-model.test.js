import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blockSteps,
  cucumberToRegExp,
  elapsed,
  featureBlocks,
  fixtureNames,
  highlightCode,
  highlightGherkinLine,
  isAllowedSourcePath,
  joinPath,
  matchStep,
  parseFixtures,
  parseLog,
  parseStepDefs,
  runProgress,
  stepText,
} from '../public/js/code-model.js';

const FEATURE = `# language: es
@SCRUM-7
Característica: Carrito

  Antecedentes:
    Dado que el cliente inició sesión como "estandar"

  @AC1 @happy
  Escenario: Agregar un producto
    Cuando agrega "mochila" al carrito
    Entonces el contador muestra 1

  @AC2 @boundary
  Esquema del escenario: Cantidades <n>
    Cuando agrega <n> productos
    Y abre el carrito

    Ejemplos:
      | n |
      | 0 |
`;

const STEPS = `import { Given, When, Then } from './fixtures';

Given('que el cliente inició sesión como {string}', async ({ loginPage, inventoryPage }, alias: string) => {
  await loginPage.login(alias);
});

When("agrega {string} al carrito", async ({ inventoryPage }, name) => {
  await inventoryPage.add(name);
});

When(/^agrega (\\d+) productos$/, async ({ inventoryPage }, n) => {
  await inventoryPage.addMany(n);
});

Then('el contador muestra {int}', async ({ cartPage }, n: number) => {
  await cartPage.expectBadge(n);
});
`;

describe('isAllowedSourcePath', () => {
  test('acepta features, pasos, page objects y k6', () => {
    for (const p of [
      'features/SCRUM-7-carrito.feature',
      'src/steps/cart.steps.ts',
      'src/pages/LoginPage.ts',
      'perf/SCRUM-10.k6.js',
      'requirements/SCRUM-7.json',
    ])
      assert.equal(isAllowedSourcePath(p), true, p);
  });
  test('rechaza rutas fuera de las carpetas permitidas, ocultas o con ..', () => {
    for (const p of [
      '.env',
      'config/qa.env',
      'src/../.env',
      'src/.secret.ts',
      'features/x.env',
      'src',
      '../x.ts',
      'src//x.ts',
      null,
      'src/a\\b.ts',
    ])
      assert.equal(isAllowedSourcePath(p), false, String(p));
  });
  test('valor límite: más de 300 caracteres no se acepta', () => {
    assert.equal(isAllowedSourcePath(`src/${'a'.repeat(297)}.ts`), false);
    assert.equal(isAllowedSourcePath(`src/${'a'.repeat(290)}.ts`), true);
  });
});

describe('Gherkin', () => {
  test('featureBlocks encuentra antecedentes y escenarios con sus tags y quita vacías del final', () => {
    const blocks = featureBlocks(FEATURE);
    assert.deepEqual(
      blocks.map((b) => [b.kind, b.name, b.start, b.line, b.end]),
      [
        ['Característica', 'Carrito', 2, 3, 3],
        ['Antecedentes', '', 5, 5, 6],
        ['Escenario', 'Agregar un producto', 8, 9, 11],
        ['Esquema del escenario', 'Cantidades <n>', 13, 14, 20],
      ],
    );
  });
  test('blockSteps devuelve solo los pasos del bloque', () => {
    const blocks = featureBlocks(FEATURE);
    assert.deepEqual(
      blockSteps(FEATURE, blocks[3]).map((s) => s.text),
      ['Cuando agrega <n> productos', 'Y abre el carrito'],
    );
    assert.deepEqual(blockSteps(FEATURE, undefined), []);
  });
  test('resalta palabras clave, pasos, cadenas, parámetros, tags, tablas y comentarios', () => {
    assert.match(
      highlightGherkinLine('  Escenario: Pagar'),
      /<span class="g-kw">Escenario:<\/span><span class="g-title"> Pagar<\/span>/,
    );
    assert.match(
      highlightGherkinLine('    Cuando agrega "mochila"'),
      /g-step">Cuando<\/span> agrega <span class="g-str">&quot;mochila&quot;<\/span>/,
    );
    assert.match(highlightGherkinLine('    Cuando agrega <n>'), /g-param">&lt;n&gt;/);
    assert.match(highlightGherkinLine('  @AC1 @happy'), /g-tag">@AC1<\/span> <span class="g-tag">@happy/);
    assert.match(highlightGherkinLine('  | n | 0 |'), /g-pipe/);
    assert.match(highlightGherkinLine('# language: es'), /g-comment/);
    assert.equal(highlightGherkinLine('texto <b>'), 'texto &lt;b&gt;');
  });
  test('una comilla sin cerrar no se resalta como cadena', () => {
    assert.doesNotMatch(highlightGherkinLine('    Cuando escribe "abierta'), /g-str/);
  });
  test('stepText quita la palabra clave y conserva "que" (es parte del paso en español)', () => {
    assert.equal(stepText('Dado que el cliente entra'), 'que el cliente entra');
    assert.equal(stepText('  Y abre el carrito '), 'abre el carrito');
    assert.equal(stepText('sin palabra clave'), 'sin palabra clave');
  });
});

describe('definiciones de pasos', () => {
  const defs = parseStepDefs(STEPS, 'src/steps/cart.steps.ts');
  test('lee las cuatro definiciones con su línea y bloque de código', () => {
    assert.deepEqual(
      defs.map((d) => [d.keyword, d.line, d.end]),
      [
        ['Given', 3, 5],
        ['When', 7, 9],
        ['When', 11, 13],
        ['Then', 15, 17],
      ],
    );
    assert.match(defs[0].code, /loginPage\.login/);
  });
  test('matchStep une cada paso con su definición (cadenas, enteros y regex)', () => {
    assert.equal(matchStep('Dado que el cliente inició sesión como "estandar"', defs).line, 3);
    assert.equal(matchStep('Cuando agrega "mochila" al carrito', defs).line, 7);
    assert.equal(matchStep('Cuando agrega 3 productos', defs).line, 11);
    assert.equal(matchStep('Entonces el contador muestra 1', defs).line, 15);
    assert.equal(matchStep('Entonces el contador muestra uno', defs), null);
  });
  test('cucumberToRegExp: opcionales, alternativas y parámetros', () => {
    assert.ok(cucumberToRegExp('ve {int} producto(s)').test('ve 2 productos'));
    assert.ok(cucumberToRegExp('ve {int} producto(s)').test('ve 1 producto'));
    assert.ok(cucumberToRegExp('el botón está activo/inactivo').test('el botón está inactivo'));
    assert.ok(cucumberToRegExp('precio {float}').test('precio 9.99'));
    assert.ok(cucumberToRegExp('usuario {word}').test('usuario ana'));
    assert.ok(cucumberToRegExp('cualquier {}').test('cualquier cosa aquí'));
    assert.ok(!cucumberToRegExp('ve {int} productos').test('ve dos productos'));
    assert.ok(cucumberToRegExp('el total es $10.00').test('el total es $10.00'));
  });
  test('fixtureNames lee las fixtures desestructuradas', () => {
    assert.deepEqual(fixtureNames(defs[0].code), ['loginPage', 'inventoryPage']);
    assert.deepEqual(fixtureNames('() => {}'), []);
  });
  test('una definición con literal mal cerrado se ignora', () => {
    assert.equal(parseStepDefs("Given('sin cerrar\n", 'x.ts').length, 0);
  });
});

describe('fixtures y rutas', () => {
  const files = ['src/pages/LoginPage.ts', 'src/pages/ProductDetailPage.ts', 'src/api/services.ts'];
  const source = `import { LoginPage } from '../pages/LoginPage';
import { ProductDetailPage } from '../pages/ProductDetailPage';
import { AuthApi, type CartsApi as Carts } from '../api/services';
import { test } from 'playwright-bdd';
interface Fixtures {
  loginPage: LoginPage;
  productPage: ProductDetailPage;
  authApi: AuthApi;
  cartsApi: Carts;
  ctx: Record<string, unknown>;
}`;
  test('parseFixtures enlaza cada fixture con su archivo', () => {
    assert.deepEqual(parseFixtures(source, files), {
      loginPage: { className: 'LoginPage', file: 'src/pages/LoginPage.ts' },
      productPage: { className: 'ProductDetailPage', file: 'src/pages/ProductDetailPage.ts' },
      authApi: { className: 'AuthApi', file: 'src/api/services.ts' },
      cartsApi: { className: 'Carts', file: 'src/api/services.ts' },
    });
  });
  test('joinPath resuelve .. y .', () => {
    assert.equal(joinPath('src/steps', '../pages/./LoginPage'), 'src/pages/LoginPage');
  });
});

describe('código resaltado', () => {
  test('marca palabras clave, cadenas, comentarios y números y escapa HTML', () => {
    const [line] = highlightCode("const a = 'x<y>' + 2; // fin");
    assert.match(line, /<span class="c-kw">const<\/span>/);
    assert.match(line, /<span class="c-str">&#39;x&lt;y&gt;&#39;<\/span>/);
    assert.match(line, /<span class="c-num">2<\/span>/);
    assert.match(line, /<span class="c-com">\/\/ fin<\/span>/);
  });
  test('una cadena con comilla escapada no se corta', () => {
    const [line] = highlightCode("x('it\\'s')");
    assert.match(line, /c-str">&#39;it\\&#39;s&#39;</);
  });
});

describe('CI en vivo', () => {
  test('runProgress cuenta jobs, pasos y lo que corre ahora', () => {
    const run = {
      status: 'in_progress',
      jobs: [
        {
          name: 'quality',
          status: 'completed',
          conclusion: 'success',
          steps: [{ status: 'completed' }, { status: 'completed' }],
        },
        {
          name: 'tests (ui)',
          status: 'in_progress',
          steps: [
            { name: 'Setup', status: 'completed' },
            { name: 'Playwright', status: 'in_progress' },
          ],
        },
        { name: 'report', status: 'queued', conclusion: null, steps: [] },
      ],
    };
    assert.deepEqual(runProgress(run), {
      jobs: 3,
      jobsDone: 1,
      failed: 0,
      steps: 4,
      stepsDone: 3,
      pct: 75,
      current: ['tests (ui) › Playwright'],
    });
  });
  test('runProgress sin jobs: 100 si terminó, 0 si no', () => {
    assert.equal(runProgress({ status: 'completed' }).pct, 100);
    assert.equal(runProgress({ status: 'queued' }).pct, 0);
  });
  test('parseLog separa la hora, quita colores y clasifica las líneas', () => {
    const log = [
      '2026-12-13T16:00:00.1234567Z ##[group]Run npm test',
      '2026-12-13T16:00:01.0000000Z \u001b[32m  ✓ 1 [ui] carrito\u001b[39m',
      '2026-12-13T16:00:02.0000000Z   ✘ 2 [ui] checkout',
      '2026-12-13T16:00:03.0000000Z ##[error]Process completed with exit code 1.',
      '2026-12-13T16:00:04.0000000Z ##[endgroup]',
      '2026-12-13T16:00:05.0000000Z [command]/usr/bin/git log',
      'texto normal',
    ].join('\n');
    const lines = parseLog(log);
    assert.deepEqual(
      lines.map((l) => l.kind),
      ['group', 'pass', 'fail', 'error', 'cmd', 'normal'],
    );
    assert.equal(lines[0].text, 'Run npm test');
    assert.equal(lines[0].ts, '2026-12-13T16:00:00.1234567Z');
    assert.equal(lines[1].text, '  ✓ 1 [ui] carrito');
    assert.equal(parseLog(log, { onlyProblems: true }).length, 2);
    assert.deepEqual(
      parseLog(log, { filter: 'CHECKOUT' }).map((l) => l.n),
      [3],
    );
  });
  test('elapsed formatea segundos, minutos y horas', () => {
    const t0 = '2026-12-13T10:00:00Z';
    assert.equal(elapsed(t0, '2026-12-13T10:00:59Z'), '59 s');
    assert.equal(elapsed(t0, '2026-12-13T10:01:05Z'), '1 min 05 s');
    assert.equal(elapsed(t0, '2026-12-13T12:03:00Z'), '2 h 03 min');
    assert.equal(elapsed(null), '');
  });
});
