const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RevokedToken = require('../models/RevokedToken');
const logger = require('../utils/logger');

const protect = async (req, res, next) => {
  let token;

  // Check if authorization header is present and starts with Bearer
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token signature
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // Check token revocation list (logout invalidation)
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const isRevoked = await RevokedToken.findOne({ where: { tokenHash } });
      if (isRevoked) {
        return res.status(401).json({
          success: false,
          error: 'Token has been revoked. Please log in again.',
        });
      }

      // Fetch user from DB, excluding password, and attach to request
      req.user = await User.findByPk(decoded.id);
      
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'User not found in focus shield repository',
        });
      }

      next();
    } catch (error) {
      logger.error(`JWT Verification Error: ${error.message}`);
      return res.status(401).json({
        success: false,
        error: 'Not authorized, token validation failed',
      });
    }
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Not authorized, access token missing',
    });
  }
};

module.exports = { protect };
