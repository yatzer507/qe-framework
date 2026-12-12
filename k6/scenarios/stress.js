/**
 * STRESS: escalones de 50, 100 y 200 usuarios para ver cómo se degrada el sistema y si se recupera.
 *   k6 run -e API_BASE_URL=https://tu-api k6/scenarios/stress.js
 */
import { shopperFlow } from '../flows/shopper.js';
import { profiles } from '../config/options.js';
import { relaxedThresholds } from '../config/thresholds.js';
import { assertHeavyLoadAllowed } from '../config/env.js';
import { buildSummary } from '../lib/report.js';

export const options = { ...profiles.stress, thresholds: relaxedThresholds };
export function setup() {
  assertHeavyLoadAllowed('stress');
}
export default shopperFlow;
export const handleSummary = buildSummary('stress');
