# System Architecture & Design Document: Single-Item Online Auction System

**Author:** Senior System Architect & Full-Stack Engineer  
**Project:** Concurrency-Safe Online Auction System  
**Status:** DAY 1 — DESIGN SPECIFICATION  
**Date:** August 2026  

---

## 1. Problem Understanding

The goal is to architect and build an **Online Auction System** focusing on a high-concurrency single-item bidding flow. The core challenge lies in preventing race conditions and double-winner scenarios when multiple users submit identical or competing bids at virtually the exact same millisecond.

### Core Concurrency Scenario
Given a current highest bid of **₹650**:
- User A submits a bid of **₹700** at $t_0$.
- User B submits a bid of **₹700** at $t_0 + \epsilon$.
- **Requirement:** Exactly **ONE** bid succeeds (HTTP 201), exactly **ONE** bid is rejected (HTTP 409), the final highest bid is **₹700**, and under no circumstances can both users be declared winners.

---

## 2. Functional Requirements

1. **User Authentication & Authorization:**
   - Account registration with name, email, and hashed password.
   - User login producing a stateless JWT token.
   - Guarded bidding routes requiring valid JWT authorization.
2. **Auction View & State:**
   - Display item details (name, description, starting price, end time, status).
   - Display real-time or near-real-time current highest bid amount and highest bidder name.
   - Visual countdown timer on the frontend for user convenience.
3. **Bidding Engine:**
   - Accept bids with amount strictly greater than current highest bid (`new_bid > current_highest_bid`).
   - Strictly reject any bids submitted at or after `end_time` (`current_timestamp >= end_time`).
   - Persist winning bid state immutably in PostgreSQL.
4. **Audit Logging:**
   - Asynchronously log every critical action (registration, login, bid attempt, outbid rejection, expiry rejection) into MongoDB without blocking transactional bidding paths.

---

## 3. Non-Functional Requirements

1. **Strict Data Consistency:** Zero race conditions or double wins. PostgreSQL row-level locks act as the final, immutable authority.
2. **High Availability & Fault Tolerance:** Secondary component failures (Redis cache or MongoDB logger) must degradation gracefully without sacrificing PostgreSQL data integrity or blocking core bid acceptance.
3. **Low Read Latency:** Read requests (`GET /api/auctions/:id`) served within < 10ms via Redis caching.
4. **Security & Input Sanitization:** Protection against SQL injection (parameterized queries), XSS (sanitization & React escaping), CSRF/CORS restrictions, header hardening (Helmet), password security (bcrypt with 10 salt rounds), and rate limiting (Redis token bucket/sliding window).
5. **Clean API Interface:** Standard HTTP status codes (200, 201, 400, 401, 404, 409, 429, 500) and structured JSON responses with zero stack trace leaks.

---

## 4. Assumptions

1. Single active auction item focus (extensible to multi-item catalog via database schemas).
2. Server clock synchronized via NTP (Crucial for `TIMESTAMPTZ` comparison).
3. Network delays between client and server are arbitrary; server timestamp inside PostgreSQL transaction determines the exact arrival order and expiry validation.
4. Currency represented as fixed-decimal monetary values (`NUMERIC(12, 2)`).

---

## 5. High-Level Architecture

The system follows a multi-tier decoupled architecture:

- **Frontend (Client Layer):** React + Vite SPA. Communicates via REST APIs with automatic 2-second polling for live status update while relying strictly on backend state enforcement.
- **Backend (API Gateway & Logic Layer):** Node.js + Express stateless web servers. Handles auth validation, input sanitization, Redis distributed locks, rate limiting, and database transaction orchestration.
- **Cache & Coordination Layer:** Redis 7. Provides 5–10s read caching for auction details, sliding-window rate limiting, and an edge distributed lock (`SET key token NX PX ttl`).
- **Primary Relational DB (Source of Truth):** PostgreSQL 16. Implements ACID transactions with explicit `SELECT ... FOR UPDATE` row locks.
- **Document DB (Audit Store):** MongoDB 7. Asynchronous logging of user activity and system audit trails.

---

## 6. Architecture Diagram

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

---

## 7. PostgreSQL Schema

```sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE auctions (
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

CREATE TABLE bids (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- Performance Indexes
CREATE INDEX idx_bids_auction_id ON bids(auction_id);
CREATE INDEX idx_bids_user_id ON bids(user_id);
CREATE INDEX idx_auctions_status_end_time ON auctions(status, end_time);
```

---

## 8. MongoDB Schema

