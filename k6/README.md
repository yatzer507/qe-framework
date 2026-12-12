# Pruebas de rendimiento (k6)

Base lista para el paso 3. Requiere [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) instalado (no es un paquete de npm).

```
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
