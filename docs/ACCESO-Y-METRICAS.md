# Acceso por usuarios, vistas por rol y métricas PDLC

Este documento describe el login por usuarios del dashboard, los roles, la vista de liderazgo (varios equipos),
la vista de sprint para QE y las métricas por fase del ciclo de vida del producto (PDLC).

## Roles y permisos

| Rol                   | Para quién                   | Puede                                                  | No puede                          |
| --------------------- | ---------------------------- | ------------------------------------------------------ | --------------------------------- |
| Administración        | quien gestiona el tablero    | todo, incluidos usuarios y auditoría                   | dejar la plataforma sin admin     |
| Liderazgo             | líderes de uno o más equipos | ver métricas, código, portafolio y auditoría           | lanzar pruebas ni administrar     |
| Ingeniería de calidad | QE de un equipo              | ver métricas y código, lanzar ejecuciones y generación | ver otros equipos ni administrar  |
| Lectura               | interesados                  | ver métricas de sus equipos                            | ver código, lanzar ni administrar |

Los permisos son estos y cada rol trae un conjunto por defecto; administración puede personalizarlos por usuario:
`ver.metricas`, `ver.codigo`, `ver.portafolio`, `lanzar.ejecucion`, `lanzar.generacion`, `ver.auditoria`,
`gestionar.usuarios`. Además, cada usuario tiene una lista de equipos (o «todos»): un permiso solo vale sobre los
equipos asignados.

Quien decide es el Worker, no la página: sin sesión o sin permiso, las rutas de datos y de lanzamiento responden
401 o 403. Cambiar el rol, los permisos o los equipos de alguien, cambiar su contraseña o desactivarlo cierra sus
sesiones abiertas. Cada alta, cambio, inicio de sesión, bloqueo y lanzamiento queda en la auditoría.

Seguridad del login: contraseñas con PBKDF2-SHA256, sesión en cookie `HttpOnly` + `SameSite=Strict` que caduca a las
8 horas, bloqueo de 15 minutos tras 5 intentos fallidos y comprobación de origen en las peticiones que cambian algo.

## Activarlo (Cloudflare)

El control de acceso se activa solo cuando el Worker tiene la base D1 y el secreto de sesión. Sin ellos funciona como
antes (clave única `DASHBOARD_PASSWORD` para lanzar).

1. En los secrets del repo agrega `DASHBOARD_SESSION_SECRET` (texto aleatorio largo, por ejemplo
   `openssl rand -base64 48`), `DASHBOARD_ADMIN_USER` y `DASHBOARD_ADMIN_PASSWORD` (mínimo 10 caracteres).
2. El token `CLOUDFLARE_API_TOKEN` necesita permiso **D1: Edit** además de Workers.
3. Despliega con el workflow «Deploy dashboard» (manual, o solo al cambiar `dashboard/` en `main`). Sin
   `DASHBOARD_SESSION_SECRET` se despliega sin D1 y sin login. El despliegue crea la base `qe-dashboard`, aplica
   `dashboard/cloudflare/schema.sql` y sube los secrets.
4. Entra con el administrador inicial. La primera vez que alguien inicia sesión con esas credenciales y no hay
   usuarios, se crea la cuenta; después ya no se usan para nada. Crea el resto desde «Usuarios y permisos».

## Equipos y sprints

`dashboard/config/equipos.json` lista los equipos. Cada uno puede tener su `testsRepo` (el repo de pruebas cuya rama
`dashboard-data` publica `qa/*.json`) y su sprint. Los equipos con `"muestra": true` usan los datos de ejemplo de su
`snapshot` hasta que tengan repo propio: la página los marca como «muestra». Reemplaza los de ejemplo (Pagos y
Onboarding) por los equipos reales.

## Vistas

- **Sprint** (QE): el equipo activo, su semáforo con los motivos, indicadores clave, historias y qué atender.
- **Métricas PDLC**: todos los indicadores del equipo por fase, con meta, por qué importa y de dónde salen.
- **Vista de líderes**: una fila por equipo, el que más atención necesita primero, con totales del portafolio.
- **Usuarios y permisos** (administración): altas, cambios, equipos, permisos y auditoría.

## Métricas PDLC

Cada indicador responde una pregunta de una fase. Una meta no cumplida se pinta en amarillo o rojo; un indicador sin
fuente publicada aparece como **Sin dato** y no entra al semáforo (no se rellena con ceros).

| Fase                    | Indicador                                      | Meta     | Fuente                                         |
| ----------------------- | ---------------------------------------------- | -------- | ---------------------------------------------- |
| Descubrir y definir     | Preguntas de PRD sin resolver                  | 0        | `prd:revisar`                                  |
| Descubrir y definir     | Días de historia lista a pruebas diseñadas     | ≤ 2      | Jira (fechas de historia y subtareas `[Caso]`) |
| Diseñar                 | Criterios de aceptación cubiertos              | 100 %    | `coverage.json`                                |
| Diseñar                 | Historias de riesgo alto con prueba automática | 100 %    | `coverage.json`                                |
| Diseñar                 | Diferencias contra el diseño                   | 0        | `design:check`                                 |
| Desarrollar y verificar | Tasa de paso de la última ejecución            | ≥ 95 %   | `results.json`                                 |
| Desarrollar y verificar | Pruebas inestables                             | ≤ 2 %    | `estabilidad.json`                             |
| Desarrollar y verificar | Casos automatizados                            | ≥ 85 %   | `coverage.json`                                |
| Desarrollar y verificar | Duración de la regresión                       | ≤ 15 min | CI                                             |
| Liberar                 | Bugs críticos y altos abiertos                 | 0        | Jira                                           |
| Liberar                 | Bugs abiertos (todos)                          | ≤ 3      | Jira                                           |
| Operar y aprender       | Defectos escapados a producción                | 0        | Jira (bugs de producción)                      |
| Operar y aprender       | Días promedio para corregir un bug             | ≤ 3      | Jira (creado y resuelto)                       |

El semáforo del equipo es el peor entre estas reglas y el semáforo de salida (`release.json`): bug crítico abierto,
tasa de paso o cobertura fuera de meta, riesgo alto sin automatizar y defectos escapados. Las metas están en
`dashboard/public/js/pdlc.js` y son un punto de partida: ajústalas con tu línea base real.

### Lo que hoy no se publica

Del repo de pruebas ya salen cobertura, resultados, inestables y semáforo. Faltan por publicar: severidad de los bugs,
fechas de Jira (ciclo y corrección), preguntas de PRD abiertas, diferencias de diseño, duración de la regresión y
defectos escapados. Para equipos con repo propio aparecen como «Sin dato» hasta que `jira:sync` y el CI los
incluyan en `qa/*.json`; es el siguiente paso natural para llenar la vista de liderazgo con datos reales.

## Paso a AWS

Los usuarios se guardan detrás de una interfaz pequeña (`createD1Store` en `dashboard/cloudflare/auth.js`): migrar a
DynamoDB o RDS es escribir otro almacén con los mismos seis métodos. Roles, permisos y métricas son código puro en
`dashboard/public/js/access.js` y `pdlc.js`, sin dependencia de Cloudflare.
