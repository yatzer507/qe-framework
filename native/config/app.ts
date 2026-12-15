import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Qué app se prueba y en qué plataforma.
 *
 * - NATIVE_PLATFORM: android (por defecto) o ios.
 * - NATIVE_APP_ANDROID / NATIVE_APP_IOS: ruta a tu .apk / .ipa (o .app/.zip de simulador), o un id de
 *   BrowserStack ya subido (bs://...) o su custom_id. Si no se define, se usa la app de demostración de
 *   WebdriverIO que baja `npm run native:app` a la carpeta apps/ (no se versiona).
 */
export type Platform = 'android' | 'ios';

export const DEMO_APP_VERSION = 'v2.2.0';
export const APPS_DIR = path.resolve(__dirname, '..', '..', 'apps');

export const DEMO_APPS: Record<Platform, string> = {
  android: `android.wdio.native.app.${DEMO_APP_VERSION}.apk`,
  // Build de simulador (solo local en macOS). BrowserStack necesita un .ipa firmado: usa NATIVE_APP_IOS.
  ios: `ios.simulator.wdio.native.app.${DEMO_APP_VERSION}.zip`,
};

export function platform(): Platform {
  const value = (process.env.NATIVE_PLATFORM ?? 'android').toLowerCase();
  if (value !== 'android' && value !== 'ios') {
    throw new Error(`NATIVE_PLATFORM="${value}" no es válido. Usa android o ios.`);
  }
  return value;
}

/** Un id de BrowserStack (bs://...) o un custom_id no es una ruta local. */
export const isCloudApp = (app: string): boolean => app.startsWith('bs://') || !/[./\\]/.test(app);

export function resolveApp(target: Platform, cloud = false): string {
  const fromEnv = process.env[`NATIVE_APP_${target.toUpperCase()}`];
  if (fromEnv) {
    if (isCloudApp(fromEnv)) return fromEnv;
    const file = path.resolve(fromEnv);
    if (!existsSync(file)) throw new Error(`No existe la app ${file} (NATIVE_APP_${target.toUpperCase()}).`);
    return file;
  }
  if (cloud && target === 'ios') {
    throw new Error(
      'Para iOS en BrowserStack define NATIVE_APP_IOS con tu .ipa firmado (desarrollo o ad-hoc) o su bs://.',
    );
  }
  const demo = path.join(APPS_DIR, DEMO_APPS[target]);
  if (!existsSync(demo)) {
    throw new Error(`No está la app de demostración ${demo}. Bájala con: npm run native:app`);
  }
  return demo;
}
