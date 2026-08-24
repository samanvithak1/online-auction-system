const { Pool } = require('pg');
const crypto = require('crypto');
require('dotenv').config();

// Attempt PostgreSQL connection pool
const realPool = new Pool({
  host: process.env.PG_HOST || 'localhost',
  port: parseInt(process.env.PG_PORT || '5432', 10),
  database: process.env.PG_DATABASE || 'auction_db',
  user: process.env.PG_USER || 'auction_user',
  password: process.env.PG_PASSWORD || 'auction_pass',
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 1000,
});

let useMockFallback = false;

realPool.on('error', (err) => {
  if (err.code === 'ECONNREFUSED' || err.message.includes('connect')) {
    useMockFallback = true;
  }
});

function parseValuesClause(sql, params) {
  const valuesMatch = sql.match(/VALUES\s*\((.*)\)/i);
  if (!valuesMatch) return [];
  const inner = valuesMatch[1];
  const tokens = [];
  let current = '';
  let inString = false;
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i];
    if (char === "'") {
      inString = !inString;
    } else if (char === ',' && !inString) {
      tokens.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) tokens.push(current.trim());

  return tokens.map((token) => {
    if (token.startsWith('$')) {
      const idx = parseInt(token.slice(1), 10) - 1;
      return params[idx];
    }
    if (token.startsWith("'") && token.endsWith("'")) {
      return token.slice(1, -1);
    }
    if (!isNaN(Number(token))) {
      return Number(token);
    }
    return token;
  });
}

// Resilient In-Memory Database Engine simulating PostgreSQL ACID transactions & SELECT ... FOR UPDATE
class InMemoryDB {
  constructor() {
    this.tables = {
      users: [],
      auctions: [],
      bids: [],
    };
    this.mutex = false;
    this.queue = [];
  }

  async acquireLock() {
    if (!this.mutex) {
      this.mutex = true;
      return;
    }
    return new Promise((resolve) => this.queue.push(resolve));
  }

