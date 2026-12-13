## Qué cambia

-

## Tipo de prueba o área

<!-- e2e, api, mobile, visual, a11y, k6, dashboard, ci -->

## Checklist del chapter de QA

- [ ] Selectores solo en page objects; aserciones web-first, sin esperas fijas
- [ ] Sin datos ni URLs en el código (config/env y fixtures de datos)
- [ ] Tags `@smoke` / `@regression` correctos
- [ ] k6: thresholds definidos y sin cargas pesadas contra servicios de demo
- [ ] `npm run check` pasa en local (ESLint + SonarJS, markdownlint, typecheck, prettier, unitarias del dashboard)
- [ ] Evidencia revisada en el reporte (capturas, trace o video de los fallos)
