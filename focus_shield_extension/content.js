/* ==========================================================================
   Focus Shield Extension - Web Page Content Script
   ========================================================================== */

// Notify page context that the extension content script is ready
window.dispatchEvent(new CustomEvent('FocusShieldExtensionReady'));

// Fallback: if already logged in on page load (or on older deployed web builds),
// sync token + API base from localStorage immediately.
(function syncInitialAuthFromPage() {
    try {
        const token = window.localStorage.getItem('focus_shield_token');
        const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        const apiBase = window.FOCUS_SHIELD_API_URL || (isLocal ? 'http://localhost:5000' : 'https://focusshield-backend.onrender.com');
        if (token) {
            chrome.runtime.sendMessage({
                type: 'AUTH_SYNC',
                token,
                apiBase
            }).catch(() => {});
        }
    } catch (_) {
        // Ignore storage access errors
    }
})();

// Listen to authenticated session context from Web Dashboard (token + API base)
window.addEventListener('FocusShieldAuth', (event) => {
    const detail = event.detail || {};
    chrome.runtime.sendMessage({
        type: 'AUTH_SYNC',
        token: detail.token || null,
        apiBase: detail.apiBase || null
    }).catch(() => {});
});

// Listen to custom focus events emitted by the Web Dashboard app.js context
window.addEventListener('FocusShieldStatus', (event) => {
    if (event.detail && typeof event.detail.active !== 'undefined') {
        console.log(`Content script detected focus state event: active=${event.detail.active}`);
        
        // Forward the focus session status update (and optional domains) to background.js
        chrome.runtime.sendMessage({
            type: 'FOCUS_STATUS_UPDATE',
            active: event.detail.active,
            domains: Array.isArray(event.detail.domains) ? event.detail.domains : undefined
        }).catch(() => {});
    }
});

// Listen to blocklist synchronization events from the Web Dashboard
window.addEventListener('FocusShieldBlocklist', (event) => {
    if (event.detail && Array.isArray(event.detail.domains)) {
        console.log(`Content script detected blocklist sync: ${event.detail.domains.length} domain(s)`);
        
        chrome.runtime.sendMessage({
            type: 'SYNC_BLOCKLIST',
            domains: event.detail.domains
        }).catch(() => {});
    }
});
