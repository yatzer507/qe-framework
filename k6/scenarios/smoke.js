/**
 * Script de humo de k6 (plantilla). Los escenarios de carga, estrés, picos y resistencia
 * llegan en el paso 3 reutilizando k6/config y k6/lib.
 *
 * Ejecutar: k6 run k6/scenarios/smoke.js
 *           k6 run -e TEST_ENV=staging -e PROFILE=load k6/scenarios/smoke.js
 */
import http from 'k6/http';
import { sleep } from 'k6';
import { env } from '../config/env.js';
import { defaultThresholds, pickProfile } from '../config/options.js';
import { expectOk } from '../lib/checks.js';

export const options = {
  ...pickProfile(),
  thresholds: defaultThresholds,
};

export default function () {
  const res = http.get(`${env.apiBaseUrl}/test`);
  expectOk(res, 'health');
  sleep(1);
}

export function handleSummary(data) {
  return { 'k6/results/summary.json': JSON.stringify(data, null, 2) };
}
