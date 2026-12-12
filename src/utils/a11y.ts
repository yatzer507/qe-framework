import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';

/** Etiquetas WCAG que se auditan por defecto (WCAG 2.1 nivel A y AA). */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/**
 * Corre axe sobre la página, adjunta el resultado al reporte y devuelve las violaciones.
 * `exclude` sirve para dejar fuera zonas de terceros que no controlamos.
 */
export async function scanA11y(
  page: Page,
  testInfo: TestInfo,
  options: { include?: string; exclude?: string[]; disableRules?: string[] } = {},
) {
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (options.include) builder = builder.include(options.include);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  if (options.disableRules?.length) builder = builder.disableRules(options.disableRules);

  const results = await builder.analyze();
  await testInfo.attach('axe-results', {
    body: JSON.stringify(results, null, 2),
    contentType: 'application/json',
  });
  return results.violations;
}

/** Resumen legible para el mensaje de error: regla, impacto y cuántos nodos fallan. */
export function summarize(violations: Awaited<ReturnType<typeof scanA11y>>): string[] {
  return violations.map((v) => `${v.id} [${v.impact}] ${v.nodes.length} nodo(s): ${v.help}`);
}
