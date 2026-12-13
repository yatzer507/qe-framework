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

El CI usa k6 **2.4.0**. Lo nuevo que aprovecha este repo y qalidai-tests:

| Novedad de k6 2.0                                | Cómo se usa aquí                                                                                                                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `expect()` estilo Playwright (`k6-testing`)      | `setup()` del smoke valida el contrato antes de cargar: falla rápido si la API no responde bien. Durante la carga siguen los `check()` + thresholds, que no detienen la prueba y quedan como métricas.             |
| `k6 x agent init claude-code`                    | Instala en `.claude/skills/` las skills de k6 (planner, load, smoke, browser y conversor desde Playwright) para que Claude escriba pruebas idiomáticas. En qalidai-tests lo hace el workflow _Actualizar agentes_. |
| `k6 x mcp`                                       | Servidor MCP (ya configurado en `.mcp.json`) para que el agente valide y ejecute scripts e inspeccione resultados.                                                                                                 |
| `k6 x docs`                                      | Documentación de k6 desde la terminal, útil para agentes sin acceso web.                                                                                                                                           |
| Resumen JSON legible por máquinas                | `handleSummary` alimenta el dashboard y la trazabilidad por criterio de aceptación.                                                                                                                                |
| Compatibilidad del módulo browser con Playwright | Permite reutilizar flujos de Playwright como pruebas de carga de navegador (skill `k6-playwright-converter`).                                                                                                      |
