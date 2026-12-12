import * as allure from 'allure-js-commons';

/**
 * Atajos para enriquecer el reporte de Allure desde las pruebas.
 * Ejemplo: await tagTest({ epic: 'Compras', feature: 'Carrito', severity: 'critical' });
 */
export async function tagTest(meta: {
  epic?: string;
  feature?: string;
  story?: string;
  severity?: 'blocker' | 'critical' | 'normal' | 'minor' | 'trivial';
  owner?: string;
}): Promise<void> {
  if (meta.epic) await allure.epic(meta.epic);
  if (meta.feature) await allure.feature(meta.feature);
  if (meta.story) await allure.story(meta.story);
  if (meta.severity) await allure.severity(meta.severity);
  if (meta.owner) await allure.owner(meta.owner);
}

export { allure };
