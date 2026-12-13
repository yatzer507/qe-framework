# Pruebas de rendimiento (k6)

Base lista para el paso 3. Requiere [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) instalado (no es un paquete de npm).

```text
k6/
├── config/      # perfiles de carga (smoke, load, stress, spike, soak), umbrales y entornos
├── lib/         # validaciones y utilidades compartidas
├── scenarios/   # scripts de prueba
└── results/     # salidas (no se versionan)
```

```bash
k6 run k6/scenarios/smoke.js
k6 run -e TEST_ENV=staging -e PROFILE=stress k6/scenarios/smoke.js
```

## k6 2.x y agentes de IA

k6 vive en dos lugares, no en un repo aparte: aquí (`k6/`) están los escenarios genéricos del framework (smoke, load,
stress, spike, soak y breakpoint sobre un flujo de comprador) y en qalidai-tests (`perf/`) los scripts por historia de Jira
(`perf/<CLAVE>-<tema>.k6.js`), con trazabilidad por criterio y línea base. El CI valida cada script con `k6 inspect` antes de
correrlo.

El CI usa k6 **2.4.0**. Lo nuevo que aprovecha este repo y qalidai-tests:

| Novedad de k6 2.0                                | Cómo se usa aquí                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expect()` estilo Playwright (`k6-testing`)      | `setup()` del smoke valida el contrato antes de cargar: falla rápido si la API no responde bien. Durante la carga siguen los `check()` + thresholds, que no detienen la prueba y quedan como métricas.                                                                                                                                                                                                                                                                                         |
| `k6 x agent init claude-code`                    | Ya instaladas en `.claude/skills/` (11 skills oficiales, versión del agente v0.2.1): `k6-test-planner`, `k6-load-test`, `k6-smoke-test`, `k6-browser-test`, `k6-playwright-converter`, `k6-test-maintenance` (auditoría de buenas prácticas y migración), `k6-docs`, `k6-perf-test-website` y tres de Grafana Cloud k6 (`k6-manage`, `k6-cloud-investigate-test`, `k6-trend-analysis`) que solo aplican con una cuenta de Cloud. Para actualizarlas: `k6 x agent init claude-code` en la raíz. |
| `k6 x mcp`                                       | Servidor MCP (ya configurado en `.mcp.json`) para que el agente valide y ejecute scripts e inspeccione resultados.                                                                                                                                                                                                                                                                                                                                                                             |
| `k6 x docs`                                      | Documentación de k6 desde la terminal, útil para agentes sin acceso web.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Resumen JSON legible por máquinas                | `handleSummary` alimenta el dashboard y la trazabilidad por criterio de aceptación.                                                                                                                                                                                                                                                                                                                                                                                                            |
| Compatibilidad del módulo browser con Playwright | Permite reutilizar flujos de Playwright como pruebas de carga de navegador (skill `k6-playwright-converter`).                                                                                                                                                                                                                                                                                                                                                                                  |
