import { resolveApp } from './config/app';
import { sharedConfig } from './wdio.shared.conf';

/**
 * iOS local: Appium 4 + XCUITest contra un simulador de Xcode (solo macOS).
 * Requisitos: Xcode, `npx appium driver install xcuitest` y `npm run native:app` (build de simulador .zip/.app).
 * Un .ipa solo sirve en un iPhone real o en BrowserStack.
 * Variables: IOS_DEVICE_NAME, IOS_PLATFORM_VERSION, NATIVE_APP_IOS.
 */
export const config: WebdriverIO.Config = {
  ...sharedConfig,
  port: 4723,
  services: [
    ['appium', { command: 'appium', args: { relaxedSecurity: true, log: './reports/native/appium.log' } }],
  ],
  capabilities: [
    {
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:deviceName': process.env.IOS_DEVICE_NAME ?? 'iPhone 16',
      ...(process.env.IOS_PLATFORM_VERSION
        ? { 'appium:platformVersion': process.env.IOS_PLATFORM_VERSION }
        : {}),
      'appium:app': resolveApp('ios'),
      'appium:autoAcceptAlerts': false,
      'appium:newCommandTimeout': 240,
      'appium:wdaLaunchTimeout': 240_000,
    },
  ],
};
