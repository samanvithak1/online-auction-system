const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle } = require('docx');

const doc = new Document({
  styles: {
    default: {
      document: {
        run: {
          font: 'Calibri',
          size: 22, // 11pt
          color: '222222',
        },
      },
    },
  },
  sections: [
    {
      properties: {
        page: {
          margin: {
            top: 1440, // 1 inch
            bottom: 1440,
            left: 1440,
            right: 1440,
          },
        },
      },
      children: [
        // Title
        new Paragraph({
          text: "System Design Document: Online Auction Platform",
          heading: HeadingLevel.TITLE,
          spacing: { after: 120 },
        }),
        new Paragraph({
          children: [
            new TextRun({ text: "Author: ", bold: true }),
            new TextRun("Samanvitha K (samanvithak1@gmail.com)\n"),
            new TextRun({ text: "Project: ", bold: true }),
            new TextRun("Single-Item High-Concurrency Online Auction Engine\n"),
            new TextRun({ text: "Date: ", bold: true }),
            new TextRun("August 2026"),
          ],
          spacing: { after: 360 },
        }),

        // Section 1: Problem Overview & Concurrency Scenario
        new Paragraph({
          text: "1. Problem Understanding & Core Concurrency Challenge",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "In an online auction system, the primary engineering challenge is managing high-concurrency race conditions during live bidding. When an active item has a current highest bid of ₹650, and two users (User A and User B) attempt to submit a new bid of ₹700 at the exact same millisecond, a standard un-isolated database query can cause double-winner anomalies or invalid bid states.",
          spacing: { after: 120 },
        }),
        new Paragraph({
          text: "Our core requirement is that exactly ONE bid must succeed with HTTP 201 Created, exactly ONE bid must be rejected with HTTP 409 Conflict, the final database state must be ₹700, and under no circumstances can both users become winners.",
          spacing: { after: 240 },
        }),

        // Section 2: Concurrency Solution
        new Paragraph({
          text: "2. Database Row Locking Solution (SELECT ... FOR UPDATE)",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "To guarantee 100% data correctness, we implement explicit transactional row locking in PostgreSQL. The critical bid submission flow follows this exact sequence:",
          spacing: { after: 120 },
        }),
        new Paragraph({
          children: [
            new TextRun({ text: "BEGIN;\n", bold: true }),
            new TextRun({ text: "SELECT id, highest_bid, end_time, status FROM auctions WHERE id = $1 FOR UPDATE;\n", bold: true }),
            new TextRun("-- Inside the row lock:\n"),
            new TextRun("1. Validate that status === 'ACTIVE'.\n"),
            new TextRun("2. Validate that current timestamp < end_time.\n"),
            new TextRun("3. Validate that new_bid_amount > highest_bid.\n"),
            new TextRun("4. INSERT INTO bids (auction_id, user_id, amount) VALUES ($1, $2, $3);\n"),
            new TextRun("5. UPDATE auctions SET highest_bid = $1, highest_bidder_id = $2 WHERE id = $3;\n"),
            new TextRun({ text: "COMMIT;", bold: true }),
          ],
          spacing: { after: 240 },
        }),
        new Paragraph({
          text: "When User A ($t_0$) and User B ($t_0 + 1ms$) bid simultaneously, User A acquires the row lock first. User B's thread is forced to wait by PostgreSQL. User A reads ₹650, accepts ₹700, updates the database, and commits. When User B unblocks, User B reads the updated row state (₹700). User B's validation check (700 > 700) fails, causing an automatic ROLLBACK and returning an HTTP 409 error.",
          spacing: { after: 240 },
        }),

        // Section 3: PostgreSQL vs Redis
        new Paragraph({
          text: "3. Source of Truth: PostgreSQL vs Redis",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "PostgreSQL is our single, immutable transactional Source of Truth. Redis is used strictly for read caching (5-second TTL on GET /api/auctions/:id), edge distributed locking, and rate limiting (20 bids/min). Redis is NEVER used to validate bid amounts or auction end times, ensuring that cache misses or Redis failures never compromise auction correctness.",
          spacing: { after: 240 },
        }),

        // Section 4: Database Schemas
        new Paragraph({
          text: "4. Database Schemas",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "PostgreSQL Schema (users, auctions, bids):",
          heading: HeadingLevel.HEADING_2,
          spacing: { after: 120 },
        }),
        new Paragraph({
          text: "• users: id UUID (PK), name VARCHAR(100), email VARCHAR(255) UNIQUE, password_hash VARCHAR(255), created_at TIMESTAMPTZ\n• auctions: id UUID (PK), item_name VARCHAR(255), description TEXT, starting_price NUMERIC(12,2), highest_bid NUMERIC(12,2), highest_bidder_id UUID (FK), start_time TIMESTAMPTZ, end_time TIMESTAMPTZ, status VARCHAR(20)\n• bids: id UUID (PK), auction_id UUID (FK), user_id UUID (FK), amount NUMERIC(12,2), created_at TIMESTAMPTZ",
          spacing: { after: 240 },
        }),
        new Paragraph({
          text: "MongoDB Audit Schema (activity_logs):",
          heading: HeadingLevel.HEADING_2,
          spacing: { after: 120 },
        }),
        new Paragraph({
          text: "• activity_logs: userId String, auctionId String, action String (BID_PLACED, BID_REJECTED_OUTBID, BID_REJECTED_EXPIRED, USER_LOGIN), metadata Object, timestamp Date",
          spacing: { after: 240 },
        }),

        // Section 5: Security & API Contracts
        new Paragraph({
          text: "5. Security & API Design",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "• Passwords hashed with bcrypt (10 rounds)\n• Stateless JWT authentication for protected routes\n• Helmet security headers & CORS policy\n• Parameterized SQL queries preventing SQL Injection\n• Express rate limiting (20 requests/minute per IP)",
          spacing: { after: 240 },
        }),

        // Section 6: Trade-offs & Future Work
        new Paragraph({
          text: "6. Trade-offs & Future Improvements",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "Using PostgreSQL row locking prioritizes 100% data consistency over infinite throughput. For ultra-high volume auctions, connection pool queuing can be mitigated using Redis edge locking. In the future, WebSockets / SSE can be added to replace HTTP polling with push-based live bid updates.",
          spacing: { after: 240 },
        }),
      ],
    },
  ],
});

Packer.toBuffer(doc).then((buffer) => {
  const outputPath = path.join(__dirname, '../../DESIGN_DOCUMENT.docx');
  fs.writeFileSync(outputPath, buffer);
  console.log('Generated humanized Word document:', outputPath);
});
