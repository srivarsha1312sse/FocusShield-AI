
require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');

const { sequelize, connectDB } = require('./config/db');
const logger = require('./utils/logger');
const RevokedToken = require('./models/RevokedToken');
require('./models/ActiveFocusSession');
const { updateActiveSessionState } = require('./controllers/sessionController');

const authRoutes = require('./routes/authRoutes');
const sessionRoutes = require('./routes/sessionRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const distractionRoutes = require('./routes/distractionRoutes');

// Initialize database
connectDB()
  .then(() => sequelize.sync())
  .then(() => {
    logger.info('SQLite Database models synced successfully.');
  })
  .catch((error) => {
    logger.error(`Database initialization failed: ${error.message}`);
  });

const app = express();
const server = http.createServer(app);

const LAN_WEB_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}):3000$/;

const allowedCorsOrigins = (process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
  : ['http://localhost:3000', 'http://127.0.0.1:3000']);

const corsOriginValidator = (origin, callback) => {
  if (
    !origin ||
    allowedCorsOrigins.includes(origin) ||
    (!process.env.CORS_ORIGINS && LAN_WEB_ORIGIN_REGEX.test(origin)) ||
    origin.startsWith('chrome-extension://')
  ) {
    return callback(null, true);
  }
  return callback(null, false);
};

// Initialize Socket.IO with restricted CORS
const io = socketIo(server, {
  cors: {
    origin: corsOriginValidator,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
  }
});

// Attach Socket.IO to requests
app.use((req, res, next) => {
  req.io = io;
  next();
});

// Middleware Security Layer
app.use(helmet());
app.use(cors({
  origin: corsOriginValidator,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
}));

// Rate Limiting: support high concurrent API throughput while auth routes enforce strict brute-force limits
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute window
  max: 100000,
  skip: (req) => req.path === '/health',
  message: {
    error: 'Too many requests from this IP, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api', limiter);

// Request Parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging HTTP Requests
app.use((req, res, next) => {
  logger.http(`${req.method} ${req.url} - IP: ${req.ip}`);
  next();
});

// Base API Routes
app.use('/api/auth', authRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/distractions', distractionRoutes);

// Health Check
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'healthy',
    timestamp: new Date(),
    environment: process.env.NODE_ENV
  });
});

// Require verified non-revoked JWT on Socket.IO connections
io.use(async (socket, next) => {
  try {
    const authHeader = socket.handshake.headers?.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
    const token = socket.handshake.auth?.token || bearerToken;
    if (!token) {
      return next(new Error('Authentication error: Token missing'));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const revoked = await RevokedToken.findOne({ where: { tokenHash } });
    if (revoked) {
      return next(new Error('Authentication error: Token revoked'));
    }

    socket.userId = decoded.id;
    return next();
  } catch (err) {
    return next(new Error('Authentication error: Invalid token'));
  }
});

// Socket.IO Event Handler
io.on('connection', (socket) => {
  logger.info(`Socket connected: ${socket.id} (user ${socket.userId})`);
  socket.join(socket.userId);

  // Device registration (bound strictly to authenticated socket.userId)
  socket.on('register_device', () => {
    logger.info(`Device registered for verified user ${socket.userId} on socket ${socket.id}`);
    socket.join(socket.userId);
  });

  // Focus Session sync events scoped to authenticated user's room only
  socket.on('focus_session_update', async (data) => {
    const payload = (data && typeof data === 'object')
      ? { ...data, userId: socket.userId, timestamp: new Date().toISOString() }
      : { userId: socket.userId, timestamp: new Date().toISOString() };
    logger.info(`Session updated for user ${socket.userId}: ${payload.status} (source=${payload.source || 'unknown'})`);
    try {
      await updateActiveSessionState(socket.userId, payload);
    } catch (err) {
      logger.error(`Failed persisting active session state: ${err.message}`);
    }
    socket.to(socket.userId).emit('session_sync', payload);
  });

  socket.on('disconnect', () => {
    logger.info(`Socket disconnected: ${socket.id}`);
  });
});

// Centralized Error Handling Middleware (server-side stack logging only)
app.use((err, req, res, next) => {
  logger.error(`${err.stack}`);

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: 'Invalid JSON request payload'
    });
  }

  const status = err.statusCode || 500;
  const message = status >= 500 ? 'Internal Server Error' : (err.message || 'Request failed');

  res.status(status).json({
    success: false,
    error: message
  });
});

// Start Server bound to all interfaces (0.0.0.0) so localhost, emulator, and LAN devices can connect
const PORT = parseInt(process.env.PORT || '5000', 10);
const HOST = process.env.HOST || '0.0.0.0';

server.listen(PORT, HOST, () => {
  logger.info(
    `Focus Shield Backend Server listening on ${HOST}:${PORT} in ${process.env.NODE_ENV} mode.`
  );
});

module.exports = { app, server, io };
