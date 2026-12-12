/**
 * LOAD: carga normal esperada (20 usuarios por 5 min). Valida los SLO del día a día.
 *   k6 run -e API_BASE_URL=https://tu-api k6/scenarios/load.js
 */
import { shopperFlow } from '../flows/shopper.js';
import { profiles } from '../config/options.js';
import { baseThresholds } from '../config/thresholds.js';
import { assertHeavyLoadAllowed } from '../config/env.js';
import { buildSummary } from '../lib/report.js';

export const options = { ...profiles.load, thresholds: baseThresholds };
export function setup() {
  assertHeavyLoadAllowed('load');
}
export default shopperFlow;
export const handleSummary = buildSummary('load');
