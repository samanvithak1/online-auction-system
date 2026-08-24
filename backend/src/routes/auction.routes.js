const express = require('express');
const { query } = require('../config/db');
const redis = require('../config/redis');
const ActivityLog = require('../models/activity.model');

const router = express.Router();

// GET /api/auctions/:id
router.get('/:id', async (req, res, next) => {
  try {
    let { id } = req.params;
    const cacheKey = `auction:${id}:details`;

    // Handle 'default' alias to fetch first active auction
    if (id === 'default') {
      const firstAuctionRes = await query('SELECT id FROM auctions ORDER BY created_at ASC LIMIT 1');
      if (firstAuctionRes.rows.length > 0) {
        id = firstAuctionRes.rows[0].id;
      }
    }

    // 1. Try Redis cache
    try {
      const cachedData = await redis.get(cacheKey);
      if (cachedData) {
        const parsed = JSON.parse(cachedData);
        return res.status(200).json({ ...parsed, cached: true });
      }
    } catch (cacheErr) {
      // Ignore cache error, proceed to DB
    }

    // 2. Fetch from PostgreSQL (Source of Truth)
    const sql = `
      SELECT 
        a.id, 
        a.item_name, 
        a.description, 
        a.starting_price, 
        a.highest_bid, 
        a.highest_bidder_id, 
        u.name AS highest_bidder_name,
        a.start_time, 
        a.end_time, 
        a.status,
        a.created_at
      FROM auctions a
      LEFT JOIN users u ON a.highest_bidder_id = u.id
      WHERE a.id = $1
    `;
    const result = await query(sql, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Auction not found' });
    }

    const auction = result.rows[0];

    // Check expiry dynamically
    const now = new Date();
    const endTime = new Date(auction.end_time);

    if (now >= endTime && auction.status === 'ACTIVE') {
      await query("UPDATE auctions SET status = 'ENDED' WHERE id = $1", [id]);
      auction.status = 'ENDED';
    }

    const responsePayload = {
      id: auction.id,
      item_name: auction.item_name,
      description: auction.description,
      starting_price: parseFloat(auction.starting_price),
      highest_bid: parseFloat(auction.highest_bid),
      highest_bidder_id: auction.highest_bidder_id,
      highest_bidder_name: auction.highest_bidder_name || 'No bids yet',
      start_time: auction.start_time,
      end_time: auction.end_time,
      status: auction.status,
      created_at: auction.created_at,
    };

    // 3. Populate Redis Cache (TTL 5 seconds)
    try {
      await redis.set(cacheKey, JSON.stringify(responsePayload), 'EX', 5);
    } catch (cacheErr) {
      // Ignore cache write error
    }

    // Audit log
    ActivityLog.create({
      auctionId: id,
      action: 'AUCTION_RETRIEVED',
      metadata: { ip: req.ip },
    }).catch(() => {});

    return res.status(200).json(responsePayload);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
