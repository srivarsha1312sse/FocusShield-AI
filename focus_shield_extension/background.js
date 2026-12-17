/* ==========================================================================
   Focus Shield Extension - Background Service Worker
   ========================================================================== */

const DEFAULT_BLOCKED_DOMAINS = ['instagram.com', 'youtube.com', 'facebook.com'];

const DOMAIN_ALIASES = {
    'youtube.com': ['youtu.be'],
    'x.com': ['twitter.com'],
    'twitter.com': ['x.com'],
    'telegram.org': ['t.me']
};

// Initialize rules on extension startup
chrome.runtime.onInstalled.addListener(() => {
    console.log('Focus Shield Blocker extension installed.');
    updateBlockingRules();
});

chrome.runtime.onStartup.addListener(() => {
    console.log('Browser started. Syncing focus rules...');
    updateBlockingRules();
});

// Catch already-open tabs, Service Worker cached navigations (e.g. YouTube), and SPA URL updates
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const targetUrl = changeInfo.url || tab.url;
    if (!targetUrl) return;
    checkAndBlockTab(tabId, targetUrl);
});

// Listen to incoming messages from Popup and Content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('Message received in background worker:', message);

    if (message.type === 'SHIELD_STATE_CHANGED') {
        // Toggle shield state and apply rule changes
        chrome.storage.local.set({ shieldActive: message.active }, () => {
            updateBlockingRules();
        });
    } 
    else if (message.type === 'BLOCKLIST_UPDATED') {
        // Refresh blocklist items
        updateBlockingRules();
    } 
    else if (message.type === 'FOCUS_STATUS_UPDATE') {
        // Automatic state toggle received from content script (Web Dashboard sync)
        console.log(`Focus status update received: ${message.active}`);
        const updates = { shieldActive: message.active };
        let cleanDomains = null;
        if (Array.isArray(message.domains)) {
            cleanDomains = normalizeDomains(message.domains);
            updates.blockedDomains = cleanDomains;
        }
        chrome.storage.local.set(updates, () => {
            updateBlockingRules();
            
            // Broadcast the state change back to the popup if it's currently open
            chrome.runtime.sendMessage({ type: 'STATUS_SYNCED', active: message.active }).catch(() => {
                // Ignore error if popup is closed
            });
            if (cleanDomains !== null) {
                chrome.runtime.sendMessage({ type: 'BLOCKLIST_SYNCED', domains: cleanDomains }).catch(() => {});
            }
        });
    }
    else if (message.type === 'SYNC_BLOCKLIST') {
        // Sync selected apps & custom domains from Web Dashboard Manage Distractions page
        const cleanDomains = normalizeDomains(message.domains);
        console.log(`Blocklist sync received from Web Dashboard (${cleanDomains.length} domain(s))`);
        chrome.storage.local.set({ blockedDomains: cleanDomains }, () => {
            updateBlockingRules();
            chrome.runtime.sendMessage({ type: 'BLOCKLIST_SYNCED', domains: cleanDomains }).catch(() => {
                // Ignore error if popup is closed
            });
        });
    }
    
    return true; // Keep message channel open for async operations
});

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
