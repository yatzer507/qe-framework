/**
 * SMOKE: 1 usuario durante 30 s. Comprueba que el script y el sistema funcionan.
 * Es el único escenario seguro contra la API pública de demo y el que corre en cada PR.
 * setup() usa expect() de k6 2.x: si la API no responde bien, la prueba falla antes de empezar.
 *   k6 run k6/scenarios/smoke.js
 */
import http from 'k6/http';
import { expect } from 'https://jslib.k6.io/k6-testing/0.6.1/index.js';
import { env } from '../config/env.js';
import { shopperFlow } from '../flows/shopper.js';
import { profiles } from '../config/options.js';
import { baseThresholds } from '../config/thresholds.js';
import { buildSummary } from '../lib/report.js';

export const options = { ...profiles.smoke, thresholds: baseThresholds };
export default shopperFlow;

export function setup() {
  const res = http.get(`${env.apiBaseUrl}/products?limit=1`);
  expect(res.status).toBe(200);
  expect(res.json('total')).toBeGreaterThan(0);
}
export const handleSummary = buildSummary('smoke');
