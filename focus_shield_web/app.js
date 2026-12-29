/* ==========================================================================
   Focus Shield - Core Application Logic
   ========================================================================== */

const API_BASE = (() => {
    if (window.FOCUS_SHIELD_API_URL) return window.FOCUS_SHIELD_API_URL;
    const host = window.location.hostname || 'localhost';
    return `http://${host}:5000`;
})();

// Global Application State
const state = {
    token: localStorage.getItem('focus_shield_token') || null,
    user: JSON.parse(localStorage.getItem('focus_shield_user')) || null,
    sessionsHistory: [],
    leaderboard: [],
    blocklist: [],
    blockedDomains: [],
    distractionSearchQuery: '',
    
    // Live Web Timer State
    timer: {
        durationMinutes: 25,
        secondsRemaining: 25 * 60,
        status: 'idle', // 'idle', 'focusing', 'paused'
        intervalId: null,
        startTime: null,
        distractionsCount: 0
    },
    
    // Chart Instance
    chart: null,
    
    // Socket.IO Instance
    socket: null,

    // Real session open timestamp for telemetry
    dashboardOpenedAt: null
};

// SVG Circle circumference configurations
const TIMER_CIRCUMFERENCE = 2 * Math.PI * 95; // r=95 -> 596.9
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 70; // r=70 -> 439.8

// Catalog of Preset Distracting Applications
const DISTRACTION_APPS = [
    {
        id: 'instagram',
        name: 'Instagram',
        domain: 'instagram.com',
        color: '#E1306C',
        iconHtml: '<i class="fa-brands fa-instagram"></i>'
    },
    {
        id: 'youtube',
        name: 'YouTube',
        domain: 'youtube.com',
        color: '#FF0033',
        iconHtml: '<i class="fa-brands fa-youtube"></i>'
    },
    {
        id: 'facebook',
        name: 'Facebook',
        domain: 'facebook.com',
        color: '#1877F2',
        iconHtml: '<i class="fa-brands fa-facebook-f"></i>'
    },
    {
        id: 'whatsapp',
        name: 'WhatsApp',
        domain: 'whatsapp.com',
        color: '#25D366',
        iconHtml: '<i class="fa-brands fa-whatsapp"></i>'
    },
    {
        id: 'snapchat',
        name: 'Snapchat',
        domain: 'snapchat.com',
        color: '#FFFC00',
        iconHtml: '<i class="fa-brands fa-snapchat"></i>'
    },
    {
        id: 'x',
        name: 'X',
        domain: 'x.com',
        color: '#F8FAFC',
        iconHtml: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>'
    },
    {
        id: 'reddit',
        name: 'Reddit',
        domain: 'reddit.com',
        color: '#FF4500',
        iconHtml: '<i class="fa-brands fa-reddit-alien"></i>'
    },
    {
        id: 'netflix',
        name: 'Netflix',
        domain: 'netflix.com',
        color: '#E50914',
        iconHtml: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.5 2h3.4l6.2 13.7V2H19v20h-3.4L9.4 8.3V22H5.5V2z"/></svg>'
    },
    {
        id: 'discord',
        name: 'Discord',
        domain: 'discord.com',
        color: '#5865F2',
        iconHtml: '<i class="fa-brands fa-discord"></i>'
    },
    {
        id: 'pinterest',
        name: 'Pinterest',
        domain: 'pinterest.com',
        color: '#E60023',
        iconHtml: '<i class="fa-brands fa-pinterest-p"></i>'
    },
    {
        id: 'telegram',
        name: 'Telegram',
        domain: 'telegram.org',
        color: '#26A5E4',
        iconHtml: '<i class="fa-brands fa-telegram"></i>'
    }
];

/* ==========================================================================
   Initialization & Routing
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
    // Set initial timer circumference offset
    updateProgressRing(100);
    updateRiskGauge(0);
    renderManageDistractions();
    
    // Check if user is logged in
    if (state.token && state.user) {
        verifySessionAndLogin();
    } else {
        showScreen('auth-screen');
    }
});

// Re-sync extension state once extension content script signals readiness
window.addEventListener('FocusShieldExtensionReady', () => {
    if (state.token) {
        syncExtensionAuth(state.token);
        syncExtensionBlocklist();
        notifyExtensionShield(state.timer.status === 'focusing');
    } else {
        syncExtensionAuth(null);
    }
});

function showScreen(screenId) {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('dashboard-screen').classList.add('hidden');
    
    document.getElementById(screenId).classList.remove('hidden');
}

function verifySessionAndLogin() {
    fetch(`${API_BASE}/api/auth/me`, {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${state.token}`
        }
    })
    .then(res => {
        if (!res.ok) throw new Error('Token expired or invalid');
        return res.json();
    })
    .then(data => {
        if (data.success) {
            state.user = data.user;
            localStorage.setItem('focus_shield_user', JSON.stringify(data.user));
            loginSuccess();
        }
    })
    .catch(err => {
        console.warn('Auto login failed:', err.message);
        handleLogout();
    });
}

function loginSuccess() {
    state.dashboardOpenedAt = Date.now();
    showScreen('dashboard-screen');
    document.getElementById('user-display-name').textContent = state.user.name;
    document.getElementById('ai-coach-chat').classList.remove('hidden');
    
    // Render Manage Distractions UI immediately and ensure blocking stays off while idle
    syncExtensionAuth(state.token);
    renderManageDistractions();
    notifyExtensionShield(state.timer.status === 'focusing');
    
    // Initialize Web Socket
    initSocket();
    
    // Load dashboard datasets
    loadDashboardData();
}

/* ==========================================================================
   Authentication Handlers
   ========================================================================== */

function switchAuthTab(tab) {
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const authAlert = document.getElementById('auth-alert');
    
    authAlert.classList.add('hidden');
    
    if (tab === 'login') {
        tabLogin.classList.add('active');
        tabRegister.classList.remove('active');
        loginForm.classList.remove('hidden');
        registerForm.classList.add('hidden');
    } else {
        tabLogin.classList.remove('active');
        tabRegister.classList.add('active');
        loginForm.classList.add('hidden');
        registerForm.classList.remove('hidden');
    }
}

function showAuthAlert(message, type = 'error') {
    const alertEl = document.getElementById('auth-alert');
    alertEl.className = `alert ${type}`;
    alertEl.innerHTML = `<i class="fa-solid ${type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-check'}"></i> <span>${message}</span>`;
    alertEl.classList.remove('hidden');
}

