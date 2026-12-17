const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RevokedToken = require('../models/RevokedToken');
const logger = require('../utils/logger');

// Generate JWT Helper with unique jti so immediate re-login never collides with revoked tokens
const generateToken = (id) => {
  return jwt.sign({ id, jti: crypto.randomUUID() }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '30d',
  });
};

/**
 * @desc    Register a new user
 * @route   POST /api/auth/register
 * @access  Public
 */
exports.register = async (req, res, next) => {
  const { name, password } = req.body;
  const email = req.body.email ? req.body.email.toLowerCase() : null;

  try {
    // Check if user exists
    const userExists = await User.findOne({ where: { email } });

    if (userExists) {
      return res.status(400).json({
        success: false,
        error: 'Email already registered',
      });
    }

    // Create user
    const user = await User.create({
      name,
      email,
      password,
    });

    const token = generateToken(user.id);

    logger.info(`User registered successfully: ${user.email} (${user.id})`);

    res.status(201).json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Authenticate user & get token
 * @route   POST /api/auth/login
 * @access  Public
 */
exports.login = async (req, res, next) => {
  const password = req.body.password;
  const email = req.body.email ? req.body.email.toLowerCase() : null;

  try {
    // Validate email & password inputs
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please provide email and password',
      });
    }

    // Check for user (using the scope that includes password)
    const user = await User.scope('withPassword').findOne({ where: { email } });

    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials',
      });
    }

    // Check if password matches
    const isMatch = await user.matchPassword(password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials',
      });
    }

    const token = generateToken(user.id);

    logger.info(`User logged in successfully: ${user.email}`);

    res.status(200).json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get current user profile details
 * @route   GET /api/auth/me
 * @access  Private
 */
exports.getMe = async (req, res, next) => {
  try {
    // req.user is set by protect middleware
    res.status(200).json({
      success: true,
      user: req.user,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Log user out and revoke active Bearer JWT
 * @route   POST /api/auth/logout
 * @access  Public / Bearer Token
 */
exports.logout = async (req, res, next) => {
  try {
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer')
    ) {
      const token = req.headers.authorization.split(' ')[1];
      if (token) {
        try {
          const decoded = jwt.verify(token, process.env.JWT_SECRET);
          const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
          const expiresAt = decoded.exp
            ? new Date(decoded.exp * 1000)
            : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
          await RevokedToken.findOrCreate({
            where: { tokenHash },
            defaults: { expiresAt },
          });
        } catch (tokenErr) {
          // Ignore invalid/already-expired tokens during logout
        }
      }
    }

    res.status(200).json({
      success: true,
      message: 'Logged out successfully from Focus Shield',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Forgot Password password reset handler
 * @route   POST /api/auth/forgot-password
 * @access  Public
 */
exports.forgotPassword = async (req, res, next) => {
  const { email } = req.body;

  try {
    const user = await User.findOne({ where: { email } });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found with that email address',
      });
    }

    // Simulated email dispatch log
    const resetUrl = `http://localhost:5000/api/auth/reset-password/dummy_token_2026`;
    logger.warn(`PASSWORD RESET TRIGGERED - Email sent to: ${email}. URL: ${resetUrl}`);

    res.status(200).json({
      success: true,
      message: 'Password reset instructions have been logged to the server console.',
    });
  } catch (error) {
    next(error);
  }
};
