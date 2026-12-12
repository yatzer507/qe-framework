/**
 * BREAKPOINT: aumenta la tasa de peticiones hasta que el sistema falla, para conocer su capacidad máxima.
 * Se corta solo cuando se superan los umbrales (abortOnFail).
 *   k6 run -e API_BASE_URL=https://tu-api k6/scenarios/breakpoint.js
 */
import { shopperFlow } from '../flows/shopper.js';
import { profiles } from '../config/options.js';
import { breakpointThresholds } from '../config/thresholds.js';
import { assertHeavyLoadAllowed } from '../config/env.js';
import { buildSummary } from '../lib/report.js';

export const options = { ...profiles.breakpoint, thresholds: breakpointThresholds };
export function setup() {
  assertHeavyLoadAllowed('breakpoint');
}
export default shopperFlow;
export const handleSummary = buildSummary('breakpoint');