async function handleLogin(e) {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Authenticating...';
    
    try {
        const response = await fetch(`${API_BASE}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Login failed');
        }
        
        state.token = data.token;
        state.user = data.user;
        
        localStorage.setItem('focus_shield_token', data.token);
        localStorage.setItem('focus_shield_user', JSON.stringify(data.user));
        
        showAuthAlert('Login successful! Welcome back.', 'success');
        
        setTimeout(() => {
            loginSuccess();
            // Clear inputs
            document.getElementById('login-email').value = '';
            document.getElementById('login-password').value = '';
        }, 800);
        
    } catch (err) {
        showAuthAlert(err.message, 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span>Log In</span> <i class="fa-solid fa-arrow-right"></i>';
    }
}

async function handleRegister(e) {
    e.preventDefault();
    const name = document.getElementById('register-name').value.trim();
    const email = document.getElementById('register-email').value.trim();
    const password = document.getElementById('register-password').value;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Registering...';
    
    try {
        const response = await fetch(`${API_BASE}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, password })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Registration failed');
        }
        
        state.token = data.token;
        state.user = data.user;
        
        localStorage.setItem('focus_shield_token', data.token);
        localStorage.setItem('focus_shield_user', JSON.stringify(data.user));
        
        showAuthAlert('Account created successfully!', 'success');
        
        setTimeout(() => {
            loginSuccess();
            // Clear inputs
            document.getElementById('register-name').value = '';
            document.getElementById('register-email').value = '';
            document.getElementById('register-password').value = '';
        }, 800);
        
    } catch (err) {
        showAuthAlert(err.message, 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span>Create Account</span> <i class="fa-solid fa-user-plus"></i>';
    }
}

