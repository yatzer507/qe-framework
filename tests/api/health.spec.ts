import { test, expect } from '../../src/fixtures/test';

/** Prueba de humo de API de ejemplo. Las suites de API completas llegan en el paso 2. */
test.describe('API - disponibilidad', () => {
  test('el servicio responde @smoke', async ({ api }) => {
    const body = await api.json<{ status: string }>(await api.get('/test'));
    expect(body.status).toBe('ok');
  });
});
