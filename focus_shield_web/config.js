/**
 * FocusShield AI - Web Dashboard Runtime Configuration
 *
 * Local development (localhost, 127.0.0.1, or private LAN IP):
 *   Leaves window.FOCUS_SHIELD_API_URL unset so app.js automatically uses http://<host>:5000
 *   for both REST API calls and Socket.IO.
 *
 * Cloud deployment (Vercel / Netlify):
 *   Replace PRODUCTION_API_URL below with your deployed Render HTTPS backend URL
 *   before deploying the static web dashboard.
 */
(function () {
    var PRODUCTION_API_URL = 'https://focusshield-backend.onrender.com';
    var host = (window.location && window.location.hostname) || 'localhost';
    var isLocal =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host);

    if (!isLocal && PRODUCTION_API_URL.indexOf('YOUR_RENDER_BACKEND_URL') === -1) {
        window.FOCUS_SHIELD_API_URL = PRODUCTION_API_URL.replace(/\/+$/, '');
    }
})();