function handleLogout() {
    const tokenToRevoke = state.token;
    if (tokenToRevoke) {
        fetch(`${API_BASE}/api/auth/logout`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${tokenToRevoke}`
            }
        }).catch(() => {});
    }

    // Clear State
    state.token = null;
    state.user = null;
    localStorage.removeItem('focus_shield_token');
    localStorage.removeItem('focus_shield_user');
    
    // Reset timers
    if (state.timer.intervalId) {
        clearInterval(state.timer.intervalId);
    }
    state.timer.status = 'idle';
    state.timer.intervalId = null;
    state.blocklist = [];
    state.blockedDomains = [];
    syncExtensionAuth(null);
    notifyExtensionShield(false);
    updateDistractionShieldBadge();
    
    // Disconnect socket
    if (state.socket) {
        state.socket.disconnect();
        state.socket = null;
    }
    
    // Clear chat and hide widget
    const chatWidget = document.getElementById('ai-coach-chat');
    if (chatWidget) {
        chatWidget.classList.add('hidden');
        chatWidget.classList.add('collapsed');
    }
    document.getElementById('chat-messages-container').innerHTML = `
        <div class="message system">
            <div class="msg-bubble">
                Welcome! I'm your Focus Shield AI Coach. Ask me how to optimize your attention span, handle digital distractions, or review your focus metrics.
            </div>
        </div>
    `;
    
    showScreen('auth-screen');
    switchAuthTab('login');
}

/* ==========================================================================
   Navigation Handlers
   ========================================================================== */

function switchTab(tabId) {
    // Update active nav links
    document.querySelectorAll('.nav-link').forEach(link => {
        if (link.getAttribute('data-tab') === tabId) {
            link.classList.add('active');
        } else {
            link.classList.remove('active');
        }
    });
    
    // Show corresponding tab pane
    document.querySelectorAll('.tab-pane').forEach(pane => {
        if (pane.id === tabId) {
            pane.classList.add('active');
        } else {
            pane.classList.remove('active');
        }
    });
    
    // Focus actions depending on tab
    if (tabId === 'tab-leaderboard') {
        loadLeaderboard();
    } else if (tabId === 'tab-history') {
        loadHistory();
    } else if (tabId === 'tab-distractions') {
        renderManageDistractions();
    } else if (tabId === 'tab-dashboard') {
        renderCharts();
    }
}

/* ==========================================================================
   Socket.IO & Real-time Synchronization
   ========================================================================== */

function initSocket() {
    if (state.socket || !state.token) return;
    
    try {
        state.socket = io(API_BASE, {
            auth: { token: state.token }
        });
        
        state.socket.on('connect', () => {
            console.log('Socket connected successfully:', state.socket.id);
            state.socket.emit('register_device');
        });
        
        // Listen to session synchronization broadcasts (from Android app or another window)
        state.socket.on('session_sync', (data) => {
            console.log('Real-time session update received:', data);
            const remoteStatus = (data && data.status) ? data.status : 'updated';

            if (remoteStatus === 'started' || remoteStatus === 'resumed') {
                notifyExtensionShield(true);
                updateDistractionShieldBadge();
            } else if (remoteStatus === 'paused' || remoteStatus === 'completed' || remoteStatus === 'abandoned') {
                notifyExtensionShield(false);
                updateDistractionShieldBadge();
            }

            const statusBadge = document.getElementById('timer-status-badge');
            if (statusBadge && state.timer.status === 'idle') {
                if (remoteStatus === 'started' || remoteStatus === 'resumed') {
                    statusBadge.textContent = 'Focusing (Synced)';
                    statusBadge.className = 'badge-status focusing';
                } else if (remoteStatus === 'paused') {
                    statusBadge.textContent = 'Paused (Synced)';
                    statusBadge.className = 'badge-status paused';
                } else if (remoteStatus === 'completed' || remoteStatus === 'abandoned') {
                    statusBadge.textContent = 'Idle';
                    statusBadge.className = 'badge-status idle';
                }
            }

            showAppNotification(`Sync Update: Focus Session status updated to "${remoteStatus}" on linked device.`);

            // Reload historical data to reflect synced updates
            loadDashboardData();
        });

        state.socket.on('distractions_sync', (data) => {
            if (data && Array.isArray(data.blocklist)) {
                state.blocklist = data.blocklist;
                state.blockedDomains = data.domains || data.blocklist.map(item => item.domain);
                syncExtensionBlocklist();
                renderManageDistractions();
            }
        });
        
        state.socket.on('disconnect', () => {
            console.log('Socket disconnected.');
        });
        
    } catch (err) {
        console.error('Socket.IO connection failed:', err);
    }
}

function showAppNotification(message) {
    const banner = document.getElementById('app-notification');
    banner.innerHTML = `<i class="fa-solid fa-sync fa-spin"></i> <span>${escapeHtml(message)}</span>`;
    banner.className = 'alert success';
    banner.classList.remove('hidden');
    
    setTimeout(() => {
        banner.classList.add('hidden');
    }, 5000);
}

/* ==========================================================================
   Web Focus Timer Controller
   ========================================================================== */

function syncExtensionAuth(token) {
    window.dispatchEvent(new CustomEvent('FocusShieldAuth', {
        detail: {
            token: token || null,
            apiBase: API_BASE
        }
    }));
}

function notifyExtensionShield(active) {
    window.dispatchEvent(new CustomEvent('FocusShieldStatus', {
        detail: {
            active,
            domains: state.blockedDomains
        }
    }));
}

async function syncActiveSessionWithBackend(status, duration) {
    if (!state.token) return;
    try {
        await fetch(`${API_BASE}/api/sessions/active`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify({
                status,
                duration: duration || state.timer.durationMinutes,
                source: 'web'
            })
        });
    } catch (err) {
        console.warn('Active session status sync failed:', err);
    }
}

function syncExtensionBlocklist() {
    window.dispatchEvent(new CustomEvent('FocusShieldBlocklist', {
        detail: {
            domains: state.blockedDomains
        }
    }));
}

function setTimerDuration(minutes, isCustom = false) {
    if (state.timer.status !== 'idle') return;

    state.timer.isCustom = Boolean(isCustom);
    state.timer.durationMinutes = minutes;
    state.timer.secondsRemaining = minutes * 60;

    document.querySelectorAll('.btn-duration').forEach(btn => {
        if (isCustom) {
            btn.classList.toggle('active', btn.id === 'btn-duration-custom');
        } else {
            btn.classList.toggle('active', btn.id !== 'btn-duration-custom' && btn.textContent.trim() === `${minutes}m`);
        }
    });

    if (!isCustom) {
        const panel = document.getElementById('custom-duration-panel');
        const errEl = document.getElementById('custom-duration-error');
        if (panel) panel.classList.add('hidden');
        if (errEl) {
            errEl.textContent = '';
            errEl.classList.add('hidden');
        }
    }

    const labelEl = document.getElementById('timer-label');
    if (labelEl) {
        labelEl.textContent = isCustom ? `Custom Target (${minutes}m)` : 'Session Target';
    }

    updateTimerDisplay();
    updateProgressRing(100);
}

function openCustomDuration() {
    if (state.timer.status !== 'idle') return;

    state.timer.isCustom = true;
    document.querySelectorAll('.btn-duration').forEach(btn => {
        btn.classList.toggle('active', btn.id === 'btn-duration-custom');
    });

    const panel = document.getElementById('custom-duration-panel');
    const input = document.getElementById('custom-duration-input');
    const errEl = document.getElementById('custom-duration-error');
    if (panel) panel.classList.remove('hidden');
    if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
    }
    if (input) {
        if (!input.value) {
            input.value = String(state.timer.durationMinutes || 25);
        }
        input.focus();
    }
}

function applyCustomDuration() {
    if (state.timer.status !== 'idle') return false;

    const input = document.getElementById('custom-duration-input');
    const errEl = document.getElementById('custom-duration-error');
    const raw = input ? input.value.trim() : '';

    if (!raw || !/^\d+$/.test(raw)) {
        if (errEl) {
            errEl.textContent = 'Please enter a whole number between 1 and 180 minutes.';
            errEl.classList.remove('hidden');
        }
        return false;
    }

    const minutes = parseInt(raw, 10);
    if (Number.isNaN(minutes) || minutes < 1 || minutes > 180) {
        if (errEl) {
            errEl.textContent = 'Custom duration must be between 1 and 180 minutes.';
            errEl.classList.remove('hidden');
        }
        return false;
    }

    if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
    }
    setTimerDuration(minutes, true);
    return true;
}

function updateTimerDisplay() {
    const minutes = Math.floor(state.timer.secondsRemaining / 60);
    const seconds = state.timer.secondsRemaining % 60;
    
    const displayStr = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    document.getElementById('timer-display').textContent = displayStr;
}

function updateProgressRing(percent) {
    const ringBar = document.getElementById('timer-progress-bar');
    const offset = TIMER_CIRCUMFERENCE - (percent / 100) * TIMER_CIRCUMFERENCE;
    ringBar.style.strokeDashoffset = offset;
}

function toggleTimer() {
    if (state.timer.status === 'idle' || state.timer.status === 'paused') {
        startTimer();
    } else if (state.timer.status === 'focusing') {
        pauseTimer();
    }
}

function startTimer() {
    const startBtn = document.getElementById('btn-timer-start');
    const stopBtn = document.getElementById('btn-timer-stop');
    const distractionBtn = document.getElementById('btn-timer-distraction');
    const statusBadge = document.getElementById('timer-status-badge');
    
    const wasPaused = state.timer.status === 'paused';
    if (state.timer.status === 'idle') {
        if (state.timer.isCustom && !applyCustomDuration()) {
            return;
        }
        state.timer.startTime = new Date();
        state.timer.distractionsCount = 0;
        state.timer.secondsRemaining = state.timer.durationMinutes * 60;
    }
    
    state.timer.status = 'focusing';
    statusBadge.textContent = 'Focusing';
    statusBadge.className = 'badge-status focusing';
    
    startBtn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause Session';
    startBtn.className = 'btn-warning';
    
    stopBtn.classList.remove('hidden');
    distractionBtn.classList.remove('hidden');
    
    // Disable duration switches
    document.querySelectorAll('.btn-duration').forEach(btn => btn.disabled = true);
    const customInput = document.getElementById('custom-duration-input');
    const customApplyBtn = document.getElementById('btn-apply-custom-duration');
    if (customInput) customInput.disabled = true;
    if (customApplyBtn) customApplyBtn.disabled = true;
    
    // Broadcast status to socket room & backend source of truth
    const sessionStatus = wasPaused ? 'resumed' : 'started';
    if (state.socket) {
        state.socket.emit('focus_session_update', {
            userId: state.user.id,
            status: sessionStatus,
            duration: state.timer.durationMinutes,
            source: 'web'
        });
    }
    syncActiveSessionWithBackend(sessionStatus, state.timer.durationMinutes);
    notifyExtensionShield(true);
    updateDistractionShieldBadge();

    state.timer.intervalId = setInterval(() => {
        state.timer.secondsRemaining--;
        updateTimerDisplay();
        
        const totalSeconds = state.timer.durationMinutes * 60;
        const percent = (state.timer.secondsRemaining / totalSeconds) * 100;
        updateProgressRing(percent);
        
        if (state.timer.secondsRemaining <= 0) {
            completeTimer();
        }
    }, 1000);
}

function pauseTimer() {
    clearInterval(state.timer.intervalId);
    state.timer.status = 'paused';
    notifyExtensionShield(false);
    updateDistractionShieldBadge();

    if (state.socket && state.user) {
        state.socket.emit('focus_session_update', {
            userId: state.user.id,
            status: 'paused',
            duration: state.timer.durationMinutes,
            source: 'web'
        });
    }
    syncActiveSessionWithBackend('paused', state.timer.durationMinutes);
    
    const startBtn = document.getElementById('btn-timer-start');
    const statusBadge = document.getElementById('timer-status-badge');
    
    statusBadge.textContent = 'Paused';
    statusBadge.className = 'badge-status paused';
    
    startBtn.innerHTML = '<i class="fa-solid fa-play"></i> Resume Session';
    startBtn.className = 'btn-start';
}

function logTimerDistraction() {
    state.timer.distractionsCount++;
    document.getElementById('metric-distractions').textContent = parseInt(document.getElementById('metric-distractions').textContent) + 1;
    
    // Mini visual pop animation
    const distractionBtn = document.getElementById('btn-timer-distraction');
    distractionBtn.style.transform = 'scale(1.1)';
    setTimeout(() => distractionBtn.style.transform = 'scale(1)', 150);
}

function completeTimer() {
    clearInterval(state.timer.intervalId);
    state.timer.status = 'idle';
    notifyExtensionShield(false);
    updateDistractionShieldBadge();
    
    // Play visual & sound notification
    try {
        const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/911/911-200.wav'); // Level up SFX
        audio.play();
    } catch(e) {}
    
    showAppNotification('Awesome job! Focus Session block completed successfully.');
    
    saveSessionRecord('completed');
    resetTimerUI();
}

function stopTimer() {
    if (confirm('Are you sure you want to abandon this focus session? The cognitive shield will drop.')) {
        clearInterval(state.timer.intervalId);
        state.timer.status = 'idle';
        notifyExtensionShield(false);
        updateDistractionShieldBadge();
        if (state.socket && state.user) {
            state.socket.emit('focus_session_update', {
                userId: state.user.id,
                status: 'abandoned',
                duration: state.timer.durationMinutes,
                source: 'web'
            });
        }
        syncActiveSessionWithBackend('abandoned', state.timer.durationMinutes);
        
        saveSessionRecord('abandoned');
        resetTimerUI();
    }
}

function resetTimerUI() {
    const startBtn = document.getElementById('btn-timer-start');
    const stopBtn = document.getElementById('btn-timer-stop');
    const distractionBtn = document.getElementById('btn-timer-distraction');
    const statusBadge = document.getElementById('timer-status-badge');
    
    statusBadge.textContent = 'Idle';
    statusBadge.className = 'badge-status idle';
    
    startBtn.innerHTML = '<i class="fa-solid fa-play"></i> Start Session';
    startBtn.className = 'btn-start';
    
    stopBtn.classList.add('hidden');
    distractionBtn.classList.add('hidden');
    
    // Enable duration switches
    document.querySelectorAll('.btn-duration').forEach(btn => btn.disabled = false);
    const customInput = document.getElementById('custom-duration-input');
    const customApplyBtn = document.getElementById('btn-apply-custom-duration');
    if (customInput) customInput.disabled = false;
    if (customApplyBtn) customApplyBtn.disabled = false;

    setTimerDuration(state.timer.durationMinutes, Boolean(state.timer.isCustom));
}

async function saveSessionRecord(status) {
    const endTime = new Date();
    const startTime = state.timer.startTime || new Date(endTime.getTime() - state.timer.durationMinutes * 60 * 1000);
    
    // Calculate actual minutes elapsed if abandoned early, min 1
    let duration = state.timer.durationMinutes;
    if (status === 'abandoned') {
        const elapsedMins = Math.round((endTime.getTime() - startTime.getTime()) / 60000);
        duration = Math.max(1, elapsedMins);
    }
    
    const sessionPayload = {
        sessions: [
            {
                startTime: startTime.toISOString(),
                endTime: endTime.toISOString(),
                duration,
                status,
                distractionsCount: state.timer.distractionsCount
            }
        ]
    };
    
    try {
        const res = await fetch(`${API_BASE}/api/sessions/sync`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify(sessionPayload)
        });
        
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Syncing failed');
        
        // Notify socket
        if (state.socket) {
            state.socket.emit('focus_session_update', {
                userId: state.user.id,
                status: status,
                duration: duration
            });
        }
        
        // Reload all metrics
        loadDashboardData();
        
    } catch(err) {
        console.error('Failed to sync session:', err);
    }
}

/* ==========================================================================
   Dashboard Data Fetching & Rendering
   ========================================================================== */

async function loadDashboardData() {
    if (!state.token) return;
    
    try {
        // Parallel fetches
        await Promise.all([
            loadHistoryDataset(),
            loadLeaderboard(),
            loadDistractions(),
            loadActiveSessionState(),
        ]);
        
        // Compute Metrics using the history
        calculateMetrics();
        
        // Load AI Insights & Burnout Risk after metrics calculations
        loadAIPredictions();
        loadDashboardInsights();
        
        // Render charts
        renderCharts();
        
    } catch(err) {
        console.error('Error rendering dashboard data:', err);
    }
}

async function loadActiveSessionState() {
    if (!state.token) return;
    try {
        const res = await fetch(`${API_BASE}/api/sessions/active`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        const isActive = Boolean(data.active && data.session && data.session.status !== 'paused');
        if (state.timer.status === 'idle') {
            notifyExtensionShield(isActive);
            updateDistractionShieldBadge();
            const statusBadge = document.getElementById('timer-status-badge');
            if (statusBadge) {
                if (isActive) {
                    statusBadge.textContent = 'Focusing (Synced)';
                    statusBadge.className = 'badge-status focusing';
                } else if (data.session && data.session.status === 'paused') {
                    statusBadge.textContent = 'Paused (Synced)';
                    statusBadge.className = 'badge-status paused';
                } else {
                    statusBadge.textContent = 'Idle';
                    statusBadge.className = 'badge-status idle';
                }
            }
        }
    } catch (err) {
        console.warn('Could not load active session state:', err);
    }
}

async function loadHistoryDataset() {
    try {
        const res = await fetch(`${API_BASE}/api/sessions/history`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        const data = await res.json();
        if (data.success) {
            state.sessionsHistory = data.sessions || [];
        }
    } catch(e) {
        console.error('Failed to load history list:', e);
    }
}

function calculateMetrics() {
    let minutesTotal = 0;
    let completedCount = 0;
    let distractionsTotal = 0;
    
    state.sessionsHistory.forEach(s => {
        distractionsTotal += (s.distractionsCount || 0);
        if (s.status === 'completed') {
            minutesTotal += s.duration;
            completedCount++;
        }
    });
    
    document.getElementById('metric-minutes').textContent = `${minutesTotal}m`;
    document.getElementById('metric-sessions').textContent = completedCount;
    document.getElementById('metric-distractions').textContent = distractionsTotal;
    
    // Streak calculation
    const streak = calculateCurrentStreak(state.sessionsHistory);
    document.getElementById('metric-streak').textContent = `${streak} ${streak === 1 ? 'day' : 'days'}`;
}

function calculateCurrentStreak(history) {
    if (!history || history.length === 0) return 0;
    
    // Filter completed sessions only, sort by date desc
    const dates = history
        .filter(s => s.status === 'completed')
        .map(s => new Date(s.startTime).toDateString());
    
    // Remove duplicates
    const uniqueDates = [...new Set(dates)].map(d => new Date(d));
    if (uniqueDates.length === 0) return 0;
    
    // Sort unique dates descending
    uniqueDates.sort((a,b) => b - a);
    
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    
    // If the latest focus date is not today nor yesterday, streak is broken
    const latestFocusDate = uniqueDates[0];
    if (latestFocusDate.toDateString() !== today.toDateString() && 
        latestFocusDate.toDateString() !== yesterday.toDateString()) {
        return 0;
    }
    
    let streakCount = 1;
    for (let i = 0; i < uniqueDates.length - 1; i++) {
        const current = new Date(uniqueDates[i].getFullYear(), uniqueDates[i].getMonth(), uniqueDates[i].getDate());
        const next = new Date(uniqueDates[i+1].getFullYear(), uniqueDates[i+1].getMonth(), uniqueDates[i+1].getDate());
        const diffDays = Math.round((current - next) / (1000 * 60 * 60 * 24));
        
        if (diffDays === 1) {
            streakCount++;
        } else if (diffDays > 1) {
            break; // Streak broken
        }
    }
    return streakCount;
}

// Refresh dashboard when browser tab returns to foreground
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.token) {
        loadDashboardData();
    }
});

/* ==========================================================================
   AI Predictions & Relapse widgets
   ========================================================================== */

async function loadAIPredictions() {
    const riskScoreEl = document.getElementById('risk-score');
    const riskStatusEl = document.getElementById('ai-risk-status');
    const recommendationEl = document.getElementById('ai-recommendation');
    
    riskScoreEl.textContent = '...';
    riskStatusEl.textContent = 'Refining...';
    riskStatusEl.className = 'ai-status-pill';
    
    try {
        const res = await fetch(`${API_BASE}/api/analytics/predict`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        
        if (!res.ok) throw new Error('AI engine unreachable');
        const data = await res.json();
        
        if (data.success) {
            const score = Math.round(data.burnout_risk_score);
            riskScoreEl.textContent = `${score}%`;
            recommendationEl.textContent = data.recommendation;
            
            // Set gauge pill classes
            riskStatusEl.textContent = data.prediction_label;
            if (score <= 30) {
                riskStatusEl.classList.add('low-risk');
                riskStatusEl.style.color = '#00ff87';
                riskStatusEl.style.borderColor = 'rgba(0, 255, 135, 0.2)';
            } else if (score <= 70) {
                riskStatusEl.classList.add('moderate-risk');
                riskStatusEl.style.color = '#ffb800';
                riskStatusEl.style.borderColor = 'rgba(255, 184, 0, 0.2)';
            } else {
                riskStatusEl.style.color = '#ff4e79';
                riskStatusEl.style.borderColor = 'rgba(255, 78, 121, 0.2)';
            }
            
            updateRiskGauge(score);
        } else {
            // Insufficient data or backend fallback
            riskScoreEl.textContent = 'N/A';
            riskStatusEl.textContent = 'Unavailable';
            recommendationEl.textContent = data.message || 'Complete at least 3 sessions to initialize predictive flow models.';
            updateRiskGauge(0);
        }
    } catch(err) {
        riskScoreEl.textContent = 'ERR';
        riskStatusEl.textContent = 'AI Offline';
        recommendationEl.textContent = 'The AI Microservice appears to be offline. Verify flask engine on port 5001.';
        updateRiskGauge(0);
    }
}

function updateRiskGauge(score) {
    const ringBar = document.getElementById('risk-gauge-bar');
    const offset = GAUGE_CIRCUMFERENCE - (score / 100) * GAUGE_CIRCUMFERENCE;
    ringBar.style.strokeDashoffset = offset;
}

function calculateTodayTrackedHours() {
    const todayStr = new Date().toDateString();
    const todaySessionMins = state.sessionsHistory
        .filter(s => new Date(s.startTime).toDateString() === todayStr)
        .reduce((sum, s) => sum + (Number(s.duration) || 0), 0);
    const activeElapsedMins = (state.timer.status === 'focusing' || state.timer.status === 'paused')
        ? Math.max(0, state.timer.durationMinutes - (state.timer.secondsRemaining / 60))
        : 0;
    const dashboardActiveMins = state.dashboardOpenedAt
        ? Math.max(0, (Date.now() - state.dashboardOpenedAt) / 60000)
        : 0;
    return Number(((todaySessionMins + activeElapsedMins + dashboardActiveMins) / 60).toFixed(2));
}

async function loadDashboardInsights() {
    const container = document.getElementById('insights-container');
    container.innerHTML = `
        <div class="insight-placeholder">
            <i class="fa-solid fa-arrows-spin fa-spin"></i>
            <p>Analyzing behavioral trends...</p>
        </div>
    `;
    
    // Calculate real telemetry stats payload
    let streak = calculateCurrentStreak(state.sessionsHistory);
    let completedCount = state.sessionsHistory.filter(s => s.status === 'completed').length;
    const screenTimeHours = calculateTodayTrackedHours();
    
    try {
        const res = await fetch(`${API_BASE}/api/analytics/insights`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify({
                focus_streak: streak,
                screen_time_hours: screenTimeHours,
                sessions_completed: completedCount
            })
        });
        
        const data = await res.json();
        if (data.success && data.insights) {
            container.innerHTML = '';
            data.insights.forEach(insight => {
                const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(insight.iconColorHex || '')
                    ? insight.iconColorHex
                    : '#4EEBFE';
                const item = document.createElement('div');
                item.className = 'insight-item';
                item.innerHTML = `
                    <div class="insight-icon" style="background: ${safeColor}15; color: ${safeColor}">
                        ${escapeHtml(insight.icon)}
                    </div>
                    <div class="insight-details">
                        <h4>${escapeHtml(insight.title)}</h4>
                        <p>${escapeHtml(insight.description)}</p>
                    </div>
                `;
                container.appendChild(item);
            });
        } else {
            throw new Error();
        }
    } catch(e) {
        // Fallback layout if AI endpoint fails
        container.innerHTML = `
            <div class="insight-item">
                <div class="insight-icon" style="background: rgba(0, 245, 255, 0.1); color: var(--accent-flow)">🧠</div>
                <div class="insight-details">
                    <h4>Flow Triggers</h4>
                    <p>Keep your focus blocks under 50 minutes for optimal cognitive retention.</p>
                </div>
            </div>
            <div class="insight-item">
                <div class="insight-icon" style="background: rgba(255, 184, 0, 0.1); color: var(--accent-warning)">⚠️</div>
                <div class="insight-details">
                    <h4>Distraction Threat</h4>
                    <p>Interruptions spike mid-session. Close secondary workspace tabs before focus cycles.</p>
                </div>
            </div>
        `;
    }
}

/* ==========================================================================
   Analytics Chart.js Graph Rendering
   ========================================================================== */

function renderCharts() {
    const ctx = document.getElementById('focusChart');
    if (!ctx) return;
    
    // Group history by last 7 calendar days
    const last7Days = [];
    for(let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        last7Days.push({
            dateStr: d.toDateString(),
            label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' }),
            minutes: 0,
            sessions: 0
        });
    }
    
    state.sessionsHistory.forEach(session => {
        if (session.status !== 'completed') return;
        const sessionDate = new Date(session.startTime).toDateString();
        const dayMatch = last7Days.find(d => d.dateStr === sessionDate);
        if (dayMatch) {
            dayMatch.minutes += session.duration;
            dayMatch.sessions++;
        }
    });
    
    const labels = last7Days.map(d => d.label);
    const minutesData = last7Days.map(d => d.minutes);
    const sessionsData = last7Days.map(d => d.sessions);
    
    if (state.chart) {
        state.chart.destroy();
    }
    
    // Create Chart gradients
    const canvasCtx = ctx.getContext('2d');
    const chartGradient = canvasCtx.createLinearGradient(0, 0, 0, 250);
    chartGradient.addColorStop(0, 'rgba(0, 245, 255, 0.3)');
    chartGradient.addColorStop(1, 'rgba(0, 245, 255, 0)');
    
    state.chart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Focus Minutes',
                    data: minutesData,
                    backgroundColor: 'rgba(0, 245, 255, 0.15)',
                    borderColor: '#00f5ff',
                    borderWidth: 2,
                    borderRadius: 6,
                    order: 2,
                    yAxisID: 'yMins'
                },
                {
                    label: 'Sessions Finished',
                    data: sessionsData,
                    type: 'line',
                    borderColor: '#a155ff',
                    borderWidth: 3,
                    pointBackgroundColor: '#a155ff',
                    pointBorderWidth: 2,
                    tension: 0.3,
                    fill: false,
                    order: 1,
                    yAxisID: 'yCount'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    labels: {
                        color: '#94a3b8',
                        font: { family: 'Plus Jakarta Sans', size: 11 }
                    }
                }
            },
            scales: {
                x: {
                    grid: { color: 'rgba(255, 255, 255, 0.03)' },
                    ticks: { color: '#94a3b8', font: { family: 'Plus Jakarta Sans' } }
                },
                yMins: {
                    position: 'left',
                    grid: { color: 'rgba(255, 255, 255, 0.03)' },
                    ticks: { color: '#00f5ff', font: { family: 'Plus Jakarta Sans' } },
                    title: { display: true, text: 'Minutes Focused', color: '#00f5ff' }
                },
                yCount: {
                    position: 'right',
                    grid: { drawOnChartArea: false },
                    ticks: { color: '#a155ff', font: { family: 'Plus Jakarta Sans' } },
                    title: { display: true, text: 'Session Blocks Count', color: '#a155ff' }
                }
            }
        }
    });
}

/* ==========================================================================
   TAB 2: Leaderboard Populate
   ========================================================================== */

async function loadLeaderboard() {
    const tbody = document.getElementById('leaderboard-tbody');
    
    try {
        const res = await fetch(`${API_BASE}/api/analytics/leaderboard`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${state.token}` }
        });
        
        const data = await res.json();
        if (data.success && data.leaderboard) {
            tbody.innerHTML = '';
            
            if (data.leaderboard.length === 0) {
                tbody.innerHTML = `<tr><td colspan="5" class="table-loading">No active leaderboard users recorded yet.</td></tr>`;
                return;
            }
            
            data.leaderboard.forEach((user, index) => {
                const tr = document.createElement('tr');
                tr.className = `rank-${index + 1}`;
                
                // Add trophy if top 3
                let rankDisplay = `<span class="rank-badge">${index + 1}</span>`;
                if (index === 0) rankDisplay = `<span class="rank-badge"><i class="fa-solid fa-trophy"></i></span>`;
                else if (index === 1) rankDisplay = `<span class="rank-badge"><i class="fa-solid fa-medal"></i></span>`;
                else if (index === 2) rankDisplay = `<span class="rank-badge"><i class="fa-solid fa-award"></i></span>`;
                
                tr.innerHTML = `
                    <td>${rankDisplay}</td>
                    <td><strong>${escapeHtml(user.name)}</strong> ${user.userId === state.user.id ? '<span class="badge" style="background: rgba(161, 85, 255, 0.2); color: #cbb2ff; border: 1px solid rgba(161, 85, 255, 0.3);">You</span>' : ''}</td>
                    <td>${user.totalFocusMinutes} mins</td>
                    <td>${user.sessionsCompleted} sessions</td>
                    <td><span class="history-status-pill completed">active shield</span></td>
                `;
                tbody.appendChild(tr);
            });
        }
    } catch(err) {
        tbody.innerHTML = `<tr><td colspan="5" class="table-loading" style="color: var(--accent-danger);"><i class="fa-solid fa-circle-xmark"></i> Failed to fetch leaderboard.</td></tr>`;
    }
}

