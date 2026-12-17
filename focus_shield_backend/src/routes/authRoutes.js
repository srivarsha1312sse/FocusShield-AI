const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  register,
  login,
  getMe,
  logout,
  forgotPassword,
} = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

// Dedicated brute-force rate limiter for login and password reset (keyed by IP + normalized email)
const authBruteForceLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = (req.body && typeof req.body.email === 'string') ? req.body.email.trim().toLowerCase() : 'anonymous';
    return `${req.ip}:${email}`;
  },
  message: {
    success: false,
    error: 'Too many failed authentication attempts. Please try again in 15 minutes.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/register', register);
router.post('/login', authBruteForceLimiter, login);
router.post('/logout', logout);
router.post('/forgot-password', authBruteForceLimiter, forgotPassword);
router.get('/me', protect, getMe);

module.exports = router;
