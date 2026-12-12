# Guía para agregar pruebas

## 1. Antes de empezar

- Usa `test` y `expect` de `src/fixtures/test`, nunca directamente de `@playwright/test`.
- Las pruebas describen **qué** hace el usuario; los Page Objects saben **cómo** (selectores y acciones).
- Una prueba no depende de otra: cada una prepara sus datos y puede correr sola y en paralelo.

## 2. Nueva página (Page Object)

1. Crea `src/pages/MiPagina.ts` extendiendo `BasePage` y define `path`.
2. Declara los localizadores en el constructor, preferiblemente con `getByTestId` o `getByRole`.
3. Agrega métodos de acción (`guardar()`, `buscar(texto)`) y de verificación (`expectGuardado()`). Los métodos `expect*` cuentan como aserciones para el lint.
4. Expórtala en `src/pages/index.ts` y agrega su fixture en `src/fixtures/test.ts`.

Las partes que se repiten entre páginas (cabecera, menú, modales) van en `src/pages/components/`.

## 3. Nueva prueba de UI

```ts
import { test, expect } from '../../src/fixtures/test';

test.describe('Mi funcionalidad', () => {
  test('hace algo importante @smoke', async ({ loggedInPage }) => {
    // ...
  });
});
```

- Archivo en `tests/e2e/<funcionalidad>.spec.ts` (o `.spec.js`).
- Agrega `@mobile` al título si también debe correr en los proyectos mobile.
- Para varios casos con la misma lógica, usa un arreglo de datos y un `for` (ver `tests/e2e/login.spec.ts`).

## 4. Nueva prueba de API

1. Agrega el contrato en `src/api/schemas/` con Zod.
2. Agrega el servicio en `src/api/services/` extendiendo `ApiClient` y su fixture.
3. En la prueba, valida status con `api.json(res, status)` y el contrato con `Schema.parse(...)`.

## 5. Nueva prueba visual

Crea la prueba en `tests/visual/` con `toHaveScreenshot('nombre.png')`. Al abrir el PR, el CI genera la línea base y la sube a tu rama. Oculta zonas variables (fechas, banners) con la opción `mask`.

## 6. Nueva página en accesibilidad

Agrega un caso en `tests/a11y/accessibility.spec.ts` que navegue a la página y llame a `scanA11y(page, testInfo)`.

## 7. Nuevo escenario de rendimiento

1. Si es un flujo nuevo, créalo en `k6/flows/` (usa `tags: { name: '...' }` en cada petición para tener métricas por endpoint).
2. Agrega sus umbrales por endpoint en `k6/config/thresholds.js`.
3. Crea el script en `k6/scenarios/` reutilizando un perfil de `k6/config/options.js` y `buildSummary('nombre')`.

## 8. Datos de prueba

- Datos fijos y conocidos: `src/data/*.json`.
- Datos únicos por ejecución: factories con Faker en `src/data/factories.ts`. Para reproducir un fallo con los mismos datos: `FAKER_SEED=123 npm test`.
- Secretos: nunca en el repo. Van en `.env` o en los secrets del CI.

## 9. Tags

| Tag           | Uso                                       |
| ------------- | ----------------------------------------- |
| `@smoke`      | Crítico y rápido; lo primero que se corre |
| `@regression` | Cobertura funcional completa              |
| `@mobile`     | También corre en emulación mobile         |
| `@contract`   | Valida el contrato de una API             |
| `@security`   | Controles de acceso y autenticación       |

## 10. Antes de abrir el PR

```bash
npm run lint && npm run typecheck && npm run format:check
npm run test:chromium
```

El CI corre el resto (todos los navegadores, mobile, API, visual, accesibilidad y k6 smoke).
