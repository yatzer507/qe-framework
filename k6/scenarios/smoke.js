/**
 * SMOKE: 1 usuario durante 30 s. Comprueba que el script y el sistema funcionan.
 * Es el único escenario seguro contra la API pública de demo y el que corre en cada PR.
 *   k6 run k6/scenarios/smoke.js
 */
import { shopperFlow } from '../flows/shopper.js';
import { profiles } from '../config/options.js';
import { baseThresholds } from '../config/thresholds.js';
import { buildSummary } from '../lib/report.js';

export const options = { ...profiles.smoke, thresholds: baseThresholds };
export default shopperFlow;
export const handleSummary = buildSummary('smoke');
