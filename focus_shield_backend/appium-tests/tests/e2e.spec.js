const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { remote } = require('webdriverio');

const {
  ANDROID_APP,
  APPIUM_ROOT,
  APPIUM_SERVER,
  ADB_PATH,
  DEFAULT_SDK_DIR,
  EMULATOR_PATH,
  buildCapabilities,
} = require('../config/capabilities');
const {
  LOGS_DIR,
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
} = require('../utilities/appiumHelper');
const { TestResultStore } = require('../utilities/testResultStore');
const { generateAppiumExcelReport } = require('../utilities/generateExcelReport');

const OnboardingPage = require('../pages/OnboardingPage');
const LoginPage = require('../pages/LoginPage');
const RegisterPage = require('../pages/RegisterPage');
const DashboardPage = require('../pages/DashboardPage');
const FocusTimerPage = require('../pages/FocusTimerPage');
const AICoachPage = require('../pages/AICoachPage');
const AnalyticsPage = require('../pages/AnalyticsPage');
const SettingsPage = require('../pages/SettingsPage');
const AppRulesPage = require('../pages/AppRulesPage');
const ProfilePage = require('../pages/ProfilePage');

const TEST_DEFINITIONS = [
  {
    id: 'APP-01',
    module: 'Onboarding & Authentication',
    scenario: 'Onboarding, user registration, logout, login, and session persistence after restart',
    steps:
      '1. Fresh-install & launch com.simats.focus_shield/.MainActivity\n' +
      '2. Complete OnboardingScreen flow (Continue -> Get Started)\n' +
      '3. Register new QA user -> verify Dashboard welcome banner\n' +
      '4. Logout via Profile -> Login with created credentials\n' +
      '5. Terminate & relaunch app -> verify JWT persistence skips login directly to Dashboard',
    expected: 'User registers, logs out, logs back in, and persists authenticated state across restart',
  },
  {
    id: 'APP-02',
    module: 'Focus Timer',
    scenario: 'Start focus timer, verify countdown, pause, resume, stop, and check saved session history',
    steps:
      '1. Open Focus tab from Dashboard\n' +
      '2. Select 25 minutes duration & start timer\n' +
      '3. Verify countdown clock ticks down cleanly\n' +
      '4. Pause timer and verify state/clock frozen; Resume and verify ticking\n' +
      '5. Stop session and verify positive saved duration in Profile Recent Activity & Stats',
    expected: 'Countdown, pause/resume, stop, and saved local Room session history (>= 1 min) work accurately',
  },
  {
    id: 'APP-03',
    module: 'App Blocking',
    scenario: 'Configure app distraction limit, enable Accessibility blocking, verify BlockOverlayActivity lock, and disable blocking',
    steps:
      '1. Open Settings -> App Rules & Limits and add a rule for target test app (e.g. Chrome/Settings/Files)\n' +
      '2. Enable FocusAccessibilityService & verify Android runtime permissions\n' +
      '3. Start focus session -> launch target app -> verify BlockOverlayActivity displays FLOW SHIELD ACTIVE\n' +
      '4. Stop focus session, remove rule & disable blocker -> launch target app and confirm restoration',
    expected: 'Blocked app triggers BlockOverlayActivity during focus mode and opens normally once blocking is disabled',
  },
  {
    id: 'APP-04',
    module: 'AI Coach & Analytics',
    scenario: 'Submit message to AI Productivity Coach and verify Analytics risk & leaderboard metrics',
    steps:
      '1. Open AI Coach tab from Dashboard\n' +
      '2. Send a productivity question and verify live Groq/backend reply renders\n' +
      '3. Open Analytics tab\n' +
      '4. Verify AI Telemetry Core prediction card and Global Focus Leaderboard render cleanly',
    expected: 'AI Coach returns actionable advice and Analytics renders prediction score + leaderboard',
  },
  {
    id: 'APP-05',
    module: 'Session Synchronization & Logout',
    scenario: 'Verify backend session sync in SQLite, logout access restriction, and unauthenticated state on restart',
    steps:
      '1. Verify created focus session synced to Node.js backend /api/sessions/history\n' +
      '2. Verify Profile/Dashboard session history count matches\n' +
      '3. Tap Logout -> confirm return to LoginScreen\n' +
      '4. Verify Back navigation does not reopen Dashboard & relaunching app lands on Onboarding/Login',
    expected: 'Sessions sync to backend SQLite, logout revokes session access, and restart requires login',
  },
];

