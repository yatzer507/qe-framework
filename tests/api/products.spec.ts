import { test, expect } from '../../src/fixtures/test';
import { ProductListSchema, ProductSchema } from '../../src/api';
import { tagTest } from '../../src/utils/allure';

test.describe('API - Productos', () => {
  test.beforeEach(async () => {
    await tagTest({ epic: 'API', feature: 'Productos' });
  });

  test('lista productos y cumple el contrato @smoke @contract', async ({ productsApi }) => {
    const body = ProductListSchema.parse(await productsApi.json(await productsApi.list({ limit: 10 })));
    expect(body.products).toHaveLength(10);
    expect(body.total).toBeGreaterThan(10);
  });

  test('paginación con limit y skip @regression', async ({ productsApi }) => {
    const first = ProductListSchema.parse(
      await productsApi.json(await productsApi.list({ limit: 5, skip: 0 })),
    );
    const second = ProductListSchema.parse(
      await productsApi.json(await productsApi.list({ limit: 5, skip: 5 })),
    );
    expect(second.skip).toBe(5);
    const ids = new Set([...first.products, ...second.products].map((p) => p.id));
    expect(ids.size).toBe(10);
  });

  test('obtiene un producto por id @regression @contract', async ({ productsApi }) => {
    const product = ProductSchema.parse(await productsApi.json(await productsApi.byId(1)));
    expect(product.id).toBe(1);
  });

  test('un id inexistente devuelve 404 @regression', async ({ productsApi }) => {
    const res = await productsApi.byId(999999);
    expect(res.status()).toBe(404);
    expect((await res.json()).message).toMatch(/not found/i);
  });

  test('busca productos por texto @regression', async ({ productsApi }) => {
    const body = ProductListSchema.parse(await productsApi.json(await productsApi.search('phone')));
    expect(body.products.length).toBeGreaterThan(0);
    for (const p of body.products) {
      expect(`${p.title} ${p.description} ${p.category}`.toLowerCase()).toContain('phone');
    }
  });

  test('filtra por categoría @regression', async ({ productsApi }) => {
    const body = ProductListSchema.parse(await productsApi.json(await productsApi.byCategory('smartphones')));
    expect(body.products.every((p) => p.category === 'smartphones')).toBe(true);
  });

  test('crea, actualiza y elimina un producto (CRUD simulado) @regression', async ({ productsApi }) => {
    const created = await productsApi.json<{ id: number; title: string; price: number }>(
      await productsApi.create({ title: 'Producto QA', price: 99.5, category: 'qa' }),
      201,
    );
    expect(created).toMatchObject({ title: 'Producto QA', price: 99.5 });
    expect(created.id).toBeGreaterThan(0);

    // DummyJSON no persiste los cambios, así que actualizamos y borramos un producto existente
    const updated = await productsApi.json<{ id: number; title: string }>(
      await productsApi.update(1, { title: 'Título actualizado' }),
    );
    expect(updated).toMatchObject({ id: 1, title: 'Título actualizado' });

    const deleted = await productsApi.json<{ id: number; isDeleted: boolean }>(await productsApi.remove(1));
    expect(deleted).toMatchObject({ id: 1, isDeleted: true });
  });
});