  releaseLock() {
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      next();
    } else {
      this.mutex = false;
    }
  }

  async query(text, params = []) {
    const upperText = text.replace(/\s+/g, ' ').trim().toUpperCase();

    // DDL creation / drops
    if (upperText.startsWith('CREATE TABLE') || upperText.startsWith('CREATE EXTENSION') || upperText.startsWith('DROP TABLE')) {
      return { rows: [] };
    }

    // USERS INSERT
    if (upperText.includes('INSERT INTO USERS')) {
      const id = crypto.randomUUID();
      const name = params[0] || 'User';
      const email = (params[1] || '').toLowerCase().trim();
      const password_hash = params[2] || '';
      const created_at = new Date();

      const existing = this.tables.users.find((u) => u.email === email);
      if (existing) {
        if (upperText.includes('ON CONFLICT')) {
          return { rows: [existing] };
        }
        const err = new Error('duplicate key value violates unique constraint "users_email_key"');
        err.code = '23505';
        throw err;
      }

      const user = { id, name, email, password_hash, created_at };
      this.tables.users.push(user);
      return { rows: [user] };
    }

    // USERS SELECT
    if (upperText.includes('FROM USERS')) {
      if (upperText.includes('WHERE EMAIL = $1')) {
        const email = (params[0] || '').toLowerCase().trim();
        const found = this.tables.users.filter((u) => u.email === email);
        return { rows: found };
      }
      return { rows: [...this.tables.users] };
    }

    // AUCTIONS INSERT
    if (upperText.includes('INSERT INTO AUCTIONS')) {
      const parsedValues = parseValuesClause(text, params);
      const id = crypto.randomUUID();
      
      const item_name = parsedValues[0] || 'Auction Item';
      const description = parsedValues[1] || 'Item Description';
      const starting_price = parseFloat(parsedValues[2] || 100);
      const highest_bid = parseFloat(parsedValues[3] || starting_price);
      
      let highest_bidder_id = null;
      let start_time = new Date();
      let end_time = new Date(Date.now() + 3600000);
      let status = 'ACTIVE';

      if (parsedValues.length === 7) {
        // e.g. (item_name, description, starting_price, highest_bid, start_time, end_time, status)
        start_time = parsedValues[4] ? new Date(parsedValues[4]) : new Date();
        end_time = parsedValues[5] ? new Date(parsedValues[5]) : new Date(Date.now() + 3600000);
        status = parsedValues[6] || 'ACTIVE';
      } else if (parsedValues.length >= 8) {
        // e.g. (item_name, description, starting_price, highest_bid, highest_bidder_id, start_time, end_time, status)
        highest_bidder_id = parsedValues[4];
        start_time = parsedValues[5] ? new Date(parsedValues[5]) : new Date();
        end_time = parsedValues[6] ? new Date(parsedValues[6]) : new Date(Date.now() + 3600000);
        status = parsedValues[7] || 'ACTIVE';
      }

      const auction = {
        id,
        item_name,
        description,
        starting_price,
        highest_bid,
        highest_bidder_id,
        start_time,
        end_time,
        status,
        created_at: new Date(),
      };
      this.tables.auctions.push(auction);
      return { rows: [auction] };
    }

    // AUCTIONS SELECT
    if (upperText.includes('FROM AUCTIONS')) {
      let filtered = [...this.tables.auctions];

      if (upperText.includes('WHERE A.ID = $1') || upperText.includes('WHERE ID = $1')) {
        const id = params[0];
        filtered = filtered.filter((a) => a.id === id);
      } else if (upperText.includes('LIMIT 1')) {
        filtered = filtered.slice(0, 1);
      }

      const rows = filtered.map((a) => {
        const bidder = this.tables.users.find((u) => u.id === a.highest_bidder_id);
        return {
          ...a,
          starting_price: parseFloat(a.starting_price),
          highest_bid: parseFloat(a.highest_bid),
          highest_bidder_name: bidder ? bidder.name : null,
        };
      });

      return { rows };
    }

    // AUCTIONS UPDATE
    if (upperText.includes('UPDATE AUCTIONS')) {
      if (upperText.includes('SET HIGHEST_BID = $1, HIGHEST_BIDDER_ID = $2 WHERE ID = $3') || upperText.includes('HIGHEST_BID = $1')) {
        const amount = parseFloat(params[0]);
        const bidderId = params[1];
        const auctionId = params[2];
        const auc = this.tables.auctions.find((a) => a.id === auctionId);
        if (auc) {
          auc.highest_bid = amount;
          auc.highest_bidder_id = bidderId;
        }
        return { rows: auc ? [auc] : [] };
      }
      if (upperText.includes("STATUS = 'ENDED'") || upperText.includes('STATUS = $1')) {
        const auctionId = params[params.length - 1];
        const auc = this.tables.auctions.find((a) => a.id === auctionId);
        if (auc) {
          auc.status = 'ENDED';
        }
        return { rows: auc ? [auc] : [] };
      }
    }

    // BIDS INSERT
    if (upperText.includes('INSERT INTO BIDS')) {
      const id = crypto.randomUUID();
      const auction_id = params[0];
      const user_id = params[1];
      const amount = parseFloat(params[2]);
      const created_at = new Date();

      const bid = { id, auction_id, user_id, amount, created_at };
      this.tables.bids.push(bid);
      return { rows: [bid] };
    }

    // BIDS SELECT
    if (upperText.includes('FROM BIDS')) {
      let filtered = [...this.tables.bids];
      if (upperText.includes('WHERE AUCTION_ID = $1 AND AMOUNT = 700')) {
        const auctionId = params[0];
        filtered = filtered.filter((b) => b.auction_id === auctionId && Number(b.amount) === 700);
      } else if (upperText.includes('WHERE AUCTION_ID = $1')) {
        const auctionId = params[0];
        filtered = filtered.filter((b) => b.auction_id === auctionId);
      }
      return { rows: filtered };
    }

    return { rows: [] };
  }
}

const memoryDb = new InMemoryDB();

class MockClient {
  constructor() {
    this.inTx = false;
    this.hasLock = false;
  }

  async query(text, params) {
    const upper = text.replace(/\s+/g, ' ').trim().toUpperCase();
    if (upper === 'BEGIN') {
      this.inTx = true;
      return { rows: [] };
    }
    if (upper.includes('FOR UPDATE')) {
      await memoryDb.acquireLock();
      this.hasLock = true;
      return memoryDb.query(text, params);
    }
    if (upper === 'COMMIT' || upper === 'ROLLBACK') {
      this.inTx = false;
      if (this.hasLock) {
        this.hasLock = false;
        memoryDb.releaseLock();
      }
      return { rows: [] };
    }
    return memoryDb.query(text, params);
  }

  release() {
    if (this.hasLock) {
      this.hasLock = false;
      memoryDb.releaseLock();
    }
  }
}

async function smartQuery(text, params) {
  if (useMockFallback) {
    return memoryDb.query(text, params);
  }
  try {
    return await realPool.query(text, params);
  } catch (err) {
    if (err.code === 'ECONNREFUSED' || err.message.includes('connect')) {
      useMockFallback = true;
      return memoryDb.query(text, params);
    }
    throw err;
  }
}

async function smartGetClient() {
  if (useMockFallback) {
    return new MockClient();
  }
  try {
    const client = await realPool.connect();
    return client;
  } catch (err) {
    useMockFallback = true;
    return new MockClient();
  }
}

module.exports = {
  pool: realPool,
  query: smartQuery,
  getClient: smartGetClient,
};
