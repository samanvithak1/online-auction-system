const Redis = require('ioredis');
require('dotenv').config();

const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  maxRetriesPerRequest: 0,
  enableOfflineQueue: false,
  retryStrategy() {
    return null; // Stop retrying immediately if Redis is unavailable
  },
});

redis.on('error', () => {
  // Silent error handler for offline Redis
});

module.exports = redis;
