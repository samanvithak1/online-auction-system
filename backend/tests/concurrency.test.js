const request = require('supertest');
const app = require('../src/app');
const { query } = require('../src/config/db');

describe('Critical Concurrency Test: Simultaneous Bids', () => {
  let userAToken, userBToken;
  let userAId, userBId;
  let auctionId;

  beforeAll(async () => {
    // 1. Register User A
    const regA = await request(app).post('/api/auth/register').send({
      name: 'User A Concurrency',
      email: `user_a_${Date.now()}@example.com`,
      password: 'password123',
    });
    userAToken = regA.body.token;
    userAId = regA.body.user.id;

    // 2. Register User B
    const regB = await request(app).post('/api/auth/register').send({
      name: 'User B Concurrency',
      email: `user_b_${Date.now()}@example.com`,
      password: 'password123',
    });
    userBToken = regB.body.token;
    userBId = regB.body.user.id;

    // 3. Create fresh auction with starting bid ₹500 and current highest bid ₹650
    const startTime = new Date();
    const endTime = new Date(Date.now() + 1 * 60 * 60 * 1000);
    const aucRes = await query(
      `
      INSERT INTO auctions (item_name, description, starting_price, highest_bid, highest_bidder_id, start_time, end_time, status)
      VALUES ('Race Condition Rolex', 'High concurrency test item', 500.00, 650.00, $1, $2, $3, 'ACTIVE')
      RETURNING id;
    `,
      [userAId, startTime, endTime]
    );
    auctionId = aucRes.rows[0].id;
  });

  it('should handle simultaneous ₹700 bids by User A & User B on ₹650 starting bid with exactly ONE success (201) and ONE rejection (409)', async () => {
    // Verify initial highest bid is ₹650
    const initialAuctionRes = await query('SELECT highest_bid FROM auctions WHERE id = $1', [auctionId]);
    expect(parseFloat(initialAuctionRes.rows[0].highest_bid)).toBe(650);

    // Prepare two parallel HTTP POST bid requests for ₹700
    const requestA = request(app)
      .post(`/api/bids/${auctionId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ amount: 700 });

    const requestB = request(app)
      .post(`/api/bids/${auctionId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ amount: 700 });

    // Execute concurrently using Promise.all
    const [responseA, responseB] = await Promise.all([requestA, requestB]);

    const statusCodes = [responseA.statusCode, responseB.statusCode];

    // Assert status codes: Exactly one 201 Created and one 409 Conflict
    expect(statusCodes).toContain(201);
    expect(statusCodes).toContain(409);

    // Verify DB State
    const finalAuctionRes = await query(
      'SELECT highest_bid, highest_bidder_id FROM auctions WHERE id = $1',
      [auctionId]
    );
    const finalHighestBid = parseFloat(finalAuctionRes.rows[0].highest_bid);
    const finalHighestBidder = finalAuctionRes.rows[0].highest_bidder_id;

    // Final highest bid must be exactly ₹700
    expect(finalHighestBid).toBe(700);

    // Exactly one user must be the winner (either User A or User B)
    expect([userAId, userBId]).toContain(finalHighestBidder);

    // Verify bids table has exactly 1 bid record created for ₹700
    const bidsTableRes = await query('SELECT * FROM bids WHERE auction_id = $1 AND amount = 700', [auctionId]);
    expect(bidsTableRes.rows.length).toBe(1);
  });
});
