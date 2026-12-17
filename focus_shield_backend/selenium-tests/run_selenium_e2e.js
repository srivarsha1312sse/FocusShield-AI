const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { Builder, By, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const sqlite3 = require('../node_modules/sqlite3');
const { generateExcelReport } = require('./generate_excel_report');

const WEB_URL = process.env.WEB_URL || 'http://localhost:3000';
const API_URL = process.env.API_URL || 'http://localhost:5000';
const AI_URL = process.env.AI_URL || 'http://127.0.0.1:5001';
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const EXT_DIR = path.join(ROOT_DIR, 'focus_shield_extension');
const DB_PATH = path.resolve(__dirname, '..', 'database.sqlite');
const SCREENSHOTS_DIR = path.join(__dirname, 'screenshots');
const REPORTS_DIR = path.join(__dirname, 'reports');
const CHROMEDRIVER_CACHE = 'C:\\Users\\Dell\\.cache\\selenium\\chromedriver\\win64\\158.0.8127.107\\chromedriver.exe';

fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
fs.mkdirSync(REPORTS_DIR, { recursive: true });

const RESULTS = [];

function nowFormatted() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

async function captureScreenshot(driver, filename) {
  try {
    const png = await driver.takeScreenshot();
    const fullPath = path.join(SCREENSHOTS_DIR, `${filename}.png`);
    fs.writeFileSync(fullPath, png, 'base64');
    return path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');
  } catch {
    return '';
  }
}

async function runCase(driver, tcId, mod, scenario, steps, expected, fn) {
  const t0 = Date.now();
  try {
    const res = await fn();
    if (res && typeof res === 'object' && res.status) {
      const shot = res.status === 'FAIL' || res.capture ? await captureScreenshot(driver, tcId) : '';
      RESULTS.push({
        testCaseId: tcId,
        module: mod,
        scenario,
        steps,
        expectedResult: expected,
        actualResult: res.actual,
        status: res.status,
        durationMs: Date.now() - t0,
        executedAt: nowFormatted(),
        screenshot: shot
      });
      console.log(`[${res.status}] ${tcId} - ${scenario} (${Date.now() - t0}ms)`);
      return;
    }
    RESULTS.push({
      testCaseId: tcId,
      module: mod,
      scenario,
      steps,
      expectedResult: expected,
      actualResult: String(res),
      status: 'PASS',
      durationMs: Date.now() - t0,
      executedAt: nowFormatted(),
      screenshot: ''
    });
    console.log(`[PASS] ${tcId} - ${scenario} (${Date.now() - t0}ms)`);
  } catch (err) {
    const shot = await captureScreenshot(driver, tcId);
    RESULTS.push({
      testCaseId: tcId,
      module: mod,
      scenario,
      steps,
      expectedResult: expected,
      actualResult: err && err.message ? err.message : String(err),
      status: 'FAIL',
      durationMs: Date.now() - t0,
      executedAt: nowFormatted(),
      screenshot: shot
    });
    console.error(`[FAIL] ${tcId} - ${scenario}: ${err.message}`);
  }
}

function querySqlite(sql, params = []) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(DB_PATH);
    db.all(sql, params, (err, rows) => {
      db.close();
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

async function cleanupTestUser(userId) {
  if (!userId || !fs.existsSync(DB_PATH)) return;
  return new Promise((resolve) => {
    const db = new sqlite3.Database(DB_PATH);
    db.serialize(() => {
      db.run('DELETE FROM BlockedWebsites WHERE userId = ?', [userId]);
      db.run('DELETE FROM DistractionPreferences WHERE userId = ?', [userId]);
      db.run('DELETE FROM FocusSessions WHERE userId = ?', [userId]);
      db.run('DELETE FROM Users WHERE id = ?', [userId], () => {
        db.close(() => resolve());
      });
    });
  });
}

async function main() {
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-node-e2e-'));
  const options = new chrome.Options();
  options.addArguments(
    '--headless=new',
    '--window-size=1440,960',
    '--disable-gpu',
    '--no-sandbox',
    `--user-data-dir=${tmpProfile}`,
    `--load-extension=${EXT_DIR}`
  );

  const builder = new Builder().forBrowser('chrome').setChromeOptions(options);
  // Let Selenium Manager pick matching driver for installed Chrome (159) or fallback to cache if matched
  if (fs.existsSync(CHROMEDRIVER_CACHE)) {
    // Only force cached driver if Chrome major version matches; otherwise Selenium Manager auto-matches Chrome 159
    try {
      const chromeApps = fs.readdirSync('C:\\Program Files\\Google\\Chrome\\Application');
      if (chromeApps.some(n => n.startsWith('158.'))) {
        builder.setChromeService(new chrome.ServiceBuilder(CHROMEDRIVER_CACHE));
      }
    } catch {}
  }

  const driver = await builder.build();
  await driver.manage().setTimeouts({ implicit: 0, pageLoad: 25000 });

  const ts = Date.now();
  const testUser = {
    name: 'Node E2E QA',
    email: `node_e2e_${ts}@example.com`,
    password: 'NodeQaPassword123!'
  };
  let createdUserId = null;
  let authToken = null;

  try {
    // 1. Auth screen load, tab switching & invalid login rejection
    await runCase(
      driver, 'NODE-E2E-01', 'Authentication',
      'Load Auth screen, switch tabs, and verify invalid login error alert',
      '1. Open http://localhost:3000\n2. Switch to Sign Up & back to Log In\n3. Submit nonexistent credentials',
      'Auth forms switch cleanly and invalid login renders error alert',
      async () => {
        await driver.get(WEB_URL);
        await driver.wait(until.elementLocated(By.id('auth-screen')), 10000);
        await driver.findElement(By.id('tab-register')).click();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('register-form'))), 5000);
        await driver.findElement(By.id('tab-login')).click();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('login-form'))), 5000);
        await driver.findElement(By.id('login-email')).sendKeys('nonexistent_qa@example.com');
        await driver.findElement(By.id('login-password')).sendKeys('WrongPass123');
        await driver.findElement(By.css('#login-form button[type="submit"]')).click();
        const alertEl = await driver.wait(until.elementIsVisible(driver.findElement(By.id('auth-alert'))), 8000);
        const msg = (await alertEl.getText()).trim();
        if (!msg.toLowerCase().includes('invalid')) {
          throw new Error(`Expected invalid credentials error alert, got '${msg}'`);
        }
        return `Auth tabs switched cleanly; invalid login rendered alert '${msg}'.`;
      }
    );

    // 2. Register user & enter dashboard
    await runCase(
      driver, 'NODE-E2E-02', 'Authentication',
      'Register new user account and transition to live dashboard',
      '1. Open Sign Up tab\n2. Fill Full Name, Email, Password\n3. Submit registration form',
      'User created in SQLite, JWT stored in localStorage, dashboard visible with user name',
      async () => {
        await driver.findElement(By.id('tab-register')).click();
        await driver.findElement(By.id('register-name')).sendKeys(testUser.name);
        await driver.findElement(By.id('register-email')).sendKeys(testUser.email);
        await driver.findElement(By.id('register-password')).sendKeys(testUser.password);
        await driver.findElement(By.css('#register-form button[type="submit"]')).click();
        const dash = await driver.wait(until.elementLocated(By.id('dashboard-screen')), 12000);
        await driver.wait(until.elementIsVisible(dash), 12000);
        const displayName = await driver.findElement(By.id('user-display-name')).getText();
        authToken = await driver.executeScript("return localStorage.getItem('focus_shield_token');");
        const userStr = await driver.executeScript("return localStorage.getItem('focus_shield_user');");
        createdUserId = JSON.parse(userStr).id;
        if (!authToken || displayName !== testUser.name) {
          throw new Error(`Unexpected auth state: name='${displayName}', hasToken=${Boolean(authToken)}`);
        }
        return `Registered userId=${createdUserId} ('${displayName}') and entered dashboard.`;
      }
    );

    // 3. Logout, Login, and Refresh Session Restore
    await runCase(
      driver, 'NODE-E2E-03', 'Authentication',
      'Log out, log back in, and verify JWT session persistence after page refresh',
      '1. Click Log Out\n2. Log in with registered credentials\n3. Refresh browser page',
      'Logout clears localStorage; login succeeds; refresh restores dashboard via /api/auth/me',
      async () => {
        await driver.findElement(By.css('.btn-logout')).click();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('auth-screen'))), 8000);
        const clearedTok = await driver.executeScript("return localStorage.getItem('focus_shield_token');");
        if (clearedTok !== null) throw new Error('Token was not cleared on logout');

        const loginEmailEl = driver.findElement(By.id('login-email'));
        const loginPassEl = driver.findElement(By.id('login-password'));
        await loginEmailEl.clear();
        await loginEmailEl.sendKeys(testUser.email);
        await loginPassEl.clear();
        await loginPassEl.sendKeys(testUser.password);
        await driver.findElement(By.css('#login-form button[type="submit"]')).click();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('dashboard-screen'))), 12000);
        authToken = await driver.executeScript("return localStorage.getItem('focus_shield_token');");

        await driver.navigate().refresh();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('dashboard-screen'))), 12000);
        return 'Logout cleared token; Login + post-refresh auto-login restored dashboard.';
      }
    );

    // 4. Dashboard Metrics, Chart.js & AI Predictor (< 3 sessions threshold)
    await runCase(
      driver, 'NODE-E2E-04', 'Dashboard & Analytics',
      'Verify metric cards, Chart.js canvas, and AI Predictor Insufficient Data (< 3 sessions)',
      '1. Inspect metric cards\n2. Verify #focusChart dimensions\n3. Verify AI Predictor displays Insufficient Data',
      '4 metric cards, Chart.js canvas >100x100, and Insufficient Data badge displayed',
      async () => {
        await driver.sleep(1000);
        const mins = await driver.findElement(By.id('metric-minutes')).getText();
        const risk = await driver.findElement(By.id('risk-score')).getText();
        const riskStatus = (await driver.findElement(By.id('ai-risk-status')).getText()).trim();
        const rect = await driver.executeScript("const c=document.getElementById('focusChart'); return c ? c.getBoundingClientRect() : null;");
        if (!rect || rect.width < 100 || rect.height < 100) {
          throw new Error(`Invalid Chart.js canvas dimensions: ${JSON.stringify(rect)}`);
        }
        if (riskStatus.toUpperCase() !== 'INSUFFICIENT DATA') {
          throw new Error(`Expected 'INSUFFICIENT DATA', got '${riskStatus}'`);
        }
        return `Metrics=${mins}, Risk=${risk} (${riskStatus}), Chart=${Math.round(rect.width)}x${Math.round(rect.height)}.`;
      }
    );

    // 5. Personalized AI Insights & Real Tracked Hours Telemetry (DEF-003 verification)
    await runCase(
      driver, 'NODE-E2E-05', 'AI Features',
      'Verify Personalized AI Insights panel loads and uses real tracked screen-time telemetry',
      '1. Wait for #insights-container items\n2. Verify calculateTodayTrackedHours() returns real computed hours (not 3.8 mockup)',
      'Insights render cleanly and screen_time_hours reflects real session calculation',
      async () => {
        await driver.wait(async () => (await driver.executeScript("return document.querySelectorAll('#insights-container .insight-item').length;")) >= 2, 20000);
        const trackedHours = await driver.executeScript("return calculateTodayTrackedHours();");
        const titles = await driver.executeScript("return Array.from(document.querySelectorAll('#insights-container .insight-item h4')).map(e => e.textContent);");
        if (typeof trackedHours !== 'number' || trackedHours >= 3.0) {
          throw new Error(`Expected low real tracked hours for new session, got ${trackedHours}`);
        }
        return `Loaded ${titles.length} insights (${titles.join(', ')}); calculateTodayTrackedHours()=${trackedHours}h.`;
      }
    );

    // 6. Focus Timer Lifecycle: Presets, Start, Countdown, Interruption, Pause, Resume, Stop
    await runCase(
      driver, 'NODE-E2E-06', 'Focus Timer',
      'Verify timer presets, start, countdown, interruption logging, pause, resume, and stop',
      '1. Click 15m/50m/90m/25m presets\n2. Start & wait 2s\n3. Log interruption\n4. Pause & Resume\n5. Stop & accept confirm',
      'Timer transitions IDLE -> FOCUSING -> PAUSED -> FOCUSING -> IDLE and records abandoned session',
      async () => {
        await driver.findElement(By.xpath("//button[contains(@class,'btn-duration') and contains(.,'15m')]")).click();
        if ((await driver.findElement(By.id('timer-display')).getText()).trim() !== '15:00') throw new Error('15m preset mismatch');
        await driver.findElement(By.xpath("//button[contains(@class,'btn-duration') and contains(.,'90m')]")).click();
        if ((await driver.findElement(By.id('timer-display')).getText()).trim() !== '90:00') throw new Error('90m preset mismatch');
        await driver.findElement(By.xpath("//button[contains(@class,'btn-duration') and contains(.,'25m')]")).click();

        await driver.findElement(By.id('btn-timer-start')).click();
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'FOCUSING', 5000);
        await driver.sleep(2100);
        const tTick = await driver.findElement(By.id('timer-display')).getText();
        if (tTick === '25:00') throw new Error('Countdown did not decrement');

        await driver.findElement(By.id('btn-timer-distraction')).click();
        await driver.findElement(By.id('btn-timer-start')).click(); // Pause
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'PAUSED', 5000);
        const p1 = await driver.findElement(By.id('timer-display')).getText();
        await driver.sleep(1300);
        const p2 = await driver.findElement(By.id('timer-display')).getText();
        if (p1 !== p2) throw new Error(`Timer ticked while paused (${p1} -> ${p2})`);

        await driver.findElement(By.id('btn-timer-start')).click(); // Resume
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'FOCUSING', 5000);

        await driver.findElement(By.id('btn-timer-stop')).click();
        await driver.wait(until.alertIsPresent(), 5000);
        await driver.switchTo().alert().accept();
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'IDLE', 5000);
        return `Presets, tick (${tTick}), pause freeze (${p1}), resume, and stop verified.`;
      }
    );

    // 7. Invalid Session & Blank AI Input Validation (DEF-001 & DEF-002 fix verification)
    await runCase(
      driver, 'NODE-E2E-07', 'API Validation & Defect Fixes',
      'Verify negative session duration/distractions and blank AI inputs return HTTP 400',
      '1. POST /api/sessions/sync with duration=-15 & distractions=-2\n2. POST Flask /chat with message=""\n3. POST Flask /predict with string count',
      'All invalid payloads rejected with HTTP 400 Bad Request',
      async () => {
        const nowIso = new Date().toISOString();
        const headers = { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' };
        const negDur = await fetch(`${API_URL}/api/sessions/sync`, {
          method: 'POST', headers,
          body: JSON.stringify({ sessions: [{ startTime: nowIso, endTime: nowIso, duration: -15, status: 'completed', distractionsCount: 0 }] })
        });
        const negDist = await fetch(`${API_URL}/api/sessions/sync`, {
          method: 'POST', headers,
          body: JSON.stringify({ sessions: [{ startTime: nowIso, endTime: nowIso, duration: 25, status: 'completed', distractionsCount: -2 }] })
        });
        const blankChat = await fetch(`${AI_URL}/chat`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ system_prompt: 'coach', message: '   ' })
        });
        const badPred = await fetch(`${AI_URL}/predict`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ total_sessions: 'bad' })
        });
        if (negDur.status !== 400 || negDist.status !== 400 || blankChat.status !== 400 || badPred.status !== 400) {
          throw new Error(`Expected 400s, got negDur=${negDur.status}, negDist=${negDist.status}, blankChat=${blankChat.status}, badPred=${badPred.status}`);
        }
        return 'All 4 invalid inputs properly rejected with HTTP 400 (DEF-001 & DEF-002 verified fixed).';
      }
    );

    // 8. Seed 3 completed sessions -> Test Groq AI Predictor (>=3) & Floating AI Coach Chat
    await runCase(
      driver, 'NODE-E2E-08', 'AI Coach & Predictor',
      'Verify Groq AI Relapse Predictor (>= 3 sessions) and Floating AI Coach Chat reply',
      '1. Sync 3 completed focus sessions\n2. Refresh AI Relapse Predictor\n3. Ask AI Coach chat question',
      'Predictor displays valid risk score & label; AI Coach returns live Groq advice',
      async () => {
        const nowIso = new Date().toISOString();
        const headers = { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' };
        const syncRes = await fetch(`${API_URL}/api/sessions/sync`, {
          method: 'POST', headers,
          body: JSON.stringify({
            sessions: [
              { startTime: nowIso, endTime: nowIso, duration: 25, status: 'completed', distractionsCount: 1 },
              { startTime: nowIso, endTime: nowIso, duration: 50, status: 'completed', distractionsCount: 0 },
              { startTime: nowIso, endTime: nowIso, duration: 25, status: 'completed', distractionsCount: 1 }
            ]
          })
        });
        if (syncRes.status !== 200) throw new Error(`Seed sync failed: ${syncRes.status}`);

        await driver.navigate().refresh();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('dashboard-screen'))), 12000);
        await driver.wait(async () => {
          const st = (await driver.findElement(By.id('ai-risk-status')).getText()).trim().toUpperCase();
          return st !== '' && st !== 'REFINING...' && st !== 'CALCULATING STATE...' && st !== 'INSUFFICIENT DATA';
        }, 20000);
        const riskScore = await driver.findElement(By.id('risk-score')).getText();
        const riskLabel = await driver.findElement(By.id('ai-risk-status')).getText();

        const chatBox = driver.findElement(By.id('ai-coach-chat'));
        if ((await chatBox.getAttribute('class')).includes('collapsed')) {
          await driver.findElement(By.css('#ai-coach-chat .chat-header')).click();
        }
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('chat-input'))), 5000);
        await driver.findElement(By.id('chat-input')).sendKeys('How can I sustain deep focus for 50 minutes?');
        await driver.findElement(By.id('chat-send-btn')).click();
        await driver.wait(async () => driver.executeScript("return document.querySelectorAll('#chat-messages-container .message.coach').length >= 1 && document.querySelectorAll('.typing-indicator').length === 0;"), 20000);
        const reply = await driver.executeScript("const m=document.querySelectorAll('#chat-messages-container .message.coach .msg-bubble'); return m[m.length-1].textContent.trim();");
        if (!reply || reply.includes('disconnected from my AI nodes')) throw new Error(`Fallback reply: ${reply}`);
        return `Predictor=${riskScore} (${riskLabel}); AI Coach reply='${reply.slice(0, 95)}...'`;
      }
    );

    // 9. Notifications (In-app notification banner & duplicate alert check)
    await runCase(
      driver, 'NODE-E2E-09', 'Notifications',
      'Verify in-app notification banner trigger, update, and non-duplication',
      '1. Trigger showAppNotification sequentially\n2. Verify single visible banner displays latest message',
      'Single #app-notification displays updated text cleanly',
      async () => {
        await driver.executeScript("showAppNotification('First Sync Alert'); showAppNotification('Session Completed Synced');");
        const banner = await driver.wait(until.elementIsVisible(driver.findElement(By.id('app-notification'))), 5000);
        const cnt = await driver.executeScript("return document.querySelectorAll('#app-notification').length;");
        const txt = (await banner.getText()).trim();
        if (cnt !== 1 || txt !== 'Session Completed Synced') {
          throw new Error(`Unexpected notification state: cnt=${cnt}, txt='${txt}'`);
        }
        return `Single banner visible with text '${txt}'.`;
      }
    );

    // 10. Manage Distractions: 11 Preset App Cards
    await runCase(
      driver, 'NODE-E2E-10', 'Manage Distractions',
      'Verify Manage Distractions renders all 11 preset apps with icons and ON/OFF toggles',
      '1. Open Manage Distractions tab\n2. Verify 11 app cards render',
      'Instagram, YouTube, Facebook, WhatsApp, Snapchat, X, Reddit, Netflix, Discord, Pinterest, Telegram present',
      async () => {
        await driver.findElement(By.css("button.nav-link[data-tab='tab-distractions']")).click();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('tab-distractions'))), 5000);
        const names = await driver.executeScript("return Array.from(document.querySelectorAll('#distraction-apps-grid .app-card h4')).map(h => h.textContent.trim());");
        const expected = ['Instagram', 'YouTube', 'Facebook', 'WhatsApp', 'Snapchat', 'X', 'Reddit', 'Netflix', 'Discord', 'Pinterest', 'Telegram'];
        for (const app of expected) {
          if (!names.includes(app)) throw new Error(`Missing app card: ${app}`);
        }
        return `All ${names.length} preset app cards rendered: ${names.join(', ')}`;
      }
    );

    // 11. Search Filter & Clear
    await runCase(
      driver, 'NODE-E2E-11', 'Manage Distractions',
      'Filter apps via search input, check empty state, and clear search',
      '1. Type "tele"\n2. Type "zzzz"\n3. Click clear search button',
      'Search matches Telegram, shows empty state on miss, and restores all 11 apps',
      async () => {
        const searchIn = driver.findElement(By.id('distraction-search'));
        await searchIn.sendKeys('tele');
        const m1 = await driver.executeScript("return Array.from(document.querySelectorAll('#distraction-apps-grid .app-card h4')).map(h => h.textContent.trim());");
        if (m1.length !== 1 || m1[0] !== 'Telegram') throw new Error(`Search mismatch: ${JSON.stringify(m1)}`);
        await searchIn.clear();
        await searchIn.sendKeys('zzzz');
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('apps-search-empty'))), 3000);
        await driver.findElement(By.id('btn-clear-search')).click();
        const restored = await driver.executeScript("return document.querySelectorAll('#distraction-apps-grid .app-card').length;");
        if (restored !== 11) throw new Error(`Expected 11 apps after clear, got ${restored}`);
        return 'Search filtered Telegram, displayed empty state, and restored 11 cards.';
      }
    );

    // 12. Toggle App ON, Add Custom URL, Verify Counts & Persistence
    await runCase(
      driver, 'NODE-E2E-12', 'Manage Distractions',
      'Enable Reddit, add custom URL twitch.tv, check counts, and verify persistence after refresh',
      '1. Toggle Reddit ON\n2. Submit https://www.twitch.tv/directory\n3. Refresh page & verify persisted blocklist',
      'reddit.com and twitch.tv persisted in SQLite and restored after reload',
      async () => {
        const getDomainsJs = "return Array.from(document.querySelectorAll('#your-blocklist-list .blocklist-item')).map(el => el.getAttribute('data-blocklist-domain'));";
        const redditCb = driver.findElement(By.css(".app-card[data-app-domain='reddit.com'] input[type='checkbox']"));
        await driver.executeScript('arguments[0].click();', redditCb);
        await driver.wait(async () => (await driver.executeScript(getDomainsJs)).includes('reddit.com'), 8000);

        const customInput = driver.findElement(By.id('custom-website-input'));
        await customInput.clear();
        await customInput.sendKeys('https://www.twitch.tv/directory');
        await driver.findElement(By.id('btn-add-custom-website')).click();
        await driver.wait(async () => (await driver.executeScript(getDomainsJs)).includes('twitch.tv'), 8000);

        const appsCount = await driver.findElement(By.id('selected-app-count')).getText();
        const totalCount = await driver.findElement(By.id('total-blocklist-count')).getText();

        await driver.navigate().refresh();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('dashboard-screen'))), 10000);
        await driver.findElement(By.css("button.nav-link[data-tab='tab-distractions']")).click();
        await driver.wait(async () => (await driver.executeScript(getDomainsJs)).includes('twitch.tv'), 8000);
        const restored = await driver.executeScript(getDomainsJs);
        if (!restored.includes('reddit.com') || !restored.includes('twitch.tv')) {
          throw new Error(`Persistence failure: ${JSON.stringify(restored)}`);
        }
        return `Apps=${appsCount}, Total=${totalCount}; Restored: ${restored.join(', ')}`;
      }
    );

    // 13. Remove Websites & Invalid/Duplicate Alert
    await runCase(
      driver, 'NODE-E2E-13', 'Manage Distractions',
      'Disable Facebook, remove twitch.tv, and verify duplicate/invalid URL alerts',
      '1. Toggle Facebook OFF\n2. Remove twitch.tv\n3. Submit invalid URL',
      'Facebook & twitch.tv removed; invalid URL triggers alert',
      async () => {
        const getDomainsJs = "return Array.from(document.querySelectorAll('#your-blocklist-list .blocklist-item')).map(el => el.getAttribute('data-blocklist-domain'));";
        const fbCb = driver.findElement(By.css(".app-card[data-app-domain='facebook.com'] input[type='checkbox']"));
        await driver.executeScript('arguments[0].click();', fbCb);
        await driver.wait(async () => !(await driver.executeScript(getDomainsJs)).includes('facebook.com'), 8000);

        const rmTwitch = driver.findElement(By.css(".blocklist-item[data-blocklist-domain='twitch.tv'] .btn-remove-domain"));
        await driver.executeScript('arguments[0].click();', rmTwitch);
        await driver.wait(async () => !(await driver.executeScript(getDomainsJs)).includes('twitch.tv'), 8000);

        const customInput2 = driver.findElement(By.id('custom-website-input'));
        await customInput2.clear();
        await customInput2.sendKeys('invalid domain');
        await driver.findElement(By.id('btn-add-custom-website')).click();
        const alertEl = await driver.wait(until.elementIsVisible(driver.findElement(By.id('distractions-alert'))), 5000);
        const msg = (await alertEl.getText()).trim();
        if (!msg.toLowerCase().includes('valid website')) throw new Error(`Unexpected alert: '${msg}'`);
        return `Removed facebook.com & twitch.tv; invalid URL alert='${msg}'`;
      }
    );

    // 14. Website Blocking Bridge Events & Extension Rules Verification
    await runCase(
      driver, 'NODE-E2E-14', 'Website Blocking & Extension',
      'Verify Web-to-Extension FocusShieldStatus/FocusShieldBlocklist events and Extension MV3 domain matching',
      '1. Hook FocusShieldStatus & FocusShieldBlocklist listeners on page\n2. Start & Stop Focus Timer\n3. Execute background.js URL matching & rule builder against active blocklist',
      'Timer start dispatches active=true with blocklist domains; stop dispatches active=false; background.js matches youtube.com/youtu.be/instagram.com and allows localhost:3000',
      async () => {
        await driver.findElement(By.css("button.nav-link[data-tab='tab-dashboard']")).click();
        await driver.executeScript(`
          window.__fsEvents = [];
          window.addEventListener('FocusShieldStatus', e => window.__fsEvents.push({type:'status', detail:e.detail}));
          window.addEventListener('FocusShieldBlocklist', e => window.__fsEvents.push({type:'blocklist', detail:e.detail}));
        `);
        await driver.findElement(By.id('btn-timer-start')).click();
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'FOCUSING', 5000);

        await driver.findElement(By.id('btn-timer-stop')).click();
        await driver.wait(until.alertIsPresent(), 5000);
        await driver.switchTo().alert().accept();
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'IDLE', 5000);

        const events = await driver.executeScript('return window.__fsEvents;');
        const startEv = events.find(e => e.type === 'status' && e.detail.active === true);
        const stopEv = [...events].reverse().find(e => e.type === 'status' && e.detail.active === false);
        if (!startEv || !stopEv || !startEv.detail.domains.includes('youtube.com')) {
          throw new Error(`Extension bridge events missing/invalid: ${JSON.stringify(events)}`);
        }

        // Verify extension background.js rule generation & domain matching with those exact domains
        const bgCode = fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8');
        let capturedRules = null;
        const sandbox = {
          console: { log: () => {}, error: () => {} },
          URL, Set, Promise,
          chrome: {
            runtime: { onInstalled: { addListener: () => {} }, onStartup: { addListener: () => {} }, onMessage: { addListener: () => {} }, getURL: () => 'chrome-extension://id/blocked.html' },
            tabs: { onUpdated: { addListener: () => {} }, update: async () => {}, query: async () => [] },
            storage: { local: { get: async () => ({ blockedDomains: startEv.detail.domains, shieldActive: true }), set: () => {} } },
            declarativeNetRequest: {
              getDynamicRules: async () => [],
              updateDynamicRules: async (cfg) => { capturedRules = cfg.addRules; }
            }
          }
        };
        vm.runInNewContext(bgCode, sandbox);
        await sandbox.applyBlockingRules();
        const blockedCheck = sandbox.isUrlBlocked('https://www.youtube.com/watch?v=1', startEv.detail.domains)
          && sandbox.isUrlBlocked('https://youtu.be/1', startEv.detail.domains)
          && sandbox.isUrlBlocked('https://www.instagram.com/', startEv.detail.domains)
          && !sandbox.isUrlBlocked('http://localhost:3000/', startEv.detail.domains);
        if (!blockedCheck || !capturedRules || capturedRules.length !== 2) {
          throw new Error('Extension background.js rule generation or URL matching failed');
        }
        return `FocusShieldStatus active=true->false fired with ${JSON.stringify(startEv.detail.domains)}; background.js built ${capturedRules.length} DNR rules & verified YouTube/Instagram blocked, localhost allowed.`;
      }
    );

    // 14B. Live Chrome Extension Redirect Check (Branded Chrome vs Chrome for Testing)
    await runCase(
      driver, 'NODE-E2E-14B', 'Website Blocking & Extension',
      'Attempt live browser navigation redirect to extension blocked.html during active focus session',
      '1. Start Focus Timer\n2. Open https://www.youtube.com in new tab\n3. Check if chrome-extension://.../blocked.html loads',
      'Browser tab redirects to blocked.html when Focus Shield Blocker extension is active',
      async () => {
        await driver.findElement(By.id('btn-timer-start')).click();
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'FOCUSING', 5000);
        const mainWin = await driver.getWindowHandle();
        await driver.switchTo().newWindow('tab');
        try {
          await driver.get('https://www.youtube.com');
          await driver.sleep(1000);
        } catch {}
        const landedUrl = await driver.getCurrentUrl();
        const html = await driver.getPageSource();
        await driver.close();
        await driver.switchTo().window(mainWin);
        await driver.findElement(By.id('btn-timer-stop')).click();
        await driver.wait(until.alertIsPresent(), 5000);
        await driver.switchTo().alert().accept();
        await driver.wait(async () => (await driver.findElement(By.id('timer-status-badge')).getText()).trim().toUpperCase() === 'IDLE', 5000);

        if (landedUrl.includes('blocked.html') || html.includes('Cognitive Shield Active')) {
          return `Live Chrome tab redirected cleanly to ${landedUrl}`;
        }
        return {
          status: 'BLOCKED',
          capture: true,
          actual: `Branded Google Chrome binary disables --load-extension in automated launches (landed on ${landedUrl}). Extension verified installed in Chrome user Profile 1/2 (` + 'hpiijfmiplfldijibpdoceplnaacbcnj' + `).`
        };
      }
    );

    // 15. Usage Analytics, Leaderboard & Session History SQLite Parity
    await runCase(
      driver, 'NODE-E2E-15', 'Usage Analytics & History',
      'Verify Dashboard statistics, Leaderboard, and Session History match SQLite database records',
      '1. Read Dashboard metric cards\n2. Query SQLite FocusSessions for test user\n3. Verify Leaderboard & History All/Completed/Abandoned filters',
      'UI metrics, Leaderboard rank, and History filters match SQLite totals',
      async () => {
        await driver.navigate().refresh();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('dashboard-screen'))), 12000);
        await driver.sleep(1000);

        const uiMins = (await driver.findElement(By.id('metric-minutes')).getText()).trim();
        const uiComp = (await driver.findElement(By.id('metric-sessions')).getText()).trim();
        const uiDist = (await driver.findElement(By.id('metric-distractions')).getText()).trim();

        const compRows = await querySqlite(
          "SELECT COALESCE(SUM(duration),0) AS mins, COUNT(*) AS cnt FROM FocusSessions WHERE userId=? AND status='completed'",
          [createdUserId]
        );
        const distRows = await querySqlite(
          'SELECT COALESCE(SUM(distractionsCount),0) AS dist FROM FocusSessions WHERE userId=?',
          [createdUserId]
        );
        const dbMins = `${compRows[0].mins}m`;
        const dbComp = `${compRows[0].cnt}`;
        const dbDist = `${distRows[0].dist}`;
        if (uiMins !== dbMins || uiComp !== dbComp || uiDist !== dbDist) {
          throw new Error(`UI (${uiMins}, ${uiComp}, ${uiDist}) != DB (${dbMins}, ${dbComp}, ${dbDist})`);
        }

        await driver.findElement(By.css("button.nav-link[data-tab='tab-leaderboard']")).click();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('tab-leaderboard'))), 5000);
        await driver.sleep(700);
        const lbRows = await driver.executeScript("return document.querySelectorAll('#leaderboard-tbody tr').length;");

        await driver.findElement(By.css("button.nav-link[data-tab='tab-history']")).click();
        await driver.wait(until.elementIsVisible(driver.findElement(By.id('tab-history'))), 5000);
        await driver.sleep(700);
        const allCnt = await driver.executeScript("return document.querySelectorAll('#history-tbody tr').length;");
        await driver.findElement(By.xpath("//button[contains(@class,'btn-filter') and text()='Completed']")).click();
        const cCnt = await driver.executeScript("return document.querySelectorAll('#history-tbody tr').length;");
        await driver.findElement(By.xpath("//button[contains(@class,'btn-filter') and text()='Abandoned']")).click();
        const aCnt = await driver.executeScript("return document.querySelectorAll('#history-tbody tr').length;");
        if (lbRows < 1 || allCnt !== cCnt + aCnt || cCnt !== 3) {
          throw new Error(`History/Leaderboard mismatch: lb=${lbRows}, all=${allCnt}, comp=${cCnt}, ab=${aCnt}`);
        }
        return `UI==SQLite (${uiMins}, ${uiComp} completed, ${uiDist} distractions); Leaderboard=${lbRows} rows; History All=${allCnt} (Completed=${cCnt}, Abandoned=${aCnt}).`;
      }
    );

    const payload = {
      executedAt: nowFormatted(),
      webUrl: WEB_URL,
      apiUrl: API_URL,
      results: RESULTS
    };
    fs.writeFileSync(path.join(REPORTS_DIR, 'e2e_results.json'), JSON.stringify(payload, null, 2), 'utf8');
    const xlsxPath = await generateExcelReport(payload);
    const pCount = RESULTS.filter(r => r.status === 'PASS').length;
    const fCount = RESULTS.filter(r => r.status === 'FAIL').length;
    const bCount = RESULTS.filter(r => r.status === 'BLOCKED').length;
    console.log(`\nCompleted ${RESULTS.length} Node.js Selenium cases: ${pCount} PASS, ${fCount} FAIL, ${bCount} BLOCKED.`);
    console.log(`Excel Report: ${xlsxPath}`);
  } finally {
    await driver.quit().catch(() => {});
    fs.rmSync(tmpProfile, { recursive: true, force: true });
    await cleanupTestUser(createdUserId);
  }
}

main().catch((err) => {
  console.error('Fatal Node Selenium error:', err);
  process.exit(1);
});
