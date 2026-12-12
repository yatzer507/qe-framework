/**
 * SOAK: 30 usuarios sostenidos por horas (SOAK_DURATION, por defecto 2h) para detectar fugas y degradación.
 *   k6 run -e API_BASE_URL=https://tu-api k6/scenarios/soak.js
 */
import { shopperFlow } from '../flows/shopper.js';
import { profiles } from '../config/options.js';
import { baseThresholds } from '../config/thresholds.js';
import { assertHeavyLoadAllowed } from '../config/env.js';
import { buildSummary } from '../lib/report.js';

export const options = { ...profiles.soak, thresholds: baseThresholds };
export function setup() {
  assertHeavyLoadAllowed('soak');
}
export default shopperFlow;
export const handleSummary = buildSummary('soak');
