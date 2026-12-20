import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeGenerate } from '../public/js/qa-catalog.js';
import { engineInfo, jenkinsPayload } from '../public/js/jenkins.js';

test('el cuerpo para Jenkins imita el evento de Jira y lleva las historias', () => {
  const req = normalizeGenerate({
    keys: 'scrum-11 SCRUM-12',
    types: 'ui, api',
    phase: 'automatizacion',
    env: 'staging',
  });
  const p = jenkinsPayload(req);
  assert.equal(p.issue.key, 'SCRUM-11');
  assert.equal(p.issue.fields.status.name, 'Control de calidad');
  assert.deepEqual([p.keys, p.types, p.env], ['SCRUM-11 SCRUM-12', 'ui,api', 'staging']);
});

test('la fase de diseño equivale al estado Por hacer', () => {
  assert.equal(jenkinsPayload(normalizeGenerate({ keys: 'SCRUM-1' })).issue.fields.status.name, 'Por hacer');
});

test('una fase desconocida falla', () => {
  assert.throws(() => jenkinsPayload({ keys: 'SCRUM-1', phase: 'x' }), /Fase/);
});

test('el motor es Jenkins solo si hay URL de webhook', () => {
  assert.equal(engineInfo({}).engine, 'github');
  assert.equal(engineInfo({ JENKINS_WEBHOOK_URL: 'https://j.example/x' }).agent, 'Kiro CLI + Jenkins');
});
