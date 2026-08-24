# Video Walkthrough & Presentation Script

**Project:** High-Concurrency Single-Item Online Auction System  
**Estimated Time:** 8–10 Minutes  
**Presenter:** Senior Full-Stack Engineer  

---

## 1. Introduction (0:00 - 0:45)

**[Visual: Presenter on screen or displaying slide with Architecture Title]**

> "Hello everyone! Welcome to the architecture and implementation walkthrough of our Single-Item Online Auction System.
> 
> When building an online auction platform, the single hardest challenge is handling **high concurrency**. Imagine an auction with an item currently at ₹650. Two users—User A and User B—both hit the 'Place Bid' button for ₹700 at the exact same millisecond. 
> 
> If your system isn't architected correctly, both bids might be processed, creating a double-winner scenario or database corruption. In our system, we guarantee with 100% mathematical and database certainty that **exactly ONE bid succeeds with HTTP 201**, **exactly ONE is rejected with HTTP 409**, and **under no circumstances can both win**.
> 
> Let's look at how we built this using Node.js, Express, PostgreSQL, MongoDB, Redis, and React."

---

## 2. Live Demo (0:45 - 2:15)

**[Visual: Screen recording showing React Frontend at `http://localhost:3000`]**

> "Here is our live frontend interface built with React and Vite. 
> 
> Notice our feature item: *Vintage Rolex Submariner (1982 Edition)*. The starting price is ₹500, and the current highest bid is ₹650.
> 
> 1. **Authentication:** I will register a new user named 'Alice'. Upon registration, our backend hashes Alice's password with `bcrypt` (10 salt rounds) and issues a stateless JWT token stored securely in the client session.
> 2. **Real-time Polling & Countdown:** Notice the countdown timer displaying hours, minutes, and seconds remaining. The client polls the backend every 2 seconds for live status updates.
> 3. **Bidding Action:** Alice enters a bid of ₹700 using our quick-add button (+₹50) and clicks 'Submit Bid'. The UI instantly updates to show Alice as the current highest bidder at ₹700!
> 4. **Validation:** If Alice or another user attempts to bid ₹700 again, our backend instantly returns an HTTP 409 Conflict: *'Bid amount must be strictly greater than current highest bid of ₹700'*."

---

## 3. Architecture Overview (2:15 - 3:30)

**[Visual: Display Architecture Diagram]**

> "Let's examine our technical stack and database separation of concerns:
> 
> - **PostgreSQL 16:** This is our primary relational database and sole transactional **Source of Truth**. It stores user accounts, auction items, and bid history.
> - **MongoDB 7:** Used exclusively for **asynchronous activity audit logs**. Every bid attempt, outbid rejection, or user login is logged in MongoDB without blocking the main PostgreSQL bidding transaction. If MongoDB goes down, bids continue succeeding cleanly.
> - **Redis 7:** Provides three key services:
>   1. Read cache (`auction:{id}:details`) with 5-second TTL.
>   2. Edge distributed lock (`SET key token NX PX 3000`).
>   3. IP-based sliding window rate limiter (20 bids/min).
> - **Node.js & Express:** The API layer coordinating requests with Helmet security headers, input validation, and CORS protection."

---

## 4. Database Design (3:30 - 4:30)

**[Visual: Code snippet of `schema.sql`]**

> "Let's review our PostgreSQL schema:
> - All primary keys use `UUID` generated via `gen_random_uuid()` to prevent ID enumeration attacks.
> - Monetary values use PostgreSQL `NUMERIC(12, 2)` to eliminate floating-point rounding errors.
> - Timestamps use `TIMESTAMPTZ` for precise UTC timezone synchronization.
> - We enforce table check constraints (`CHECK (highest_bid >= starting_price)` and `CHECK (end_time > start_time)`).
> - We created performance indexes on `bids(auction_id)`, `bids(user_id)`, and `auctions(status, end_time)`."

---

## 5. Redis Strategy (4:30 - 5:30)

**[Visual: Display Redis Code snippets from `redis.js` and `redisLock.js`]**

> "Redis plays a crucial supporting role, but let me emphasize a **CRITICAL RULE**: Redis and MongoDB are NEVER the source of truth for bid validation.
> 
> We use Redis to cache `GET /api/auctions/:id` read responses. When a read request hits Redis, it resolves in under 5 milliseconds. Whenever a successful bid transaction commits in PostgreSQL, we explicitly invalidate the Redis cache (`DEL auction:{id}:details`).
> 
> To reduce database lock contention during traffic spikes, our backend attempts to acquire an edge distributed lock (`SET auction:lock:{auctionId} token NX PX 3000`). If acquired, the request proceeds into PostgreSQL. When released, an atomic Lua script verifies the token before deletion."

