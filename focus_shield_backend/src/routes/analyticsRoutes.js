const express = require('express');
const router = express.Router();
const analyticsController = require('../controllers/analyticsController');
const { protect } = require('../middleware/authMiddleware');

// Analytics & AI predictive endpoints (JWT Protected)
router.get('/leaderboard', protect, analyticsController.getLeaderboard);
router.get('/predict', protect, analyticsController.getAIPredictions);
router.post('/chat', protect, analyticsController.chatWithCoach);
router.post('/insights', protect, analyticsController.getDashboardInsights);

module.exports = router;
