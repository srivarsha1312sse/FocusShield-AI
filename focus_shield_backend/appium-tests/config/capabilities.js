const path = require('path');
const fs = require('fs');

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
const APPIUM_ROOT = path.resolve(__dirname, '..');
const APK_PATH = path.join(
  ROOT_DIR,
  'focus_shield',
  'app',
  'build',
  'intermediates',
  'apk',
  'debug',
  'app-debug.apk'
);

const DEFAULT_SDK_DIR =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');

const ADB_PATH = fs.existsSync(path.join(DEFAULT_SDK_DIR, 'platform-tools', 'adb.exe'))
  ? path.join(DEFAULT_SDK_DIR, 'platform-tools', 'adb.exe')
  : 'adb';

const EMULATOR_PATH = fs.existsSync(path.join(DEFAULT_SDK_DIR, 'emulator', 'emulator.exe'))
  ? path.join(DEFAULT_SDK_DIR, 'emulator', 'emulator.exe')
  : 'emulator';

const ANDROID_APP = {
  packageName: 'com.simats.focus_shield',
  mainActivity: '.MainActivity',
  blockOverlayActivity: '.ui.screens.focus.BlockOverlayActivity',
  accessibilityService: 'com.simats.focus_shield/.services.FocusAccessibilityService',
  foregroundTimerService: 'com.simats.focus_shield/.services.FocusTimerService',
  apkPath: APK_PATH,
};

const APPIUM_SERVER = {
  hostname: '127.0.0.1',
  port: 4723,
  path: '/',
};

const API_BASE_URL = process.env.API_URL || 'http://127.0.0.1:5000';

function buildCapabilities(deviceId, options = {}) {
  return {
    platformName: 'Android',
    'appium:automationName': 'UiAutomator2',
    'appium:deviceName': deviceId || process.env.ANDROID_UDID || 'Android Emulator',
    ...(deviceId ? { 'appium:udid': deviceId } : {}),
    'appium:appPackage': ANDROID_APP.packageName,
    'appium:appActivity': ANDROID_APP.mainActivity,
    'appium:appWaitActivity': '*',
    ...(options.installApk !== false && fs.existsSync(APK_PATH) ? { 'appium:app': APK_PATH } : {}),
    'appium:autoGrantPermissions': true,
    'appium:allowTestPackages': true,
    'appium:noReset': Boolean(options.noReset),
    'appium:fullReset': Boolean(options.fullReset),
    'appium:newCommandTimeout': 180,
    'appium:adbExecTimeout': 60000,
    'appium:uiautomator2ServerInstallTimeout': 90000,
  };
}

module.exports = {
  ROOT_DIR,
  APPIUM_ROOT,
  APK_PATH,
  DEFAULT_SDK_DIR,
  ADB_PATH,
  EMULATOR_PATH,
  ANDROID_APP,
  APPIUM_SERVER,
  API_BASE_URL,
  buildCapabilities,
};