**Collection:** `activity_logs`
```json
{
  "userId": "UUID string",
  "auctionId": "UUID string",
  "action": "BID_PLACED | BID_REJECTED_OUTBID | BID_REJECTED_EXPIRED | USER_LOGIN",
  "metadata": {
    "amount": 700.00,
    "currentHighest": 650.00,
    "reason": "Bid accepted successfully",
    "ip": "127.0.0.1"
  },
  "timestamp": "ISODate"
}
```

---

## 9. Redis Strategy

1. **Cache Layer (`auction:{auctionId}:details`):**
   - Stores serialized JSON object containing public auction info.
   - TTL: 5 seconds.
   - Explicit invalidation (`DEL auction:{auctionId}:details`) triggered upon successful PostgreSQL commit.
   - **Constraint:** Cache is NEVER consulted for bid validation logic.
2. **Distributed Lock (`auction:lock:{auctionId}`):**
   - Command: `SET auction:lock:{auctionId} {token} NX PX 3000`
   - Release: Safe Lua script matching token before deletion.
   - Reduces DB lock contention queue at edge server level.
3. **Rate Limiter (`ratelimit:bid:{ip}`):**
   - Token bucket / fixed window tracking per IP address.
   - Enforces limit of 20 bid requests per minute per IP. Returns HTTP 429 when breached.

---

## 10. API Contracts

### Authentication
- `POST /api/auth/register`
  - Body: `{ "name": "Alice", "email": "alice@example.com", "password": "securepassword" }`
  - Response 201: `{ "user": { "id": "uuid", "name": "Alice", "email": "alice@example.com" }, "token": "jwt_string" }`
  - Response 400/409: `{ "error": "Email already registered" }`
- `POST /api/auth/login`
  - Body: `{ "email": "alice@example.com", "password": "securepassword" }`
  - Response 200: `{ "user": { "id": "uuid", "name": "Alice", "email": "alice@example.com" }, "token": "jwt_string" }`
  - Response 401: `{ "error": "Invalid email or password" }`

### Auction & Bidding
- `GET /api/auctions/:id`
  - Headers: `Authorization: Bearer <token>` (Optional/Public)
  - Response 200: `{ "id": "uuid", "item_name": "Vintage Watch", "description": "...", "starting_price": 500, "highest_bid": 650, "highest_bidder_id": "uuid", "highest_bidder_name": "Bob", "start_time": "...", "end_time": "...", "status": "ACTIVE" }`
- `POST /api/bids/:auctionId`
  - Headers: `Authorization: Bearer <token>`
  - Body: `{ "amount": 700 }`
  - Response 201: `{ "message": "Bid placed successfully", "bid": { "id": "uuid", "auction_id": "uuid", "user_id": "uuid", "amount": 700, "created_at": "..." } }`
  - Response 409 (Outbid): `{ "error": "Bid amount must be strictly greater than current highest bid of ₹700" }`
  - Response 409 (Expired): `{ "error": "Auction has ended" }`
  - Response 429: `{ "error": "Too many requests. Rate limit exceeded." }`

---

## 11. Authentication & Security

- **JWT Tokens:** Signed with HMAC-SHA256 using `JWT_SECRET`. Contains payload `{ userId, email }` with 24-hour expiration.
- **Password Protection:** Passwords hashed with `bcrypt` using 10 rounds of salt generation.
- **Headers & CORS:** Express protected by `helmet()` middleware and strict CORS policy allowing client domain.
- **SQL Protection:** All PostgreSQL operations use parameterized SQL queries (`$1`, `$2`) to eliminate SQL Injection risks.
- **Request Validation:** Express input validation ensuring amounts are positive numbers and strings are sanitized.

---

## 12. Error Handling Matrix

| HTTP Code | Scenario | Message Returned |
|---|---|---|
| **400 Bad Request** | Missing fields or malformed payload | `"Invalid input: amount must be a positive number"` |
| **401 Unauthorized** | Missing/invalid JWT token | `"Authentication required"` |
| **404 Not Found** | Non-existent auction ID | `"Auction not found"` |
| **409 Conflict** | Equal/lower bid OR auction expired | `"Bid must be greater than current highest bid of ₹X"` / `"Auction ended"` |
| **429 Too Many Requests** | Exceeded rate limit (20 req/min) | `"Rate limit exceeded. Please wait a minute."` |
| **500 Internal Error** | Unexpected server failure | `"An internal server error occurred"` (no stack trace exposure) |

---

## 13. Concurrency Solution (PostgreSQL `SELECT ... FOR UPDATE`)

To absolute guarantees against race conditions:

