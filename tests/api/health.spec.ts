import { test, expect } from '../../src/fixtures/test';

test.describe('API - disponibilidad', () => {
  test('el servicio responde @smoke', async ({ api }) => {
    const body = await api.json<{ status: string }>(await api.get('/test'));
    expect(body.status).toBe('ok');
  });
});
