/**
 * SPIKE: salto brusco de 10 a 300 usuarios y vuelta, para medir el impacto y la recuperación.
 *   k6 run -e API_BASE_URL=https://tu-api k6/scenarios/spike.js
 */
import { shopperFlow } from '../flows/shopper.js';
import { profiles } from '../config/options.js';
import { relaxedThresholds } from '../config/thresholds.js';
import { assertHeavyLoadAllowed } from '../config/env.js';
import { buildSummary } from '../lib/report.js';

export const options = { ...profiles.spike, thresholds: relaxedThresholds };
export function setup() {
  assertHeavyLoadAllowed('spike');
}
export default shopperFlow;
export const handleSummary = buildSummary('spike');
