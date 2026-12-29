const express = require('express');
const router = express.Router();
const sessionController = require('../controllers/sessionController');
const { protect } = require('../middleware/authMiddleware');

// All focus sessions sync endpoints are strictly guarded by JWT
router.post('/sync', protect, sessionController.syncSessions);
router.get('/history', protect, sessionController.getSessionHistory);
router.get('/active', protect, sessionController.getActiveSession);
router.post('/active', protect, sessionController.setActiveSession);

module.exports = router;
