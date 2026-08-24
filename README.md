# Concurrency-Safe Single-Item Online Auction System

A production-grade, full-stack single-item online auction system engineered to handle high-concurrency bidding without race conditions or double-winner anomalies.

---

## Architecture Overview

```
+-----------------------------------------------------------------------+
|                            React + Vite SPA                           |
|       (Login / Register / Auction View / Real-time Bid Form)          |
+-----------------------------------------------------------------------+
                                   |
                                   | HTTP / REST (JWT Bearer)
                                   v
+-----------------------------------------------------------------------+
|                         Node.js / Express API                         |
|   +-------------------+  +--------------------+  +----------------+   |
|   | Helmet / Security |  | Auth / Validate    |  | Rate Limiter   |   |
|   +-------------------+  +--------------------+  +----------------+   |
+-----------------------------------------------------------------------+
         |                                   |                    |
         | Redis Lock & Cache                | ACID Transaction   | Async Audit Log
         v                                   v                    v
+------------------+              +--------------------+  +------------------+
|     Redis 7      |              |   PostgreSQL 16    |  |    MongoDB 7     |
| (Lock/Cache/RL)  |              | (Source of Truth)  |  |  (Activity Logs) |
+------------------+              +--------------------+  +------------------+
```

### Component Responsibilities:
- **PostgreSQL 16 (Primary DB & Source of Truth):** Stores `users`, `auctions`, and `bids`. Executes transactional row-level locks via `SELECT ... FOR UPDATE` to guarantee that concurrent bids are strictly serialized and zero race conditions occur.
- **MongoDB 7 (Secondary DB):** Asynchronous append-only audit trail logging user actions (`BID_PLACED`, `BID_REJECTED_OUTBID`, `BID_REJECTED_EXPIRED`, `USER_LOGIN`). Failures in MongoDB never roll back PostgreSQL bids.
- **Redis 7 (Cache & Edge Guard):** Fast 5s TTL read caching for auction details (`GET /api/auctions/:id`), distributed lock (`SET key token NX PX ttl`), and sliding-window rate limiting (20 req/min/IP).
- **Node.js + Express:** REST API gateway handling input validation, bcrypt password hashing, JWT authorization, and transaction orchestration.
- **React + Vite:** Responsive single-page application featuring live 2-second polling, countdown timers, fast-bid increment buttons (+₹50, +₹100, +₹500), and intuitive feedback banners.

---

## Features

- **Strict Concurrency Protection:** Guarantees that when multiple users bid identical amounts (e.g., ₹700 on ₹650 starting bid) at the exact same millisecond, exactly ONE succeeds (HTTP 201) and ONE is rejected (HTTP 409).
- **Backend-Enforced Expiry:** Auction expiry is validated inside the PostgreSQL transaction. Bids submitted milliseconds after `end_time` are rejected with HTTP 409.
- **High Read Performance:** Caching layer yields < 5ms response time for GET requests.
- **Rate Limiting:** Protects endpoints against spamming (20 bids/min per IP).
- **Full Security Suite:** Helmet security headers, CORS restrictions, parameterized SQL queries, bcrypt salt rounds, JWT tokens.

---

## Prerequisites

- **Node.js:** v18.0.0 or later
- **npm:** v9.0.0 or later
- **Docker & Docker Compose:** Required for running containerized PostgreSQL, MongoDB, and Redis instances.

---

## Environment Variables

### Backend (`backend/.env`)
```env
PORT=5000
NODE_ENV=development
PG_HOST=localhost
PG_PORT=5432
PG_DATABASE=auction_db
PG_USER=auction_user
PG_PASSWORD=auction_pass
MONGO_URI=mongodb://localhost:27017/auction_logs
REDIS_HOST=localhost
REDIS_PORT=6379
JWT_SECRET=super-secret-auction-jwt-key-2026
```

### Frontend (`frontend/.env`)
```env
VITE_API_URL=http://localhost:5000/api
```

---

## Quick Start & Setup Guide

### Step 1: Clone & Navigate to Project Directory
```bash
cd online-auction-system
```

### Step 2: Start Infrastructure Services via Docker Compose
```bash
docker-compose up -d
```
*Verify containers are running:*
```bash
docker ps
```
Should display `auction_postgres` (5432), `auction_mongodb` (27017), and `auction_redis` (6379).

### Step 3: Install & Start Backend Service
```bash
cd backend
npm install
npm run dev
```
The backend server will start on `http://localhost:5000` and automatically seed the initial auction item (*Vintage Rolex Submariner*, starting at ₹500, current highest ₹650).

### Step 4: Install & Start Frontend Application
In a new terminal window:
```bash
cd online-auction-system/frontend
npm install
npm run dev
```
Open `http://localhost:3000` in your web browser.

---

## Executing Automated & Concurrency Tests

To run the full test suite (Auth, Auction Validation, and Concurrency):

```bash
cd backend
npm test
```

### Critical Concurrency Test Highlights (`tests/concurrency.test.js`)
The test script creates two separate users, sets up an active auction with current highest bid = ₹650, and fires simultaneous HTTP POST requests for ₹700 using `Promise.all`:

```javascript
const [responseA, responseB] = await Promise.all([requestA, requestB]);
```

**Verified Test Outputs:**
1. Exactly one response receives HTTP 201 Created.
2. Exactly one response receives HTTP 409 Conflict.
3. Database `highest_bid` equals ₹700.
4. `bids` table contains exactly 1 row inserted for ₹700.

---

## API Summary & Contracts

| Method | Endpoint | Auth | Status Codes | Description |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | Public | `201`, `400`, `409` | Register user & receive JWT token |
| `POST` | `/api/auth/login` | Public | `200`, `400`, `401` | Log in user & receive JWT token |
| `GET` | `/api/auctions/:id` | Public | `200`, `404` | Get auction details (Redis cached 5s) |
| `POST` | `/api/bids/:auctionId` | JWT Bearer | `201`, `400`, `401`, `409`, `429` | Place bid in row-locked transaction |

---

## Trade-Offs & Limitations

1. **Database Lock Contention under Extreme Scale:** Using PostgreSQL `SELECT ... FOR UPDATE` ensures 100% data correctness, but can create connection pool queuing if hundreds of thousands of users bid simultaneously on a single item. Redis edge locking helps mitigate this.
2. **Polling vs WebSockets:** Polling every 2 seconds was chosen for simple, stateless REST compliance. WebSockets/SSE can be added for push-based instant UI updates.

---

## Future Improvements

- **WebSockets / Server-Sent Events (SSE):** Push bid updates instantly to connected clients.
- **Auto-Extension (Sniper Protection):** Automatically extend auction `end_time` by 2 minutes if a bid is placed in the final 30 seconds.
- **PostgreSQL Read Replicas:** Route non-locking `GET` read queries to read replicas while keeping transactional write queries on Primary DB.
