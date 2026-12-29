/* ==========================================================================
   Focus Shield Extension - Background Service Worker
   ========================================================================== */

const DEFAULT_BLOCKED_DOMAINS = ['instagram.com', 'youtube.com', 'facebook.com'];
const DEFAULT_API_BASE = 'http://localhost:5000';
const SYNC_ALARM_NAME = 'focus-sync-poll';

const DOMAIN_ALIASES = {
    'youtube.com': ['youtu.be'],
    'x.com': ['twitter.com'],
    'twitter.com': ['x.com'],
    'telegram.org': ['t.me']
};

function ensureSyncAlarm() {
    if (chrome.alarms) {
        chrome.alarms.get(SYNC_ALARM_NAME, (existing) => {
            if (!existing) {
                try {
                    chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 0.5 });
                } catch (_) {
                    chrome.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 1 });
                }
            }
        });
    }
}

// Initialize rules and periodic backend sync on extension startup/install
chrome.runtime.onInstalled.addListener(() => {
    console.log('Focus Shield Blocker extension installed.');
    ensureSyncAlarm();
    updateBlockingRules();
    syncSessionFromBackend();
});

chrome.runtime.onStartup.addListener(() => {
    console.log('Browser started. Syncing focus rules from backend...');
    ensureSyncAlarm();
    updateBlockingRules();
    syncSessionFromBackend();
});

if (chrome.alarms) {
    chrome.alarms.onAlarm.addListener((alarm) => {
        if (alarm.name === SYNC_ALARM_NAME) {
            syncSessionFromBackend();
        }
    });
}

// Ensure alarm is registered whenever service worker wakes up
ensureSyncAlarm();

// Catch already-open tabs, Service Worker cached navigations (e.g. YouTube), and SPA URL updates
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const targetUrl = changeInfo.url || tab.url;
    if (!targetUrl) return;
    checkAndBlockTab(tabId, targetUrl);
});

// Listen to incoming messages from Popup and Content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('Message received in background worker:', message);

    if (message.type === 'AUTH_SYNC') {
        const token = message.token || null;
        const apiBase = message.apiBase ? String(message.apiBase).replace(/\/+$/, '') : DEFAULT_API_BASE;
        if (!token) {
            chrome.storage.local.set({ authToken: null, apiBase, shieldActive: false }, () => {
                updateBlockingRules();
                chrome.runtime.sendMessage({ type: 'STATUS_SYNCED', active: false, autoMode: true }).catch(() => {});
            });
        } else {
            chrome.storage.local.set({ authToken: token, apiBase }, () => {
                syncSessionFromBackend();
            });
        }
    }
    else if (message.type === 'FORCE_BACKEND_SYNC') {
        syncSessionFromBackend().then((res) => {
            if (sendResponse) sendResponse(res);
        });
        return true;
    }
    else if (message.type === 'SHIELD_STATE_CHANGED') {
        // Manual fallback toggle when unauthenticated
        chrome.storage.local.set({ shieldActive: Boolean(message.active) }, () => {
            updateBlockingRules();
        });
    }
    else if (message.type === 'BLOCKLIST_UPDATED') {
        updateBlockingRules();
    }
    else if (message.type === 'FOCUS_STATUS_UPDATE') {
        // Automatic state toggle received from content script (Web Dashboard sync)
        console.log(`Focus status update received: ${message.active}`);
        const updates = { shieldActive: Boolean(message.active) };
        let cleanDomains = null;
        if (Array.isArray(message.domains)) {
            cleanDomains = normalizeDomains(message.domains);
            updates.blockedDomains = cleanDomains;
        }
        chrome.storage.local.set(updates, () => {
            updateBlockingRules();
            chrome.runtime.sendMessage({ type: 'STATUS_SYNCED', active: Boolean(message.active) }).catch(() => {});
            if (cleanDomains !== null) {
                chrome.runtime.sendMessage({ type: 'BLOCKLIST_SYNCED', domains: cleanDomains }).catch(() => {});
            }
        });
    }
    else if (message.type === 'SYNC_BLOCKLIST') {
        const cleanDomains = normalizeDomains(message.domains);
        console.log(`Blocklist sync received from Web Dashboard (${cleanDomains.length} domain(s))`);
        chrome.storage.local.set({ blockedDomains: cleanDomains }, () => {
            updateBlockingRules();
            chrome.runtime.sendMessage({ type: 'BLOCKLIST_SYNCED', domains: cleanDomains }).catch(() => {});
        });
    }

    return true;
});

