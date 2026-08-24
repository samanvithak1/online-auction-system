const request = require('supertest');
const app = require('../src/app');
const { query } = require('../src/config/db');

describe('Auction API & Bidding Validation', () => {
  let userToken;
  let userId;
  let auctionId;

  beforeAll(async () => {
    // Register test bidder
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Auction Test Bidder',
      email: `bidder_auc_${Date.now()}@example.com`,
      password: 'password123',
    });
    userToken = regRes.body.token;
    userId = regRes.body.user.id;

    // Create a dedicated test auction in DB
    const startTime = new Date();
    const endTime = new Date(Date.now() + 1 * 60 * 60 * 1000); // 1 hr from now
    const aucRes = await query(
      `
      INSERT INTO auctions (item_name, description, starting_price, highest_bid, highest_bidder_id, start_time, end_time, status)
      VALUES ('Test Item', 'Description', 100.00, 200.00, $1, $2, $3, 'ACTIVE')
      RETURNING id;
    `,
      [userId, startTime, endTime]
    );
    auctionId = aucRes.rows[0].id;
  });

  it('should retrieve auction details (200)', async () => {
    const res = await request(app).get(`/api/auctions/${auctionId}`);

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveProperty('id', auctionId);
    expect(parseFloat(res.body.highest_bid)).toBe(200);
  });

  it('should accept a strictly higher bid (201)', async () => {
    const res = await request(app)
      .post(`/api/bids/${auctionId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ amount: 250 });

    expect(res.statusCode).toBe(201);
    expect(res.body.bid.amount).toBe(250);
  });

  it('should reject a lower or equal bid (409)', async () => {
    const res = await request(app)
      .post(`/api/bids/${auctionId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ amount: 250 }); // Equal bid

    expect(res.statusCode).toBe(409);
    expect(res.body.error).toMatch(/strictly greater/i);
  });

  it('should reject bid on expired auction (409)', async () => {
    // Create an expired auction
    const pastStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const pastEnd = new Date(Date.now() - 1 * 60 * 60 * 1000);
    const expRes = await query(
      `
      INSERT INTO auctions (item_name, description, starting_price, highest_bid, start_time, end_time, status)
      VALUES ('Expired Item', 'Desc', 50.00, 50.00, $1, $2, 'ACTIVE')
      RETURNING id;
    `,
      [pastStart, pastEnd]
    );
    const expiredAuctionId = expRes.rows[0].id;

    const res = await request(app)
      .post(`/api/bids/${expiredAuctionId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ amount: 100 });

    expect(res.statusCode).toBe(409);
    expect(res.body.error).toMatch(/ended/i);
  });
});
