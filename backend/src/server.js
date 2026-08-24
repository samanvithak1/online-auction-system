const app = require('./app');
const { pool, query } = require('./config/db');
const { connectMongo } = require('./config/mongo');
require('./config/redis');
require('dotenv').config();

const PORT = process.env.PORT || 5000;

async function seedInitialData() {
  try {
    // 1. Ensure table schema exists
    await query(`
      CREATE TABLE IF NOT EXISTS users (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(100) NOT NULL,
          email VARCHAR(255) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS auctions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          item_name VARCHAR(255) NOT NULL,
          description TEXT,
          starting_price NUMERIC(12, 2) NOT NULL CHECK (starting_price >= 0),
          highest_bid NUMERIC(12, 2) NOT NULL CHECK (highest_bid >= starting_price),
          highest_bidder_id UUID REFERENCES users(id) ON DELETE SET NULL,
          start_time TIMESTAMPTZ NOT NULL,
          end_time TIMESTAMPTZ NOT NULL CHECK (end_time > start_time),
          status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ENDED', 'CANCELLED')),
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS bids (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Check if default auction exists
    const checkResult = await query('SELECT id FROM auctions LIMIT 1');
    if (checkResult.rows.length === 0) {
      console.log('Seeding default single-item auction...');
      
      // Create seed user for initial bidder
      const seedUser = await query(`
        INSERT INTO users (name, email, password_hash)
        VALUES ('Initial Seller', 'seller@auction.com', '$2b$10$wN30u4nN2mP7kGj2uE1Bfe7K9t/1G4Tz/K2cW3N4T5Y6Z7A8B9C0D')
        ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
        RETURNING id;
      `);
      const sellerId = seedUser.rows[0].id;

      // Create initial seed auction
      // Set end_time to 2 hours from now
      const startTime = new Date();
      const endTime = new Date(Date.now() + 2 * 60 * 60 * 1000);

      const seededAuction = await query(
        `
        INSERT INTO auctions (item_name, description, starting_price, highest_bid, highest_bidder_id, start_time, end_time, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')
        RETURNING id, item_name, highest_bid;
      `,
        [
          'Vintage Rolex Submariner (1982 Edition)',
          'Rare 1982 Vintage Rolex Submariner stainless steel luxury watch in pristine condition. Certified original box & papers included.',
          500.00,
          650.00, // Initial highest bid = ₹650 as per specification!
          sellerId,
          startTime,
          endTime,
        ]
      );

      console.log('Seeded Auction Created:', seededAuction.rows[0]);
    } else {
      console.log('Existing auction item found in PostgreSQL');
    }
  } catch (err) {
    console.error('Database seeding error:', err.message);
  }
}

async function startServer() {
  await connectMongo();
  await seedInitialData();

  app.listen(PORT, () => {
    console.log(`=================================================`);
    console.log(`🚀 Online Auction Backend Server running on port ${PORT}`);
    console.log(`=================================================`);
  });
}

startServer();