async function syncSessionFromBackend() {
    try {
        const stored = await chrome.storage.local.get({
            authToken: null,
            apiBase: DEFAULT_API_BASE,
            shieldActive: false,
            blockedDomains: DEFAULT_BLOCKED_DOMAINS
        });

        if (!stored.authToken) {
            return { synced: false, reason: 'unauthenticated' };
        }

        const headers = { 'Authorization': `Bearer ${stored.authToken}` };

        const activeRes = await fetch(`${stored.apiBase}/api/sessions/active`, { method: 'GET', headers });
        if (activeRes.status === 401 || activeRes.status === 403) {
            // Token expired or revoked -> clear auth & release any stale blocking rules
            await chrome.storage.local.set({ authToken: null, shieldActive: false });
            await updateBlockingRules();
            chrome.runtime.sendMessage({ type: 'STATUS_SYNCED', active: false }).catch(() => {});
            return { synced: false, reason: 'unauthorized' };
        }

        let nextActive = stored.shieldActive;
        if (activeRes.ok) {
            const activeData = await activeRes.json();
            nextActive = Boolean(activeData.active && activeData.session && activeData.session.status !== 'paused');
        }

        let nextDomains = stored.blockedDomains;
        try {
            const distRes = await fetch(`${stored.apiBase}/api/distractions`, { method: 'GET', headers });
            if (distRes.ok) {
                const distData = await distRes.json();
                if (Array.isArray(distData.domains)) {
                    nextDomains = normalizeDomains(distData.domains);
                } else if (Array.isArray(distData.blocklist)) {
                    nextDomains = normalizeDomains(distData.blocklist.map((b) => b.domain));
                }
            }
        } catch (distErr) {
            console.warn('Distractions fetch failed during background sync:', distErr);
        }

        const changed = (nextActive !== stored.shieldActive) ||
            (JSON.stringify(nextDomains) !== JSON.stringify(stored.blockedDomains));

        await chrome.storage.local.set({
            shieldActive: nextActive,
            blockedDomains: nextDomains
        });

        if (changed) {
            await updateBlockingRules();
            chrome.runtime.sendMessage({ type: 'STATUS_SYNCED', active: nextActive }).catch(() => {});
            chrome.runtime.sendMessage({ type: 'BLOCKLIST_SYNCED', domains: nextDomains }).catch(() => {});
        }

        return { synced: true, active: nextActive };
    } catch (err) {
        console.warn('Backend focus sync failed (offline or server sleeping):', err);
        return { synced: false, reason: 'network_error' };
    }
}

function normalizeDomains(domains) {
    return [...new Set(
        (domains || [])
            .map(d => String(d).trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0].split('?')[0])
            .filter(Boolean)
    )];
}

function expandDomainsForBlocking(cleanDomains) {
    const expanded = new Set(cleanDomains);
    for (const domain of cleanDomains) {
        const aliases = DOMAIN_ALIASES[domain];
        if (aliases) {
            aliases.forEach(alias => expanded.add(alias));
        }
    }
    return [...expanded];
}

function isUrlBlocked(rawUrl, blockedDomains) {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return false;
        }
        const hostname = parsed.hostname.toLowerCase();
        const expandedDomains = expandDomainsForBlocking(blockedDomains);
        return expandedDomains.some((domain) => (
            hostname === domain || hostname.endsWith('.' + domain)
        ));
    } catch {
        return false;
    }
}

async function checkAndBlockTab(tabId, rawUrl) {
    try {
        const data = await chrome.storage.local.get({
            blockedDomains: DEFAULT_BLOCKED_DOMAINS,
            shieldActive: false
        });
        if (!data.shieldActive) return;

        const cleanDomains = normalizeDomains(data.blockedDomains);
        if (isUrlBlocked(rawUrl, cleanDomains)) {
            await chrome.tabs.update(tabId, { url: chrome.runtime.getURL('blocked.html') });
        }
    } catch (error) {
        console.error('Failed to block tab:', error);
    }
}

async function blockExistingOpenTabs(cleanDomains) {
    try {
        const tabs = await chrome.tabs.query({});
        const blockedPageUrl = chrome.runtime.getURL('blocked.html');
        for (const tab of tabs) {
            if (tab.id && tab.url && isUrlBlocked(tab.url, cleanDomains)) {
                await chrome.tabs.update(tab.id, { url: blockedPageUrl });
            }
        }
    } catch (error) {
        console.error('Failed to scan open tabs:', error);
    }
}

// Serialize rule updates to prevent concurrent getDynamicRules/updateDynamicRules races
let rulesUpdateQueue = Promise.resolve();

function updateBlockingRules() {
    rulesUpdateQueue = rulesUpdateQueue
        .then(() => applyBlockingRules())
        .catch((error) => {
            console.error('Queued rule update failed:', error);
        });
    return rulesUpdateQueue;
}

// Core Function: Compile domain blocklists into declarativeNetRequest rules
async function applyBlockingRules() {
    try {
        const data = await chrome.storage.local.get({
            blockedDomains: DEFAULT_BLOCKED_DOMAINS,
            shieldActive: false
        });

        const cleanDomains = normalizeDomains(data.blockedDomains);
        const ruleDomains = expandDomainsForBlocking(cleanDomains);

        // Query existing dynamic rules to flush them
        const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
        const removeRuleIds = existingRules.map(rule => rule.id);

        const addRules = [];

        // Only inject rules if the shield is actively engaged and domains exist
        if (data.shieldActive && ruleDomains.length > 0) {
            addRules.push({
                id: 1,
                priority: 1,
                action: {
                    type: 'redirect',
                    redirect: { extensionPath: '/blocked.html' }
                },
                condition: {
                    requestDomains: ruleDomains,
                    resourceTypes: ['main_frame']
                }
            });
            addRules.push({
                id: 2,
                priority: 1,
                action: {
                    type: 'block'
                },
                condition: {
                    requestDomains: ruleDomains,
                    resourceTypes: ['sub_frame', 'xmlhttprequest']
                }
            });
        }

        // Atomically replace the rules
        await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: removeRuleIds,
            addRules: addRules
        });

        if (data.shieldActive && cleanDomains.length > 0) {
            await blockExistingOpenTabs(cleanDomains);
        }

        console.log(`Dynamic rules updated. Shield active: ${data.shieldActive}. Domains blocked: ${data.shieldActive ? ruleDomains.length : 0}`);
    } catch (error) {
        console.error('Failed to configure network filtering rules:', error);
    }
}