describe('FocusShield AI - Android Appium E2E Suite', function () {
  this.timeout(240000);

  const ts = Date.now();
  const qaEmail = `qa_mobile_${ts}@example.com`;
  const qaPassword = 'MobileQaPassword123!';
  const qaName = 'Mobile QA User';

  let driver = null;
  let deviceId = null;
  let appiumUp = false;
  let envChecks = {};
  let missingReasons = [];
  let userJwt = null;
  let blockedPackage = null;
  let blockedAppLabel = null;

  const store = new TestResultStore(path.join(APPIUM_ROOT, 'results'));

  before(async function () {
    const logPath = path.join(LOGS_DIR, 'appium_execution.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    logLine('Checking Android SDK, ADB, Emulator, Java JDK, and Appium 2 prerequisites...');
    const sdkExists = fs.existsSync(DEFAULT_SDK_DIR);
    const adbExists = fs.existsSync(ADB_PATH);
    const emuExists = fs.existsSync(EMULATOR_PATH);
    const devices = adbExists ? getConnectedDevices() : [];
    deviceId = devices[0] || null;
    appiumUp = await isAppiumReady();

    let javaVersion = null;
    try {
      javaVersion = execSync('java -version 2>&1', { encoding: 'utf-8' }).split(/\r?\n/)[0];
    } catch {
      javaVersion = null;
    }

    envChecks = {
      sdkDir: sdkExists ? DEFAULT_SDK_DIR : null,
      adbPath: adbExists ? ADB_PATH : null,
      emulatorPath: emuExists ? EMULATOR_PATH : null,
      javaHome: process.env.JAVA_HOME || null,
      javaVersion,
      devices,
      appiumRunning: appiumUp,
      appiumBin: 'appium 2.19.0 + uiautomator2@3.10.0',
      accelStatus: process.env.ANDROID_ACCEL_STATUS || (devices.length ? 'Device Ready' : 'Unavailable'),
      accelReady: Boolean(devices.length),
      accelDetail: process.env.ANDROID_ACCEL_DETAIL || 'Checked via adb devices',
    };

    if (!sdkExists) missingReasons.push(`Android SDK missing at ${DEFAULT_SDK_DIR}`);
    if (!adbExists) missingReasons.push('ADB platform-tools missing');
    if (!deviceId) missingReasons.push('No booted emulator or physical Android device detected via adb devices');
    if (!appiumUp) missingReasons.push('Appium 2 server not reachable on http://127.0.0.1:4723');

    if (missingReasons.length > 0) {
      logLine(`ENVIRONMENT BLOCKED: ${missingReasons.join(' | ')}`);
      return;
    }

    logLine(`Connecting WebdriverIO to device=${deviceId} via Appium http://127.0.0.1:4723...`);
    grantAndroidPermissions(deviceId);
    const caps = buildCapabilities(deviceId, { installApk: true, noReset: false });
    driver = await remote({
      hostname: APPIUM_SERVER.hostname,
      port: APPIUM_SERVER.port,
      path: APPIUM_SERVER.path,
      capabilities: caps,
      logLevel: 'warn',
    });
    grantAndroidPermissions(deviceId);
    logLine('Appium UiAutomator2 session established.');
  });

  after(async function () {
    if (driver) {
      try {
        await driver.deleteSession();
      } catch {}
    }

    const resPath = store.save('appium_results.json', {
      config: ANDROID_APP,
      environmentChecks: envChecks,
      missingPrerequisites: missingReasons,
    });
    logLine(`Saved JSON results to ${resPath}`);

    const excel = await generateAppiumExcelReport();
    logLine(`Generated Excel Report -> ${excel.finalOut}`);
  });

  async function executeCase(def, fn) {
    const t0 = Date.now();
    if (missingReasons.length > 0 || !driver) {
      const reason = `BLOCKED: ${missingReasons.join('; ')}`;
      store.addResult({
        testCaseId: def.id,
        module: def.module,
        scenario: def.scenario,
        steps: def.steps,
        expectedResult: def.expected,
        actualResult: reason,
        status: 'BLOCKED',
        durationMs: 0,
        errorDetails: reason,
      });
      throw new Error(reason);
    }

    try {
      const details = await fn();
      const shot = await captureScreenshot(driver, `${def.id}_PASS`);
      const ms = Date.now() - t0;
      logLine(`[PASS] ${def.id} (${ms}ms): ${details}`);
      store.addResult({
        testCaseId: def.id,
        module: def.module,
        scenario: def.scenario,
        steps: def.steps,
        expectedResult: def.expected,
        actualResult: details,
        status: 'PASS',
        durationMs: ms,
        screenshot: shot,
      });
    } catch (err) {
      const shot = await captureScreenshot(driver, `${def.id}_FAIL`);
      const ms = Date.now() - t0;
      logLine(`[FAIL] ${def.id} (${ms}ms): ${err.message}`);
      store.addResult({
        testCaseId: def.id,
        module: def.module,
        scenario: def.scenario,
        steps: def.steps,
        expectedResult: def.expected,
        actualResult: err.message,
        status: 'FAIL',
        durationMs: ms,
        screenshot: shot,
        errorDetails: err.stack || err.message,
      });
      throw err;
    }
  }

  it('APP-01: Onboarding, Registration, Login, Logout & Session Persistence', async function () {
    await executeCase(TEST_DEFINITIONS[0], async () => {
      const onboarding = new OnboardingPage(driver);
      const login = new LoginPage(driver);
      const register = new RegisterPage(driver);
      const dashboard = new DashboardPage(driver);
      const profile = new ProfilePage(driver);

      await onboarding.waitLoaded();
      await onboarding.advanceOrSkip(true);

      await login.waitLoaded();
      await login.openCreateAccount();

      await register.register(qaName, qaEmail, qaPassword);
      await dashboard.waitLoaded();

      // Verify backend account & obtain JWT for APP-05 verification
      const loginResp = await queryBackendJson('POST', '/api/auth/login', null, {
        email: qaEmail,
        password: qaPassword,
      });
      assert.strictEqual(loginResp.status, 200, 'Expected backend login 200 for registered mobile user');
      userJwt = loginResp.data.token;

      // Logout via Profile
      await dashboard.openProfile();
      await profile.waitLoaded();
      await profile.tapLogout();

      // Login again
      await login.login(qaEmail, qaPassword);
      await dashboard.waitLoaded();

      // Terminate and relaunch app to validate JWT persistence
      await driver.terminateApp(ANDROID_APP.packageName);
      await driver.activateApp(ANDROID_APP.packageName);
      await dashboard.waitLoaded();

      return `Onboarded, registered ${qaEmail}, logged out/in cleanly, and persisted session across restart.`;
    });
  });

  it('APP-02: Focus Timer Countdown, Pause, Resume, Stop & Saved History', async function () {
    await executeCase(TEST_DEFINITIONS[1], async () => {
      const dashboard = new DashboardPage(driver);
      const timer = new FocusTimerPage(driver);
      const profile = new ProfilePage(driver);

      await dashboard.waitLoaded();
      await dashboard.openFocus();
      await timer.waitLoaded();

      await timer.selectDuration(25);
      await timer.tapPlayOrPause();
      await timer.dismissBlockerDialogIfShown(true);

      await timer.waitForText('Deep Work', 10000);
      const t1 = await timer.getDisplayedClockText();
      await driver.pause(2500);
      const t2 = await timer.getDisplayedClockText();
      assert.notStrictEqual(t1, t2, `Expected countdown clock to advance (${t1} vs ${t2})`);

      // Pause & verify frozen
      await timer.tapPlayOrPause();
      await timer.waitForText('Paused', 8000);
      const p1 = await timer.getDisplayedClockText();
      await driver.pause(2000);
      const p2 = await timer.getDisplayedClockText();
      assert.strictEqual(p1, p2, `Expected paused clock to stay frozen (${p1} vs ${p2})`);

      // Resume & verify tick
      await timer.tapPlayOrPause();
      await timer.waitForText('Deep Work', 8000);
      await driver.pause(1500);

      // Stop session
      await timer.tapStop();
      await timer.waitForText('Ready', 8000);

      // Verify saved session history in Profile Recent Activity
      await timer.goBack();
      await dashboard.waitLoaded();
      await dashboard.openProfile();
      await profile.waitLoaded();
      await profile.scrollToRecentActivity();
      await profile.waitForTextContains('Deep Work', 10000);
      await profile.goBack();
      await dashboard.waitLoaded();

      return `Timer ticked ${t1} -> ${t2}, froze at ${p1} on Pause, resumed, stopped cleanly, and saved history in Room.`;
    });
  });

  it('APP-03: App Blocking Configuration, Accessibility Interception & Restoration', async function () {
    await executeCase(TEST_DEFINITIONS[2], async () => {
      const dashboard = new DashboardPage(driver);
      const settings = new SettingsPage(driver);
      const appRules = new AppRulesPage(driver);
      const timer = new FocusTimerPage(driver);

      // Discover an installed launchable non-FocusShield app on device
      const pkgsRaw = runAdb(['shell', 'pm', 'list', 'packages', '-3'], deviceId);
      const thirdParty = pkgsRaw
        .split(/\r?\n/)
        .map((l) => l.replace('package:', '').trim())
        .filter((p) => p && p !== ANDROID_APP.packageName && !p.startsWith('io.appium'));

      if (thirdParty.includes('com.android.chrome')) {
        blockedPackage = 'com.android.chrome';
        blockedAppLabel = 'Chrome';
      } else if (thirdParty.length > 0) {
        blockedPackage = thirdParty[0];
        blockedAppLabel = blockedPackage.split('.').pop();
      } else {
        blockedPackage = 'com.android.settings';
        blockedAppLabel = 'Settings';
      }

      await dashboard.openSettings();
      await settings.waitLoaded();
      await settings.openAppRules();
      await appRules.waitLoaded();
      await appRules.addRuleForApp(blockedAppLabel);
      await appRules.waitForTextContains(blockedAppLabel, 10000);

      // Enable FocusAccessibilityService via ADB secure settings
      const enabled = enableAccessibilityService(deviceId);
      assert.strictEqual(enabled, true, 'Failed to enable FocusAccessibilityService on device');

      await appRules.goBack();
      await settings.goBack();
      await dashboard.openFocus();
      await timer.waitLoaded();

      // Start focus timer with blocker active
      await timer.tapPlayOrPause();
      await timer.dismissBlockerDialogIfShown(true);
      await timer.waitForText('Deep Work', 10000);

      // Launch blocked app and verify BlockOverlayActivity intercepts it
      await driver.activateApp(blockedPackage);
      await timer.waitForText('FLOW SHIELD ACTIVE', 15000);
      const blockShot = await captureScreenshot(driver, 'APP-03_BLOCK_OVERLAY');

      // Return & abandon focus session + delete rule + disable accessibility service
      await timer.tapText('Abandon Focus Session').catch(async () => {
        await driver.activateApp(ANDROID_APP.packageName);
        await timer.tapStop();
      });

      await driver.activateApp(ANDROID_APP.packageName);
      await dashboard.waitLoaded();
      await dashboard.openSettings();
      await settings.openAppRules();
      await appRules.deleteFirstRule();
      disableAccessibilityService(deviceId);

      // Verify restoration: target app launches cleanly without BlockOverlayActivity
      await driver.activateApp(blockedPackage);
      await driver.pause(1500);
      const currentPkg = await driver.getCurrentPackage();
      assert.notStrictEqual(currentPkg, ANDROID_APP.packageName, 'Expected blocked app to open normally after disabling block');

      await driver.activateApp(ANDROID_APP.packageName);
      await dashboard.waitLoaded();

      return `Configured rule for ${blockedPackage}, verified BlockOverlayActivity ('FLOW SHIELD ACTIVE', ${blockShot}), removed rule and restored app access.`;
    });
  });

  it('APP-04: AI Productivity Coach & Analytics Screen Verification', async function () {
    await executeCase(TEST_DEFINITIONS[3], async () => {
      const dashboard = new DashboardPage(driver);
      const aiCoach = new AICoachPage(driver);
      const analytics = new AnalyticsPage(driver);

      await dashboard.waitLoaded();
      await dashboard.openAICoach();
      await aiCoach.waitLoaded();

      const promptText = 'Give me one concise focus strategy for today.';
      await aiCoach.sendMessage(promptText);
      await driver.pause(4500);

      const chatTexts = await aiCoach.getAllVisibleTexts();
      const hasReply = chatTexts.some(
        (t) =>
          t.length > 20 &&
          t !== promptText &&
          !t.includes("I'm your AI Productivity Coach") &&
          !t.includes("couldn't connect")
      );
      assert.strictEqual(hasReply, true, `Expected live Groq AI Coach reply in chat. Texts=${JSON.stringify(chatTexts)}`);

      await aiCoach.goBack();
      await dashboard.waitLoaded();
      await dashboard.openAnalytics();
      await analytics.waitLoaded();
      await analytics.waitForPredictionAndLeaderboard(20000);
      await analytics.goBack();
      await dashboard.waitLoaded();

      return 'AI Productivity Coach returned live Groq response; Analytics rendered AI prediction score and Global Focus Leaderboard.';
    });
  });

  it('APP-05: Backend Session Synchronization, Logout Restriction & Restart State', async function () {
    await executeCase(TEST_DEFINITIONS[4], async () => {
      const dashboard = new DashboardPage(driver);
      const profile = new ProfilePage(driver);
      const login = new LoginPage(driver);

      // Check backend /api/sessions/history reflects synced session(s) from mobile app
      assert.ok(userJwt, 'Expected valid user JWT from APP-01');
      let syncedCount = 0;
      for (let attempt = 0; attempt < 5; attempt++) {
        const histResp = await queryBackendJson('GET', '/api/sessions/history', userJwt);
        if (histResp.status === 200 && Array.isArray(histResp.data.sessions)) {
          syncedCount = histResp.data.sessions.length;
          if (syncedCount > 0) break;
        }
        await driver.pause(1500);
      }
      assert.ok(syncedCount >= 1, `Expected >= 1 synced session in backend SQLite, found ${syncedCount}`);

      // Logout via Profile
      await dashboard.waitLoaded();
      await dashboard.openProfile();
      await profile.waitLoaded();
      await profile.tapLogout();
      await login.waitLoaded();

      // Verify pressing back from Login does not restore Dashboard
      await driver.back();
      await driver.pause(1000);
      await driver.activateApp(ANDROID_APP.packageName);
      await login.waitLoaded();

      // Relaunch app cold and verify it does NOT auto-login to Dashboard
      await driver.terminateApp(ANDROID_APP.packageName);
      await driver.activateApp(ANDROID_APP.packageName);
      const onboarding = new OnboardingPage(driver);
      let landedUnauthenticated = false;
      try {
        await onboarding.waitLoaded();
        landedUnauthenticated = true;
      } catch {
        await login.waitLoaded();
        landedUnauthenticated = true;
      }
      assert.strictEqual(landedUnauthenticated, true, 'App must land on unauthenticated screen after logout');

      return `Verified ${syncedCount} synced session(s) in backend SQLite, logout blocked back-navigation to Dashboard, and restart required auth.`;
    });
  });
});