```sql
BEGIN;

SELECT id, highest_bid, highest_bidder_id, end_time, status
FROM auctions
WHERE id = $1
FOR UPDATE;

-- Transaction Logic inside Node.js driver:
-- 1. If status != 'ACTIVE' -> ROLLBACK -> 409
-- 2. If NOW() >= end_time -> UPDATE status = 'ENDED' -> COMMIT -> 409
-- 3. If new_amount <= highest_bid -> ROLLBACK -> 409
-- 4. INSERT INTO bids (auction_id, user_id, amount) VALUES ($1, $2, $3);
-- 5. UPDATE auctions SET highest_bid = $3, highest_bidder_id = $2 WHERE id = $1;

COMMIT;
```

### Concurrent Execution Sequence (User A ₹700 vs User B ₹700 at ₹650 starting):
1. User A request starts transaction, issues `SELECT ... FOR UPDATE`, locks auction row in PostgreSQL.
2. User B request arrives 1 millisecond later, issues `SELECT ... FOR UPDATE`, blocks waiting for User A's row lock.
3. User A reads `highest_bid = 650`. Validation `700 > 650` passes.
4. User A inserts bid, updates `highest_bid = 700`, commits transaction. Lock releases.
5. User B unblocks and executes `SELECT ... FOR UPDATE`, receiving updated row with `highest_bid = 700`.
6. User B checks validation: `700 > 700` is **FALSE**.
7. User B's transaction issues `ROLLBACK` and server responds with **HTTP 409 Conflict**.
8. **Final State:** Exactly 1 accepted bid (₹700), highest_bid = 700. Zero race condition anomalies.

---

## 14. Auction Expiry Solution

Expiry is validated **inside the row-locked PostgreSQL transaction**:
- Backend compares server time `NOW()` with `end_time`.
- If `NOW() >= end_time`, status is automatically updated to `'ENDED'`, transaction commits, and API returns 409 Conflict.
- Visual frontend timer is strictly for user experience; backend transaction handles truth.

---

## 15. Caching & Performance Strategy

- Cache hit on `GET /api/auctions/:id` skips PostgreSQL entirely, resolving in < 5ms.
- Any successful write transaction invalidates key `auction:{id}:details`.
- Next read fetches fresh state from PostgreSQL and repopulates Redis with 5s TTL.

---

## 16. Rate Limiting Strategy

- Endpoint: `POST /api/bids/:auctionId`
- Middleware tracks IP using Redis.
- Limit: 20 requests per minute per IP.
- Headers returned: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After`.

---

## 17. Failure Handling Matrix

| Subsystem Failure | Impact | Mitigation Strategy |
|---|---|---|
| **PostgreSQL Down** | Bids fail | HTTP 500 error returned cleanly; no corrupt state created. |
| **Redis Down** | Cache & Lock bypassed | Fallback to PostgreSQL row locking directly; system retains 100% correctness. |
| **MongoDB Down** | Activity logs delayed | Non-blocking `catch` block logs warning to stdout; core bid transaction succeeds cleanly. |
| **Node.js Crash mid-tx** | Connection closed | PostgreSQL automatically issues `ROLLBACK` on dead connection. |

---

## 18. Scalability & Future Improvements

- **Horizontal Scaling:** Multiple stateless Express nodes behind NGINX / Cloud Load Balancer.
- **Read Replicas:** Read-heavy workloads routed to PostgreSQL read replicas while writes direct to Primary.
- **WebSockets / Server-Sent Events:** Replace 2s polling with push-based realtime bid updates.
- **MongoDB Sharding:** Partition activity logs by `userId` or month for audit compliance.

---

## 19. Testing Strategy

1. **Auth Unit Tests:** Valid registration, duplicate email rejection, invalid password rejection.
2. **Auction Integration Tests:** Single bid success, outbid rejection, expired auction rejection.
3. **Concurrency Integration Test (`concurrency.test.js`):**
   - Fire 2 concurrent HTTP POST `/api/bids/:auctionId` requests using `Promise.all` with identical bid amount ₹700 on ₹650 current highest bid.
   - Assert: One response status = 201, one response status = 409.
   - Assert: Database highest_bid = 700.

---

## 20. Day 2 Implementation Plan

1. **Step 1: Container & Database Setup** (`docker-compose.yml`, `schema.sql`)
2. **Step 2: Backend Core** (`db.js`, `mongo.js`, `redis.js`, `server.js`, `app.js`)
3. **Step 3: Business Logic & Controllers** (`auth.routes.js`, `auction.routes.js`, `bid.routes.js`, `redisLock.js`)
4. **Step 4: Automated Test Suite & Concurrency Script** (`auth.test.js`, `auction.test.js`, `concurrency.test.js`)
5. **Step 5: Frontend Interface** (`Login.jsx`, `Register.jsx`, `Auction.jsx`, `BidForm.jsx`, `api.js`)
6. **Step 6: Walkthrough & Deliverables** (`README.md`, `VIDEO_WALKTHROUGH.md`)

---
