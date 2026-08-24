const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell, WidthType, BorderStyle } = require('docx');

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
        // Title Block
        new Paragraph({
          text: "System Design Document: Online Auction Platform",
          heading: HeadingLevel.TITLE,
          alignment: AlignmentType.CENTER,
          spacing: { after: 180 },
        }),
        new Paragraph({
          children: [
            new TextRun({ text: "Project: ", bold: true }),
            new TextRun("Single-Item High-Concurrency Online Auction Engine\n"),
            new TextRun({ text: "Author: ", bold: true }),
            new TextRun("Samanvitha K (samanvithak1@gmail.com)\n"),
            new TextRun({ text: "Status: ", bold: true }),
            new TextRun("Day 1 Design Specification & Architecture\n"),
            new TextRun({ text: "Date: ", bold: true }),
            new TextRun("August 2026"),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { after: 360 },
        }),

        // 1. Problem Understanding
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
          children: [
            new TextRun({ text: "Engineered Outcome Requirement: ", bold: true }),
            new TextRun("Exactly ONE bid must succeed (HTTP 201 Created), exactly ONE bid must fail (HTTP 409 Conflict), the final database state must be ₹700, and under no circumstances can both users become winners."),
          ],
          spacing: { after: 240 },
        }),

        // 2. Concurrency Solution
        new Paragraph({
          text: "2. Database Row Locking Solution (SELECT ... FOR UPDATE)",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "To guarantee 100% data correctness, we implement explicit transactional row locking in PostgreSQL. The critical bid submission flow follows this exact sequence:",
          spacing: { after: 120 },
        }),

        // Transaction Box Table
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({ text: "BEGIN;\n\n", bold: true }),
                        new TextRun({ text: "SELECT id, item_name, highest_bid, highest_bidder_id, end_time, status\nFROM auctions\nWHERE id = $1\nFOR UPDATE;\n\n", bold: true }),
                        new TextRun("-- Transaction Logic (Evaluated strictly inside row lock):\n"),
                        new TextRun("1. Check status === 'ACTIVE' (Rollback if ended/cancelled)\n"),
                        new TextRun("2. Check current_timestamp < end_time (Rollback if expired)\n"),
                        new TextRun("3. Check new_bid_amount > current_highest_bid (Rollback if <=)\n"),
                        new TextRun("4. INSERT INTO bids (auction_id, user_id, amount) VALUES ($1, $2, $3);\n"),
                        new TextRun("5. UPDATE auctions SET highest_bid = $1, highest_bidder_id = $2 WHERE id = $3;\n\n"),
                        new TextRun({ text: "COMMIT;", bold: true }),
                      ],
                    }),
                  ],
                  shading: { fill: "F4F6F9" },
                  borders: {
                    left: { style: BorderStyle.SINGLE, size: 24, color: "2B547E" },
                    top: { style: BorderStyle.NONE },
                    right: { style: BorderStyle.NONE },
                    bottom: { style: BorderStyle.NONE },
                  },
                }),
              ],
            }),
          ],
        }),

        new Paragraph({
          text: "Execution Mechanics: When User A (t0) and User B (t0 + 1ms) bid simultaneously, User A's transaction acquires the row lock first. PostgreSQL forces User B's connection to wait. User A reads ₹650, validates 700 > 650, updates the table, and commits. When User B unblocks, User B reads the updated row state (₹700). User B's validation check (700 > 700) fails, issuing a ROLLBACK and returning HTTP 409 Conflict.",
          spacing: { before: 180, after: 240 },
        }),

        // 3. Source of Truth
        new Paragraph({
          text: "3. Source of Truth: PostgreSQL vs Redis",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "PostgreSQL 16 is our single, immutable transactional Source of Truth. Redis 7 is used strictly for read caching (5-second TTL on GET /api/auctions/:id), edge distributed locking, and rate limiting (20 bids/min per IP). Redis is NEVER used to determine bid validity or auction expiry. If Redis is down or experiences a cache miss, PostgreSQL row locks maintain 100% data correctness.",
          spacing: { after: 240 },
        }),

        // 4. Database Schemas Table
        new Paragraph({
          text: "4. Database Schema Specifications",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "PostgreSQL Tables (users, auctions, bids):",
          heading: HeadingLevel.HEADING_2,
          spacing: { after: 120 },
        }),

        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Table Name", bold: true })] })], shading: { fill: "EFEFEF" } }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Key Columns & Constraints", bold: true })] })], shading: { fill: "EFEFEF" } }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Purpose", bold: true })] })], shading: { fill: "EFEFEF" } }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "users" })] }),
                new TableCell({ children: [new Paragraph({ text: "id UUID (PK), name VARCHAR(100), email VARCHAR(255) UNIQUE, password_hash VARCHAR(255)" })] }),
                new TableCell({ children: [new Paragraph({ text: "User account authentication & credentials" })] }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "auctions" })] }),
                new TableCell({ children: [new Paragraph({ text: "id UUID (PK), item_name, starting_price NUMERIC(12,2), highest_bid NUMERIC(12,2), highest_bidder_id UUID (FK), end_time TIMESTAMPTZ, status VARCHAR(20)" })] }),
                new TableCell({ children: [new Paragraph({ text: "Single-item auction state & winning bid" })] }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "bids" })] }),
                new TableCell({ children: [new Paragraph({ text: "id UUID (PK), auction_id UUID (FK), user_id UUID (FK), amount NUMERIC(12,2), created_at TIMESTAMPTZ" })] }),
                new TableCell({ children: [new Paragraph({ text: "Immutable log of all accepted bids" })] }),
              ],
            }),
          ],
        }),

        // 5. API Endpoints Table
        new Paragraph({
          text: "5. REST API Endpoints",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),

        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Method", bold: true })] })], shading: { fill: "EFEFEF" } }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Endpoint", bold: true })] })], shading: { fill: "EFEFEF" } }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Status Codes", bold: true })] })], shading: { fill: "EFEFEF" } }),
                new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: "Description", bold: true })] })], shading: { fill: "EFEFEF" } }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "POST" })] }),
                new TableCell({ children: [new Paragraph({ text: "/api/auth/register" })] }),
                new TableCell({ children: [new Paragraph({ text: "201, 400, 409" })] }),
                new TableCell({ children: [new Paragraph({ text: "User registration & JWT issuance" })] }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "POST" })] }),
                new TableCell({ children: [new Paragraph({ text: "/api/auth/login" })] }),
                new TableCell({ children: [new Paragraph({ text: "200, 400, 401" })] }),
                new TableCell({ children: [new Paragraph({ text: "User login & JWT issuance" })] }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "GET" })] }),
                new TableCell({ children: [new Paragraph({ text: "/api/auctions/:id" })] }),
                new TableCell({ children: [new Paragraph({ text: "200, 404" })] }),
                new TableCell({ children: [new Paragraph({ text: "Get auction details (Redis cached 5s)" })] }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph({ text: "POST" })] }),
                new TableCell({ children: [new Paragraph({ text: "/api/bids/:auctionId" })] }),
                new TableCell({ children: [new Paragraph({ text: "201, 400, 401, 409, 429" })] }),
                new TableCell({ children: [new Paragraph({ text: "Transactional bid (SELECT FOR UPDATE)" })] }),
              ],
            }),
          ],
        }),

        // 6. Security & Future Improvements
        new Paragraph({
          text: "6. Security Implementation & Future Scaling",
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
        new Paragraph({
          text: "• Security: Passwords hashed using bcrypt (10 rounds). Protected API endpoints require valid JWT Bearer header. Express app guarded with Helmet security headers, CORS settings, and parameterized SQL queries.\n• Scaling & Improvements: WebSockets or Server-Sent Events (SSE) can be introduced for push-based real-time UI updates, and sniper protection auto-extension can be added for bids placed in the last 30 seconds.",
          spacing: { after: 240 },
        }),
      ],
    },
  ],
});

Packer.toBuffer(doc).then((buffer) => {
  const outputPath = path.join(__dirname, '../../DESIGN_DOCUMENT.docx');
  fs.writeFileSync(outputPath, buffer);
  const rootPath = path.join(__dirname, '../../../DESIGN_DOCUMENT.docx');
  fs.writeFileSync(rootPath, buffer);
  console.log('Successfully generated Word .docx documents!');
});
