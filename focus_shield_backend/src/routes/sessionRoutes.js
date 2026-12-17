const express = require('express');
const router = express.Router();
const sessionController = require('../controllers/sessionController');
const { protect } = require('../middleware/authMiddleware');

// All focus sessions sync endpoints are strictly guarded by JWT
router.post('/sync', protect, sessionController.syncSessions);
router.get('/history', protect, sessionController.getSessionHistory);

module.exports = router;