---

## 6. Concurrency Deep Dive: `SELECT ... FOR UPDATE` (5:30 - 7:00)

**[Visual: Display `bid.routes.js` transaction block and test execution]**

> "Now for the most critical part of our system: **Concurrency Control**.
> 
> How do we prevent race conditions when User A and User B both submit ₹700 at ₹650 starting bid?
> 
> We use PostgreSQL explicit row-level locking with `BEGIN` and `SELECT ... FOR UPDATE`. Here is the step-by-step transaction flow:
> 
> 1. User A's HTTP request arrives at $t_0$, opens a DB client connection, and executes `BEGIN;`.
> 2. User A executes `SELECT * FROM auctions WHERE id = $1 FOR UPDATE;`. PostgreSQL immediately grants an exclusive row lock on that auction record to User A.
> 3. User B's HTTP request arrives at $t_0 + 1\text{ms}$, executes `BEGIN;`, and issues `SELECT ... FOR UPDATE;`. Because User A holds the row lock, **PostgreSQL forces User B's thread to WAIT**.
> 4. Inside User A's transaction, Node.js checks: `700 > 650` is `true`. User A inserts the bid, updates `highest_bid = 700`, and executes `COMMIT;`.
> 5. The moment User A commits, PostgreSQL releases the row lock.
> 6. User B's blocked query unblocks and executes `SELECT ... FOR UPDATE;`. User B reads the *newly updated* row state: `highest_bid = 700`!
> 7. Node.js evaluates User B's condition: `700 > 700` is **`false`**.
> 8. User B's transaction issues `ROLLBACK;` and our API returns **HTTP 409 Conflict**: *'Bid amount must be strictly greater than current highest bid of ₹700'*.
> 
> In our automated test `concurrency.test.js`, we use `Promise.all` to launch concurrent ₹700 bids. The test proves that exactly one request returns HTTP 201, exactly one returns HTTP 409, and the final database bid is ₹700."

---

## 7. Auction Expiry Solution (7:00 - 7:45)

**[Visual: Code snippet showing `now >= endTime` check inside `bid.routes.js`]**

> "How do we handle auction expiration?
> 
> Frontend timers can be tampered with or delayed by client system clock skew. Therefore, **the backend PostgreSQL transaction is the final authority for expiry**.
> 
> Inside the locked `SELECT ... FOR UPDATE` transaction, we compare the current server timestamp `NOW()` against `auction.end_time`. If `NOW() >= end_time`, the backend automatically marks the auction status as `'ENDED'`, commits, and rejects the bid with HTTP 409 Conflict. A bid arriving even 1 millisecond late is safely rejected."

---

## 8. Security & Failure Handling (7:45 - 8:45)

**[Visual: Code snippets of `app.js` and `errorHandler.js`]**

> "Security is baked into every layer:
> - Passwords hashed with `bcrypt` (10 rounds).
> - JWT tokens for authenticated routes.
> - Parameterized SQL queries preventing SQL Injection.
> - `helmet()` middleware setting HTTP security headers.
> - Redis rate limiting blocking spam beyond 20 requests per minute per IP.
> - Clean error handling returning structured JSON with **zero stack trace leaks**.
> 
> **Failure Resilience:**
> - If PostgreSQL fails: bids fail cleanly with 500 error; no corrupt state.
> - If Redis fails: backend falls back to PostgreSQL row locking directly; 100% correctness maintained.
> - If MongoDB fails: audit log catch block logs a warning; bid transaction completes cleanly."

---

## 9. Trade-Offs & Future Improvements (8:45 - 9:30)

**[Visual: Presenter concluding slide]**

> "To wrap up, let's discuss trade-offs and future scaling:
> 
> **Trade-Off:** Using `SELECT ... FOR UPDATE` prioritizes absolute correctness over infinite throughput. For ultra-high volume auctions with millions of concurrent bidders, database connection pool queuing can occur. Edge locking with Redis helps flatten these spikes.
> 
> **Future Enhancements:**
> 1. **WebSockets / SSE:** Replace 2s HTTP polling with push notifications for instantaneous UI updates.
> 2. **Sniper Protection:** Automatically extend auction duration by 2 minutes if a bid is placed in the final 30 seconds.
> 3. **PostgreSQL Read Replicas:** Direct non-locking GET requests to read replicas while keeping writes on the primary DB.
> 
> Thank you for watching! All setup and test execution commands are provided in our `README.md`."

---
