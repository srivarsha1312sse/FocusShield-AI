/* ==========================================================================
   Focus Shield Extension - Popup Scripts
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
    const shieldToggle = document.getElementById('shield-toggle');
    const domainInput = document.getElementById('domain-input');
    const addForm = document.getElementById('add-domain-form');
    const domainsList = document.getElementById('domains-list');
    const emptyState = document.getElementById('empty-state');
    
    // Load initial states from Chrome Storage & trigger fresh backend sync
    chrome.runtime.sendMessage({ type: 'FORCE_BACKEND_SYNC' }).catch(() => {});

    const data = await chrome.storage.local.get({
        blockedDomains: ['instagram.com', 'youtube.com', 'facebook.com'],
        shieldActive: false,
        authToken: null
    });
    
    let blockedDomains = data.blockedDomains;
    let shieldActive = data.shieldActive;
    
    // Initialize Toggle Switch (session-controlled when signed in)
    shieldToggle.checked = shieldActive;
    if (data.authToken) {
        shieldToggle.title = 'Controlled automatically by your active Focus Session';
    }
    updateStatusUI(shieldActive);
    renderDomains(blockedDomains);

    // Toggle Switch Listener
    shieldToggle.addEventListener('change', async (e) => {
        const active = e.target.checked;
        await chrome.storage.local.set({ shieldActive: active });
        updateStatusUI(active);
        
        // Notify background.js to update block rules
        chrome.runtime.sendMessage({ type: 'SHIELD_STATE_CHANGED', active });
    });

    // Keep popup toggle and blocklist synced when web dashboard updates state
    chrome.runtime.onMessage.addListener((message) => {
        if (message.type === 'STATUS_SYNCED') {
            shieldToggle.checked = message.active;
            updateStatusUI(message.active);
        } else if (message.type === 'BLOCKLIST_SYNCED' && Array.isArray(message.domains)) {
            blockedDomains = message.domains;
            renderDomains(blockedDomains);
        }
    });

    // Form Submit to Add Restricted Domain
    addForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        let domain = domainInput.value.trim().toLowerCase();
        
        // Clean URL to base domain: remove http://, https://, www.
        domain = domain.replace(/^(https?:\/\/)?(www\.)?/, '');
        // Remove path or query strings
        domain = domain.split('/')[0].split('?')[0];
        
        if (!domain) return;
        
        // Prevent duplicates
        if (!blockedDomains.includes(domain)) {
            blockedDomains.push(domain);
            await chrome.storage.local.set({ blockedDomains });
            renderDomains(blockedDomains);
            
            // Notify background.js to regenerate blocking rules
            chrome.runtime.sendMessage({ type: 'BLOCKLIST_UPDATED' });
        }
        
        domainInput.value = '';
    });

    // Function to Render Blocklist
    function renderDomains(domains) {
        domainsList.innerHTML = '';
        
        if (domains.length === 0) {
            emptyState.style.display = 'flex';
            return;
        }
        
        emptyState.style.display = 'none';
        
        domains.forEach((domain, index) => {
            const li = document.createElement('li');
            li.className = 'domain-item';
            const span = document.createElement('span');
            span.textContent = domain;
            const btn = document.createElement('button');
            btn.className = 'btn-delete';
            btn.dataset.index = String(index);
            btn.innerHTML = '<i class="fa-regular fa-trash-can"></i>';
            li.appendChild(span);
            li.appendChild(btn);
            domainsList.appendChild(li);
        });

        // Add Delete Event Listeners
        document.querySelectorAll('.btn-delete').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const targetIdx = parseInt(e.currentTarget.getAttribute('data-index'));
                blockedDomains.splice(targetIdx, 1);
                
                await chrome.storage.local.set({ blockedDomains });
                renderDomains(blockedDomains);
                
                // Notify background.js
                chrome.runtime.sendMessage({ type: 'BLOCKLIST_UPDATED' });
            });
        });
    }

    // Function to Update Visual Indicators
    function updateStatusUI(active) {
        const statusGlow = document.getElementById('status-glow');
        const statusBadge = document.getElementById('status-badge');
        const statusTitle = document.getElementById('status-title');
        
        if (active) {
            statusGlow.className = 'status-glow active';
            statusBadge.className = 'badge active';
            statusBadge.textContent = 'SHIELD ACTIVE';
            statusTitle.textContent = 'Cognitive Shield On';
        } else {
            statusGlow.className = 'status-glow inactive';
            statusBadge.className = 'badge inactive';
            statusBadge.textContent = 'SHIELD INACTIVE';
            statusTitle.textContent = 'Cognitive Shield Off';
        }
    }
});
