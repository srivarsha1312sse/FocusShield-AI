/* ==========================================================================
   Focus Shield Extension - Web Page Content Script
   ========================================================================== */

// Notify page context that the extension content script is ready
window.dispatchEvent(new CustomEvent('FocusShieldExtensionReady'));

// Listen to custom focus events emitted by the Web Dashboard app.js context
window.addEventListener('FocusShieldStatus', (event) => {
    if (event.detail && typeof event.detail.active !== 'undefined') {
        console.log(`Content script detected focus state event: active=${event.detail.active}`);
        
        // Forward the focus session status update (and optional domains) to background.js
        chrome.runtime.sendMessage({
            type: 'FOCUS_STATUS_UPDATE',
            active: event.detail.active,
            domains: Array.isArray(event.detail.domains) ? event.detail.domains : undefined
        });
    }
});

// Listen to blocklist synchronization events from the Web Dashboard
window.addEventListener('FocusShieldBlocklist', (event) => {
    if (event.detail && Array.isArray(event.detail.domains)) {
        console.log(`Content script detected blocklist sync: ${event.detail.domains.length} domain(s)`);
        
        chrome.runtime.sendMessage({
            type: 'SYNC_BLOCKLIST',
            domains: event.detail.domains
        });
    }
});