/* ==========================================================================
   TAB 3: Session History List
   ========================================================================== */

let currentHistoryFilter = 'all';

async function loadHistory() {
    const tbody = document.getElementById('history-tbody');
    
    try {
        await loadHistoryDataset();
        renderFilteredHistory();
    } catch(e) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-loading" style="color: var(--accent-danger);"><i class="fa-solid fa-circle-xmark"></i> Failed to load session timeline.</td></tr>`;
    }
}

function filterHistory(filterType, element) {
    currentHistoryFilter = filterType;
    
    // Toggle active filters buttons classes
    document.querySelectorAll('.btn-filter').forEach(btn => {
        btn.classList.remove('active');
    });
    element.classList.add('active');
    
    renderFilteredHistory();
}

function renderFilteredHistory() {
    const tbody = document.getElementById('history-tbody');
    tbody.innerHTML = '';
    
    const filtered = state.sessionsHistory.filter(session => {
        if (currentHistoryFilter === 'all') return true;
        return session.status === currentHistoryFilter;
    });
    
    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="table-loading">No focus sessions found for this category.</td></tr>`;
        return;
    }
    
    filtered.forEach(session => {
        const tr = document.createElement('tr');
        const startDateObj = new Date(session.startTime);
        const endDateObj = new Date(session.endTime);
        
        const dateStr = startDateObj.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
        const startTimeStr = startDateObj.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        const endTimeStr = endDateObj.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        
        tr.innerHTML = `
            <td>${dateStr}</td>
            <td>${startTimeStr}</td>
            <td>${endTimeStr}</td>
            <td>${session.duration} mins</td>
            <td><i class="fa-solid fa-triangle-exclamation" style="color: var(--accent-warning); margin-right: 4px;"></i> ${session.distractionsCount || 0}</td>
            <td><span class="history-status-pill ${session.status}">${session.status}</span></td>
        `;
        tbody.appendChild(tr);
    });
}

/* ==========================================================================
   AI Coach Chat Interface
   ========================================================================== */

function toggleChat() {
    const chatWidget = document.getElementById('ai-coach-chat');
    chatWidget.classList.toggle('collapsed');
}

async function sendChatMessage(e) {
    e.preventDefault();
    
    const inputEl = document.getElementById('chat-input');
    const msgText = inputEl.value.trim();
    if (!msgText) return;
    
    inputEl.value = '';
    appendChatMessage('user', msgText);
    
    // Add Typing Indicator
    const typingIndicator = appendTypingIndicator();
    
    try {
        const res = await fetch(`${API_BASE}/api/analytics/chat`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify({ message: msgText })
        });
        
        const data = await res.json();
        typingIndicator.remove();
        
        if (data.success && data.reply) {
            appendChatMessage('coach', data.reply);
        } else {
            appendChatMessage('coach', "I am currently disconnected from my AI nodes. Keep focusing!");
        }
    } catch(err) {
        typingIndicator.remove();
        appendChatMessage('coach', "Network disruption. Please check if the Focus Shield servers are running.");
    }
}

function appendChatMessage(sender, text) {
    const container = document.getElementById('chat-messages-container');
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender}`;
    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = String(text ?? '');
    msgDiv.appendChild(bubble);
    container.appendChild(msgDiv);
    
    // Scroll chat to bottom
    container.scrollTop = container.scrollHeight;
}

