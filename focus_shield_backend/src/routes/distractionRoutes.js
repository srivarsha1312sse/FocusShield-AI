const express = require('express');
const router = express.Router();
const distractionController = require('../controllers/distractionController');
const { protect } = require('../middleware/authMiddleware');

// Distraction blocklist endpoints (JWT Protected)
router.get('/', protect, distractionController.getDistractions);
router.post('/', protect, distractionController.addDistraction);
router.put('/', protect, distractionController.syncDistractions);
router.delete('/:domain', protect, distractionController.removeDistraction);

module.exports = router;
