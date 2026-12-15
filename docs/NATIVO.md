# Pruebas de apps nativas e híbridas

Las apps nativas (`.apk`, `.aab`, `.ipa`) se prueban con **WebdriverIO + Appium 4**. Playwright solo maneja
navegadores, así que la parte nativa usa otro motor, pero con la misma forma de trabajo que la web: Screen Objects
(como los Page Objects), datos por alias, evidencia por prueba y el mismo reporte Allure.

## Dónde corre

| Destino                       | Comando                            | Para qué                                  |
| ----------------------------- | ---------------------------------- | ----------------------------------------- |
| Emulador Android (local o CI) | `npm run test:native`              | Cada PR en el CI (job **App nativa**)     |
| Simulador iOS (macOS)         | `npm run test:native:ios`          | Local o workflow **App nativa** en macOS  |
| Dispositivos reales           | `npm run test:native:browserstack` | BrowserStack App Automate (Android o iOS) |

## Estructura

```text
native/
├── config/
│   ├── app.ts                # qué app y qué plataforma (variables NATIVE_*)
│   ├── devices.json          # dispositivos reales de BrowserStack por plataforma
│   ├── users.json            # datos por alias (admite ${VARIABLE:-defecto})
│   └── messages.json         # textos que muestra la app
├── screens/                  # Screen Objects: los selectores viven solo aquí
├── specs/                    # pruebas (Mocha) con tags @native @smoke @regression
├── support/evidence.ts       # captura siempre y árbol de la pantalla si falla
├── wdio.shared.conf.ts       # común: reportes, tiempos, evidencia
├── wdio.android.conf.ts      # Appium local + UiAutomator2
├── wdio.ios.conf.ts          # Appium local + XCUITest (simulador)
└── wdio.browserstack.conf.ts # BrowserStack App Automate
tools/native/
├── app.mjs                   # baja la app de demostración (npm run native:app)
└── upload.mjs                # sube tu app a BrowserStack (npm run native:upload)
```

## Con la app de demostración

Mientras no esté la app propia se usa la app de demostración oficial de WebdriverIO
([native-demo-app v2.2.0](https://github.com/webdriverio/native-demo-app)): inicio de sesión, registro y
formularios.

```bash
npm run native:app            # baja el .apk a apps/ (no se versiona)
npm run test:native           # necesita un emulador encendido (adb devices) y ANDROID_HOME
```

## Con tu app (.apk / .ipa)

1. Pon la ruta en `.env`: `NATIVE_APP_ANDROID=/ruta/a/app.apk` o `NATIVE_APP_IOS=/ruta/a/app.ipa`.
   Las apps no se versionan (`apps/`, `*.apk`, `*.ipa` están en `.gitignore`).
2. Cambia los selectores de `native/screens/` y los textos de `native/config/messages.json` por los de tu app.
   Pide al equipo de desarrollo un `accessibilityLabel` (iOS) o `contentDescription`/`testID` (Android) en cada
   control: con eso `~id` funciona igual en las dos plataformas.
3. Para iOS: un **`.ipa` firmado** (desarrollo o ad-hoc) para dispositivos reales; BrowserStack lo vuelve a firmar.
   Para simulador se necesita el build `.app` (o `.zip`), no el `.ipa`.

## BrowserStack App Automate

1. Credenciales en `.env` o en los secrets del repo: `BROWSERSTACK_USERNAME`, `BROWSERSTACK_ACCESS_KEY`.
2. Sube la app una vez y guarda su id:

   ```bash
   npm run native:upload -- ruta/a/app.apk sprint-12
   # App subida: bs://abc123... (custom_id: sprint-12)
   ```

3. Corre en los dispositivos de `native/config/devices.json`:

   ```bash
   NATIVE_PLATFORM=android NATIVE_APP_ANDROID=bs://abc123 npm run test:native:browserstack
   NATIVE_PLATFORM=ios NATIVE_APP_IOS=bs://def456 npm run test:native:browserstack
   ```

   Si `NATIVE_APP_*` es una ruta local, el servicio de BrowserStack la sube solo.

4. En el CI: workflow **App nativa** (manual), con el id en el campo _app_ o en las variables de repo
   `NATIVE_APP_ANDROID` / `NATIVE_APP_IOS`.

### Condiciones reales

| Variable                 | Ejemplo        | Qué hace                                        | Plan            |
| ------------------------ | -------------- | ----------------------------------------------- | --------------- |
| `NATIVE_NETWORK_PROFILE` | `3g-umts-good` | Red lenta, con pérdida o sin red (`no-network`) | Pago            |
| `NATIVE_GPS`             | `8.98,-79.52`  | Ubicación GPS del dispositivo                   | Según plan      |
| `NATIVE_GEO_IP`          | `PA`           | Tráfico desde la IP de un país                  | Solo Enterprise |
| `BROWSERSTACK_PARALLELS` | `2`            | Dispositivos a la vez                           | Según paralelos |

Referencias: [simular red](https://www.browserstack.com/docs/app-automate/appium/test-real-user-conditions/simulate-network-conditions),
[WebdriverIO en App Automate](https://www.browserstack.com/docs/app-automate/appium/getting-started/nodejs/webdriverio/integrate-your-tests).

## Problemas conocidos

- Emulador Android recién encendido: puede mostrar "X no responde" encima de la app. `TabBar.open` lo cierra con
  "Esperar" (`NativeAlert.dismissSystemDialogs`).
- Acentos y eñes: UiAutomator2 no los escribe de forma fiable en un campo de React Native del emulador. Usa datos
  ASCII en los campos o pruébalos en dispositivos reales de BrowserStack.
- Un `beforeEach` que falla también deja captura y árbol de la pantalla (`afterHook`); en el CI el árbol sale en el log.

## Pruebas desde Jira

En `qalidai-tests` los escenarios nativos se escriben en los mismos `.feature` en español con el tag `@native`, y
los ejecuta WebdriverIO con Cucumber. La cobertura, el riesgo y las subtareas de Jira funcionan igual que en la web.
