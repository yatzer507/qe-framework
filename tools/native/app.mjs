#!/usr/bin/env node
/**
 * Baja la app de demostración de WebdriverIO (native-demo-app) a apps/, para probar el framework nativo
 * sin tener todavía la app propia. Con tu app no hace falta: define NATIVE_APP_ANDROID / NATIVE_APP_IOS.
 *
 * Uso: npm run native:app            (Android .apk)
 *      npm run native:app -- ios     (build de simulador iOS, .zip; solo sirve en macOS)
 */
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const VERSION = process.env.NATIVE_DEMO_VERSION ?? 'v2.2.0';
const RELEASES = 'https://github.com/webdriverio/native-demo-app/releases/download';
const FILES = {
  android: `android.wdio.native.app.${VERSION}.apk`,
  ios: `ios.simulator.wdio.native.app.${VERSION}.zip`,
};

const target = (process.argv[2] ?? 'android').toLowerCase();
if (!(target in FILES)) {
  console.error(`Plataforma desconocida "${target}". Usa android o ios.`);
  process.exit(1);
}

const appsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps');
const file = path.join(appsDir, FILES[target]);
if (existsSync(file)) {
  console.log(`Ya está: ${file}`);
  process.exit(0);
}
mkdirSync(appsDir, { recursive: true });
const url = `${RELEASES}/${VERSION}/${FILES[target]}`;
const response = await fetch(url);
if (!response.ok || !response.body) {
  console.error(`No se pudo bajar ${url} (HTTP ${String(response.status)})`);
  process.exit(1);
}
await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
console.log(`App de demostración lista: ${file}`);
