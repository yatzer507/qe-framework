import http from 'k6/http';
import { group, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { env } from '../config/env.js';
import { expectStatus } from '../lib/checks.js';
import { flowDuration, flowErrors, productsViewed } from '../lib/metrics.js';

const searchTerms = new SharedArray('search-terms', () => JSON.parse(open('../data/search-terms.json')));
const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** Tiempo de pensamiento aleatorio, como un usuario real. Se desactiva con -e THINK_TIME=0 */
function think(min = 1, max = 3) {
  if (__ENV.THINK_TIME === '0') return;
  sleep(min + Math.random() * (max - min));
}

/**
 * Flujo de un comprador: inicia sesión, navega el catálogo, busca y abre un producto.
 * Todos los escenarios (smoke, load, stress, spike, soak, breakpoint) reutilizan este flujo.
 */
export function shopperFlow() {
  const started = Date.now();
  let ok = true;
  const base = env.apiBaseUrl;

  let token;
  group('01 login', () => {
    const res = http.post(
      `${base}/auth/login`,
      JSON.stringify({ username: env.username, password: env.password, expiresInMins: 30 }),
      { headers: JSON_HEADERS, tags: { name: 'login' } },
    );
    ok = expectStatus(res, 200, 'login', { 'trae accessToken': (b) => !!b.accessToken }) && ok;
    token = res.status === 200 ? res.json('accessToken') : undefined;
  });
  think();

  let productIds = [];
  group('02 catálogo', () => {
    const skip = Math.floor(Math.random() * 5) * 20;
    const res = http.get(`${base}/products?limit=20&skip=${skip}&select=id,title,price`, {
      tags: { name: 'products_list' },
    });
    ok = expectStatus(res, 200, 'products_list', { 'trae productos': (b) => b.products.length > 0 }) && ok;
    if (res.status === 200) productIds = res.json('products').map((p) => p.id);
  });
  think();

  group('03 búsqueda', () => {
    const term = searchTerms[Math.floor(Math.random() * searchTerms.length)];
    const res = http.get(`${base}/products/search?q=${encodeURIComponent(term)}`, {
      tags: { name: 'search' },
    });
    ok = expectStatus(res, 200, 'search', { 'responde total': (b) => typeof b.total === 'number' }) && ok;
  });
  think();

  group('04 detalle de producto', () => {
    const id = productIds.length ? productIds[Math.floor(Math.random() * productIds.length)] : 1;
    const res = http.get(`${base}/products/${id}`, { tags: { name: 'product_detail' } });
    ok = expectStatus(res, 200, 'product_detail', { 'id correcto': (b) => b.id === id }) && ok;
    if (res.status === 200) productsViewed.add(1);
  });
  think();

  if (token) {
    group('05 perfil', () => {
      const res = http.get(`${base}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
        tags: { name: 'profile' },
      });
      ok = expectStatus(res, 200, 'profile') && ok;
    });
  }

  flowErrors.add(!ok);
  flowDuration.add(Date.now() - started);
}
