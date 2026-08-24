const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const redis = require('./config/redis');

const authRoutes = require('./routes/auth.routes');
const auctionRoutes = require('./routes/auction.routes');
const bidRoutes = require('./routes/bid.routes');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Security Middleware
app.use(helmet());
app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json());

// Rate Limiter for Bidding (20 requests per 1 minute per IP)
let bidRateLimiterStore;
if (redis.status === 'ready') {
  try {
    bidRateLimiterStore = new RedisStore({
      sendCommand: (...args) => redis.call(...args),
      prefix: 'ratelimit:bid:',
    });
  } catch (err) {
    // Fall back to memory store
  }
}

const bidRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20, // 20 requests per minute
  standardHeaders: true,
  legacyHeaders: false,
  store: bidRateLimiterStore, // Memory store fallback when undefined
  message: { error: 'Too many bidding attempts. Rate limit exceeded (20 req/min).' },
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/auctions', auctionRoutes);
app.use('/api/bids', bidRateLimiter, bidRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Global Error Handler
app.use(errorHandler);

module.exports = app;
