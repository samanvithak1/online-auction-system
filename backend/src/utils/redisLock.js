const crypto = require('crypto');
const redis = require('../config/redis');

/**
 * Acquire a distributed lock in Redis.
 * SET key token NX PX ttl
 * @param {string} lockKey
 * @param {number} ttlMs
 * @returns {Promise<string|null>} Lock token if acquired, null if failed
 */
async function acquireLock(lockKey, ttlMs = 3000) {
  const token = crypto.randomUUID();
  try {
    const result = await redis.set(lockKey, token, 'PX', ttlMs, 'NX');
    if (result === 'OK') {
      return token;
    }
    return null;
  } catch (error) {
    console.warn(`Redis lock acquire failed for ${lockKey}, falling back to PostgreSQL row lock:`, error.message);
    // Return dummy token so request proceeds to PostgreSQL row lock
    return `fallback-${token}`;
  }
}

/**
 * Release a distributed lock in Redis safely matching the token.
 * Uses atomic Lua script.
 * @param {string} lockKey
 * @param {string} token
 */
async function releaseLock(lockKey, token) {
  if (!token || token.startsWith('fallback-')) {
    return;
  }
  const luaScript = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  try {
    await redis.eval(luaScript, 1, lockKey, token);
  } catch (error) {
    console.warn(`Redis lock release warning for ${lockKey}:`, error.message);
  }
}

module.exports = {
  acquireLock,
  releaseLock,
};
