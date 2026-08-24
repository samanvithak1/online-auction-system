const express = require('express');
const { getClient } = require('../config/db');
const redis = require('../config/redis');
const { acquireLock, releaseLock } = require('../utils/redisLock');
const { authenticateToken } = require('../middleware/auth');
const { validateBid } = require('../middleware/validate');
const ActivityLog = require('../models/activity.model');

const router = express.Router();

// POST /api/bids/:auctionId
router.post('/:auctionId', authenticateToken, validateBid, async (req, res, next) => {
  const { auctionId } = req.params;
  const { amount } = req.body;
  const userId = req.user.userId;

  const lockKey = `auction:lock:${auctionId}`;
  let lockToken = null;
  let client = null;

  try {
    // 1. Edge Redis Distributed Lock Attempt
    lockToken = await acquireLock(lockKey, 3000);
    if (!lockToken) {
      return res.status(409).json({
        error: 'High bidding traffic detected. Please try placing your bid again immediately.',
      });
    }

    // 2. Get PostgreSQL client for explicit transaction
    client = await getClient();

    // 3. Begin Transaction
    await client.query('BEGIN');

    // 4. CRITICAL ROW-LEVEL LOCK: SELECT FOR UPDATE
    const selectSql = `
      SELECT id, item_name, starting_price, highest_bid, highest_bidder_id, start_time, end_time, status 
      FROM auctions 
      WHERE id = $1 
      FOR UPDATE
    `;
    const auctionResult = await client.query(selectSql, [auctionId]);

    if (auctionResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Auction not found' });
    }

    const auction = auctionResult.rows[0];
    const currentHighest = parseFloat(auction.highest_bid);
    const now = new Date();
    const endTime = new Date(auction.end_time);

    // 5. Check auction status
    if (auction.status !== 'ACTIVE') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Auction is not active' });
    }

    // 6. Check auction expiry inside locked transaction
    if (now >= endTime) {
      // Mark as ENDED in DB
      await client.query("UPDATE auctions SET status = 'ENDED' WHERE id = $1", [auctionId]);
      await client.query('COMMIT');

      // Async audit log
      ActivityLog.create({
        userId,
        auctionId,
        action: 'BID_REJECTED_EXPIRED',
        metadata: { amount, endTime, now, ip: req.ip },
      }).catch(() => {});

      return res.status(409).json({ error: 'Auction has ended. No further bids accepted.' });
    }

    // 7. Check bid amount strictly > highest_bid
    if (amount <= currentHighest) {
      await client.query('ROLLBACK');

      // Async audit log
      ActivityLog.create({
        userId,
        auctionId,
        action: 'BID_REJECTED_OUTBID',
        metadata: { amount, currentHighest, reason: 'Bid must be strictly greater than current highest', ip: req.ip },
      }).catch(() => {});

      return res.status(409).json({
        error: `Bid amount must be strictly greater than current highest bid of ₹${currentHighest}`,
      });
    }

    // 8. INSERT bid record
    const insertBidSql = `
      INSERT INTO bids (auction_id, user_id, amount)
      VALUES ($1, $2, $3)
      RETURNING id, auction_id, user_id, amount, created_at
    `;
    const bidResult = await client.query(insertBidSql, [auctionId, userId, amount]);
    const newBid = bidResult.rows[0];

    // 9. UPDATE auction state (highest_bid & highest_bidder_id)
    const updateAuctionSql = `
      UPDATE auctions 
      SET highest_bid = $1, highest_bidder_id = $2
      WHERE id = $3
    `;
    await client.query(updateAuctionSql, [amount, userId, auctionId]);

    // 10. COMMIT Transaction
    await client.query('COMMIT');

    // 11. Invalidate Redis Cache
    try {
      await redis.del(`auction:${auctionId}:details`);
    } catch (cacheErr) {
      console.warn('Redis Cache Invalidation Warning:', cacheErr.message);
    }

    // 12. Async Audit Logging to MongoDB
    ActivityLog.create({
      userId,
      auctionId,
      action: 'BID_PLACED',
      metadata: { bidId: newBid.id, amount, previousHighest: currentHighest, ip: req.ip },
    }).catch(() => {});

    return res.status(201).json({
      message: 'Bid accepted successfully',
      bid: {
        id: newBid.id,
        auction_id: newBid.auction_id,
        user_id: newBid.user_id,
        amount: parseFloat(newBid.amount),
        created_at: newBid.created_at,
      },
    });
  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rbErr) {
        console.error('Rollback error:', rbErr.message);
      }
    }
    next(error);
  } finally {
    if (client) {
      client.release();
    }
    if (lockToken) {
      await releaseLock(lockKey, lockToken);
    }
  }
});

module.exports = router;
