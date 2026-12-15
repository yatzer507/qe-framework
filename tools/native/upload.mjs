#!/usr/bin/env node
/**
 * Sube tu .apk o .ipa a BrowserStack App Automate y muestra el id bs:// para reutilizarlo sin volver a subir.
 * El servicio de WebdriverIO también sube la app solo si NATIVE_APP_* es una ruta; este script sirve para fijar
 * una versión con custom_id (por ejemplo, la del sprint) y compartirla con el equipo y el CI.
 *
 * Uso: npm run native:upload -- ruta/a/app.apk [custom_id]
 * Necesita BROWSERSTACK_USERNAME y BROWSERSTACK_ACCESS_KEY.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const UPLOAD_URL = 'https://api-cloud.browserstack.com/app-automate/upload';
const [file, customId] = process.argv.slice(2);
const user = process.env.BROWSERSTACK_USERNAME;
const key = process.env.BROWSERSTACK_ACCESS_KEY;

if (!file || !/\.(apk|aab|ipa)$/i.test(file)) {
  console.error('Indica la ruta a un .apk, .aab o .ipa: npm run native:upload -- app.apk [custom_id]');
  process.exit(1);
}
if (!user || !key) {
  console.error('Faltan BROWSERSTACK_USERNAME y/o BROWSERSTACK_ACCESS_KEY.');
  process.exit(1);
}

const form = new FormData();
form.append('file', new Blob([await readFile(file)]), path.basename(file));
if (customId) form.append('custom_id', customId);

const response = await fetch(UPLOAD_URL, {
  method: 'POST',
  headers: { Authorization: `Basic ${Buffer.from(`${user}:${key}`).toString('base64')}` },
  body: form,
});
const body = await response.json().catch(() => ({}));
if (!response.ok || !body.app_url) {
  console.error(`BrowserStack rechazó la subida (HTTP ${String(response.status)}): ${JSON.stringify(body)}`);
  process.exit(1);
}
console.log(`App subida: ${body.app_url}${body.custom_id ? ` (custom_id: ${body.custom_id})` : ''}`);
console.log(
  `Úsala con NATIVE_APP_${file.toLowerCase().endsWith('.ipa') ? 'IOS' : 'ANDROID'}=${body.app_url}`,
);
