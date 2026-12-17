const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { ADB_PATH, ANDROID_APP, APPIUM_ROOT, APPIUM_SERVER } = require('../config/capabilities');

const LOGS_DIR = path.join(APPIUM_ROOT, 'logs');
const SCREENSHOTS_DIR = path.join(APPIUM_ROOT, 'screenshots');
fs.mkdirSync(LOGS_DIR, { recursive: true });
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

function nowStr() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function logLine(msg) {
  const line = `[${nowStr()}] ${msg}`;
  console.log(line);
  fs.appendFileSync(path.join(LOGS_DIR, 'appium_execution.log'), `${line}\n`, 'utf-8');
}

function runAdb(args, deviceId = null) {
  const fullArgs = deviceId ? ['-s', deviceId, ...args] : args;
  return execFileSync(ADB_PATH, fullArgs, { encoding: 'utf-8', timeout: 30000 }).trim();
}

function getConnectedDevices() {
  try {
    const out = execFileSync(ADB_PATH, ['devices'], { encoding: 'utf-8', timeout: 10000 });
    return out
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.trim())
      .filter((l) => l && /\tdevice$/.test(l))
      .map((l) => l.split('\t')[0]);
  } catch {
    return [];
  }
}

async function isAppiumReady() {
  return new Promise((resolve) => {
    const req = http.get(
      `http://${APPIUM_SERVER.hostname}:${APPIUM_SERVER.port}/status`,
      { timeout: 3000 },
      (res) => resolve(res.statusCode === 200)
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function captureScreenshot(driver, name) {
  const filePath = path.join(SCREENSHOTS_DIR, `${name}.png`);
  try {
    const b64 = await driver.takeScreenshot();
    fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
    return path.relative(path.resolve(APPIUM_ROOT, '..', '..'), filePath).replace(/\\/g, '/');
  } catch {
    return '';
  }
}

function grantAndroidPermissions(deviceId) {
  try {
    runAdb(['reverse', 'tcp:5000', 'tcp:5000'], deviceId);
  } catch {}
  const permissions = [
    'android.permission.POST_NOTIFICATIONS',
  ];
  for (const p of permissions) {
    try {
      runAdb(['shell', 'pm', 'grant', ANDROID_APP.packageName, p], deviceId);
    } catch {
      // Permission might not be required on lower API levels
    }
  }
  try {
    runAdb(['shell', 'appops', 'set', ANDROID_APP.packageName, 'GET_USAGE_STATS', 'allow'], deviceId);
  } catch {}
  try {
    runAdb(['shell', 'appops', 'set', ANDROID_APP.packageName, 'SYSTEM_ALERT_WINDOW', 'allow'], deviceId);
  } catch {}
}

function enableAccessibilityService(deviceId) {
  try {
    const current = runAdb(['shell', 'settings', 'get', 'secure', 'enabled_accessibility_services'], deviceId);
    const svc = ANDROID_APP.accessibilityService;
    if (!current || current === 'null') {
      runAdb(['shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', svc], deviceId);
    } else if (!current.includes(svc)) {
      runAdb(['shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', `${current}:${svc}`], deviceId);
    }
    runAdb(['shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1'], deviceId);
    return true;
  } catch {
    return false;
  }
}

function disableAccessibilityService(deviceId) {
  try {
    const current = runAdb(['shell', 'settings', 'get', 'secure', 'enabled_accessibility_services'], deviceId);
    if (current && current !== 'null') {
      const next = current
        .split(':')
        .filter((s) => s && s !== ANDROID_APP.accessibilityService)
        .join(':');
      runAdb(['shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', next || 'null'], deviceId);
    }
    return true;
  } catch {
    return false;
  }
}

function queryBackendJson(method, urlPath, token = null, body = null) {
  return new Promise((resolve, reject) => {
    const dataStr = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 5000,
        path: urlPath,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(dataStr ? { 'Content-Length': Buffer.byteLength(dataStr) } : {}),
        },
        timeout: 15000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw) });
          } catch {
            resolve({ status: res.statusCode, data: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (dataStr) req.write(dataStr);
    req.end();
  });
}

module.exports = {
  LOGS_DIR,
  SCREENSHOTS_DIR,
  nowStr,
  logLine,
  runAdb,
  getConnectedDevices,
  isAppiumReady,
  captureScreenshot,
  grantAndroidPermissions,
  enableAccessibilityService,
  disableAccessibilityService,
  queryBackendJson,
};
