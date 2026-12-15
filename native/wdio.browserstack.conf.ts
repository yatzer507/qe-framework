import devices from './config/devices.json';
import { platform, resolveApp } from './config/app';
import { sharedConfig } from './wdio.shared.conf';

/**
 * Dispositivos reales en BrowserStack App Automate.
 * - Credenciales: BROWSERSTACK_USERNAME y BROWSERSTACK_ACCESS_KEY (nunca en el repo).
 * - App: NATIVE_APP_ANDROID / NATIVE_APP_IOS con la ruta a tu .apk/.ipa (el servicio la sube) o un bs://.
 * - Plataforma: NATIVE_PLATFORM=android|ios (una app por ejecución). Dispositivos: config/devices.json.
 * - Condiciones reales (opcionales, según tu plan): NATIVE_NETWORK_PROFILE (p. ej. 3g-umts-good, no-network),
 *   NATIVE_GPS ("lat,long") y NATIVE_GEO_IP (código de país, solo plan Enterprise).
 */
const user = process.env.BROWSERSTACK_USERNAME;
const key = process.env.BROWSERSTACK_ACCESS_KEY;
if (!user || !key) {
  throw new Error(
    'Faltan BROWSERSTACK_USERNAME y/o BROWSERSTACK_ACCESS_KEY (en .env o en los secrets del CI).',
  );
}

const target = platform();
const buildName = `qe-framework-nativo-${target}`;
const realConditions = {
  ...(process.env.NATIVE_NETWORK_PROFILE ? { networkProfile: process.env.NATIVE_NETWORK_PROFILE } : {}),
  ...(process.env.NATIVE_GPS ? { gpsLocation: process.env.NATIVE_GPS } : {}),
  ...(process.env.NATIVE_GEO_IP ? { geoLocation: process.env.NATIVE_GEO_IP } : {}),
};

export const config: WebdriverIO.Config = {
  ...sharedConfig,
  user,
  key,
  hostname: 'hub.browserstack.com',
  // Un dispositivo por paralelo de tu plan; súbelo si tienes más.
  maxInstances: Number(process.env.BROWSERSTACK_PARALLELS ?? 1),
  services: [
    [
      'browserstack',
      {
        app: resolveApp(target, true),
        buildIdentifier: process.env.BUILD_NUMBER ? `#${process.env.BUILD_NUMBER}` : '${DATE_TIME}',
        testObservability: true,
        testObservabilityOptions: { projectName: 'qe-framework', buildName },
        browserstackLocal: process.env.BROWSERSTACK_LOCAL === 'true',
      },
    ],
  ],
  capabilities: devices[target].map((device) => ({
    platformName: target === 'android' ? 'Android' : 'iOS',
    'appium:automationName': target === 'android' ? 'UiAutomator2' : 'XCUITest',
    'bstack:options': {
      deviceName: device.deviceName,
      platformVersion: device.platformVersion,
      projectName: 'qe-framework',
      buildName,
      deviceLogs: true,
      appiumLogs: true,
      networkLogs: true,
      video: true,
      ...realConditions,
    },
  })),
};