function appendTypingIndicator() {
    const container = document.getElementById('chat-messages-container');
    const typingDiv = document.createElement('div');
    typingDiv.className = 'message coach';
    typingDiv.innerHTML = `
        <div class="msg-bubble typing-indicator">
            <span></span>
            <span></span>
            <span></span>
        </div>
    `;
    container.appendChild(typingDiv);
    container.scrollTop = container.scrollHeight;
    return typingDiv;
}

/* ==========================================================================
   TAB 4: Manage Distractions & Blocklist Management
   ========================================================================== */

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalizeWebsiteDomain(rawInput) {
    if (!rawInput || typeof rawInput !== 'string') return null;

    let cleaned = rawInput.trim().toLowerCase();
    if (!cleaned) return null;

    cleaned = cleaned.replace(/^https?:\/\//i, '');
    if (cleaned.includes('@')) {
        cleaned = cleaned.split('@').pop();
    }
    cleaned = cleaned.split('#')[0].split('?')[0].split('/')[0].split(':')[0];
    cleaned = cleaned.replace(/^www\./i, '').replace(/\.+$/, '');

    const domainRegex = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
    if (!domainRegex.test(cleaned)) {
        return null;
    }

    return cleaned;
}

function showDistractionsAlert(message, type = 'success') {
    const alertEl = document.getElementById('distractions-alert');
    if (!alertEl) return;

    alertEl.className = `alert ${type}`;
    alertEl.innerHTML = `<i class="fa-solid ${type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-check'}"></i> <span>${escapeHtml(message)}</span>`;
    alertEl.classList.remove('hidden');

    clearTimeout(showDistractionsAlert._timerId);
    showDistractionsAlert._timerId = setTimeout(() => {
        alertEl.classList.add('hidden');
    }, 4000);
}

async function loadDistractions() {
    if (!state.token) return;

    try {
        const res = await fetch(`${API_BASE}/api/distractions`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${state.token}`
            }
        });

        const data = await res.json();
        if (res.ok && data.success) {
            state.blocklist = data.blocklist || [];
            state.blockedDomains = data.domains || state.blocklist.map(item => item.domain);
            syncExtensionBlocklist();
            renderManageDistractions();
        }
    } catch (err) {
        console.error('Failed to load distraction blocklist:', err);
    }
}

function updateDistractionShieldBadge() {
    const badge = document.getElementById('distractions-shield-status');
    if (!badge) return;

    if (state.timer.status === 'focusing') {
        badge.textContent = 'Shield Active';
        badge.className = 'badge-status focusing';
    } else if (state.timer.status === 'paused') {
        badge.textContent = 'Paused';
        badge.className = 'badge-status paused';
    } else {
        badge.textContent = 'Standby';
        badge.className = 'badge-status idle';
    }
}

function renderManageDistractions() {
    const selectedAppsCount = DISTRACTION_APPS.filter(app =>
        state.blockedDomains.includes(app.domain)
    ).length;

    const selectedAppCountEl = document.getElementById('selected-app-count');
    const totalBlocklistCountEl = document.getElementById('total-blocklist-count');
    const appsSelectedPillEl = document.getElementById('apps-selected-pill');
    const yourBlocklistCountEl = document.getElementById('your-blocklist-count');

    if (selectedAppCountEl) selectedAppCountEl.textContent = selectedAppsCount;
    if (totalBlocklistCountEl) totalBlocklistCountEl.textContent = state.blocklist.length;
    if (appsSelectedPillEl) appsSelectedPillEl.textContent = `${selectedAppsCount} / ${DISTRACTION_APPS.length} Enabled`;
    if (yourBlocklistCountEl) {
        const count = state.blocklist.length;
        yourBlocklistCountEl.textContent = `${count} ${count === 1 ? 'site' : 'sites'}`;
    }

    renderDistractionAppCards();
    renderYourBlocklist();
    updateDistractionShieldBadge();
}

function renderDistractionAppCards() {
    const grid = document.getElementById('distraction-apps-grid');
    const emptyEl = document.getElementById('apps-search-empty');
    if (!grid) return;

    const query = (state.distractionSearchQuery || '').trim().toLowerCase();
    const filteredApps = DISTRACTION_APPS.filter(app => {
        if (!query) return true;
        return app.name.toLowerCase().includes(query) || app.domain.toLowerCase().includes(query);
    });

    grid.innerHTML = '';

    if (filteredApps.length === 0) {
        if (emptyEl) emptyEl.classList.remove('hidden');
        return;
    }

    if (emptyEl) emptyEl.classList.add('hidden');

    filteredApps.forEach(app => {
        const isEnabled = state.blockedDomains.includes(app.domain);
        const card = document.createElement('div');
        card.className = `app-card${isEnabled ? ' active' : ''}`;
        card.setAttribute('data-app-domain', app.domain);

        card.innerHTML = `
            <div class="app-card-main">
                <div class="app-icon-box" style="color: ${app.color}; background: ${app.color}1A; border-color: ${app.color}33;">
                    ${app.iconHtml}
                </div>
                <div class="app-card-info">
                    <h4>${escapeHtml(app.name)}</h4>
                    <span class="app-card-domain">${escapeHtml(app.domain)}</span>
                    <span class="app-card-state">${isEnabled ? 'In Blocklist' : 'Allowed'}</span>
                </div>
            </div>
            <div class="app-toggle-control">
                <label class="toggle-switch" title="${isEnabled ? 'Disable' : 'Enable'} ${escapeHtml(app.name)} blocking">
                    <input type="checkbox" ${isEnabled ? 'checked' : ''} aria-label="Toggle ${escapeHtml(app.name)}">
                    <span class="toggle-slider"></span>
                </label>
                <span class="toggle-state-text">${isEnabled ? 'ON' : 'OFF'}</span>
            </div>
        `;

        const checkbox = card.querySelector('input[type="checkbox"]');
        checkbox.addEventListener('change', (e) => {
            togglePresetApp(app.domain, e.target.checked, e.target);
        });

        grid.appendChild(card);
    });
}

function renderYourBlocklist() {
    const listEl = document.getElementById('your-blocklist-list');
    const emptyEl = document.getElementById('blocklist-empty-state');
    if (!listEl) return;

    listEl.innerHTML = '';

    if (!state.blocklist || state.blocklist.length === 0) {
        if (emptyEl) emptyEl.classList.remove('hidden');
        return;
    }

    if (emptyEl) emptyEl.classList.add('hidden');

    state.blocklist.forEach(item => {
        const presetApp = DISTRACTION_APPS.find(app => app.domain === item.domain);
        const displayTitle = presetApp ? presetApp.name : (item.label || item.domain);
        const iconMarkup = presetApp
            ? presetApp.iconHtml
            : '<i class="fa-solid fa-globe"></i>';
        const iconStyle = presetApp
            ? `color: ${presetApp.color}; background: ${presetApp.color}1A; border-color: ${presetApp.color}33;`
            : '';

        const row = document.createElement('div');
        row.className = 'blocklist-item';
        row.setAttribute('data-blocklist-domain', item.domain);
        row.innerHTML = `
            <div class="blocklist-item-left">
                <div class="blocklist-item-icon" style="${iconStyle}">
                    ${iconMarkup}
                </div>
                <div class="blocklist-item-meta">
                    <div class="blocklist-item-title">
                        <span>${escapeHtml(displayTitle)}</span>
                        ${!presetApp ? '<span class="custom-tag">Custom</span>' : ''}
                    </div>
                    <span class="blocklist-item-domain">${escapeHtml(item.domain)}</span>
                </div>
            </div>
            <button type="button" class="btn-remove-domain" title="Remove ${escapeHtml(item.domain)} from blocklist">
                <i class="fa-solid fa-trash-can"></i>
            </button>
        `;

        const removeBtn = row.querySelector('.btn-remove-domain');
        removeBtn.addEventListener('click', () => {
            removeBlocklistDomain(item.domain);
        });

        listEl.appendChild(row);
    });
}

function filterDistractionApps(query) {
    state.distractionSearchQuery = query || '';
    const clearBtn = document.getElementById('btn-clear-search');
    if (clearBtn) {
        clearBtn.classList.toggle('hidden', !state.distractionSearchQuery.trim());
    }
    renderDistractionAppCards();
}

function clearDistractionSearch() {
    const searchInput = document.getElementById('distraction-search');
    if (searchInput) {
        searchInput.value = '';
    }
    filterDistractionApps('');
}

async function togglePresetApp(domain, enable, checkboxEl) {
    const app = DISTRACTION_APPS.find(a => a.domain === domain);
    if (!app) return;

    if (checkboxEl) checkboxEl.disabled = true;

    try {
        if (enable) {
            await addBlocklistDomain(app.domain, app.name, false);
        } else {
            await removeBlocklistDomain(app.domain);
        }
    } finally {
        if (checkboxEl) checkboxEl.disabled = false;
    }
}

async function handleAddCustomWebsite(e) {
    e.preventDefault();

    const inputEl = document.getElementById('custom-website-input');
    const rawValue = inputEl ? inputEl.value : '';
    const normalized = normalizeWebsiteDomain(rawValue);

    if (!normalized) {
        showDistractionsAlert('Please enter a valid website URL or domain (e.g., tiktok.com).', 'error');
        return;
    }

    if (state.blockedDomains.includes(normalized)) {
        showDistractionsAlert(`${normalized} is already in Your Blocklist.`, 'error');
        return;
    }

    const matchedApp = DISTRACTION_APPS.find(app => app.domain === normalized);
    const label = matchedApp ? matchedApp.name : normalized;
    const isCustom = !matchedApp;

    const ok = await addBlocklistDomain(normalized, label, isCustom);
    if (ok && inputEl) {
        inputEl.value = '';
        showDistractionsAlert(`Added ${normalized} to Your Blocklist.`, 'success');
    }
}

async function addBlocklistDomain(domain, label = null, isCustom = true) {
    if (!state.token) return false;

    try {
        const res = await fetch(`${API_BASE}/api/distractions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.token}`
            },
            body: JSON.stringify({ domain, label, isCustom })
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
            showDistractionsAlert(data.error || 'Failed to add website to blocklist.', 'error');
            renderManageDistractions();
            return false;
        }

        state.blocklist = data.blocklist || [];
        state.blockedDomains = data.domains || state.blocklist.map(item => item.domain);
        syncExtensionBlocklist();
        renderManageDistractions();
        return true;
    } catch (err) {
        console.error('Failed to add blocklist domain:', err);
        showDistractionsAlert('Network error while saving blocklist selection.', 'error');
        renderManageDistractions();
        return false;
    }
}

async function removeBlocklistDomain(domain) {
    if (!state.token) return false;

    try {
        const res = await fetch(`${API_BASE}/api/distractions/${encodeURIComponent(domain)}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${state.token}`
            }
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
            showDistractionsAlert(data.error || 'Failed to remove website from blocklist.', 'error');
            renderManageDistractions();
            return false;
        }

        state.blocklist = data.blocklist || [];
        state.blockedDomains = data.domains || state.blocklist.map(item => item.domain);
        syncExtensionBlocklist();
        renderManageDistractions();
        return true;
    } catch (err) {
        console.error('Failed to remove blocklist domain:', err);
        showDistractionsAlert('Network error while removing blocklist selection.', 'error');
        renderManageDistractions();
        return false;
    }
}
