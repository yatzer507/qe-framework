# Calidad del código

`npm run check` corre lo mismo que el job **Calidad de código** del CI.

| Herramienta                | Qué valida                                                                                            | Cuándo corre                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------ |
| ESLint + typescript-eslint | Reglas de Playwright y TypeScript                                                                     | pre-commit (archivos cambiados) y CI |
| eslint-plugin-sonarjs      | Complejidad cognitiva ≤ 20, ciclomática ≤ 20, anidamiento ≤ 4, parámetros ≤ 5, regex sin backtracking | pre-commit y CI                      |
| Prettier                   | Formato                                                                                               | pre-commit y CI                      |
| markdownlint-cli2          | Documentación                                                                                         | pre-commit y CI                      |
| secretlint                 | Credenciales filtradas en cualquier archivo                                                           | pre-commit y CI                      |
| commitlint                 | Commits convencionales `tipo(alcance): descripción`                                                   | commit-msg                           |
| actionlint                 | Workflows de GitHub Actions                                                                           | pre-commit (si está instalado) y CI  |
| npm audit                  | Dependencias con vulnerabilidades críticas                                                            | CI                                   |
| tsc                        | Tipos                                                                                                 | pre-push y CI                        |

Los hooks los instala `npm install` (script `prepare` de husky): `pre-commit` corre lint-staged, `commit-msg` corre commitlint y
`pre-push` corre typecheck, lint y las unitarias del dashboard.

## Excepciones justificadas

- `sonarjs/assertions-in-tests` está apagada en `tests/`: las aserciones viven en los métodos `expect*` de los page objects.
- `sonarjs/no-os-command-from-path` está apagada en `dashboard/server.js`, `dashboard/scripts/` y `tools/`: son herramientas locales y de
  CI que lanzan `npx` y `k6` desde el PATH del runner.

## Deuda técnica

Funciones que superan los umbrales y quedan marcadas con `eslint-disable` y el texto "deuda técnica":

| Archivo                          | Función                 | Cómo pagarla                                    |
| -------------------------------- | ----------------------- | ----------------------------------------------- |
| `dashboard/server.js`            | router HTTP y ejecución | dividir en un handler por ruta                  |
| `dashboard/cloudflare/worker.js` | `api`                   | tabla de rutas `{ 'GET /api/x': handler }`      |
| `dashboard/lib/summarize.js`     | recorrido de suites     | extraer el cálculo de estado por prueba         |
| `dashboard/scripts/ci.js`        | `publish`               | separar copia de reportes y escritura de índice |

Para listarlas: `grep -rn "deuda técnica" dashboard`.
