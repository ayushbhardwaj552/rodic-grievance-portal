# Rodic Infrastructure — Contractor Grievance Redressal Portal (Assignment 2)

A full-stack Contractor Grievance Redressal System with IST working-day SLA tracking, pause/resume support, database-persisted test clock, exactly-once multi-level auto-escalation across multiple server replicas, strict contractor/internal-note isolation, and config-driven Variant A–D policies.

> **Domain Continuity:** Built on patterns proven in the candidate's prior **E-Governance Platform** (citizen complaints across 12+ role-based modules), hardened here with PostgreSQL transactional row-locking, append-only hash-chained audit logs, and deterministic IST calendar math.

---

## 1. One-Command Startup

```bash
docker compose up --build
```

Once healthy, open **http://localhost:3000** in your browser.
- Runs **PostgreSQL 16** (`db`), **two load-balanced API replicas** (`app-1`, `app-2`), and **Nginx** (`web`).
- Migrations (`001_initial.sql`) and seed data run automatically under a PostgreSQL advisory lock on boot.

### Seeded Accounts (Password for all: `Password@123`)
| Role | Email | Notes |
| --- | --- | --- |
| Contractor (Apex Infra) | `contractor1@apexinfra.com` | Packages `PKG-01`, `PKG-02` |
| Contractor (Vanguard Civil) | `contractor2@vanguard.com` | Packages `PKG-02`, `PKG-03` |
| Level 1 Officer (Pkg 1 & 2) | `l1.pkg1@rodic.in` | Package Engineer |
| Level 1 Officer (Pkg 3) | `l1.pkg3@rodic.in` | Package Engineer |
| Level 2 Officer | `l2.director@rodic.in` | Project Director |
| Level 2 Alternate (Leave) | `l2.alt@rodic.in` | Alternate Officer for Variant D |
| Level 3 Officer | `l3.chief@rodic.in` | Chief Engineer, Head Office |
| Admin | `admin@rodic.in` | Routing, Holidays, Leave, Test Clock, Variants |

---

## 2. Stack Choice & Why

- **Backend: Node.js + Express + JavaScript (ESM) + Zod:** Fast, transparent, zero-magic middleware pipeline; Zod provides strict runtime input validation at every boundary.
- **Database: PostgreSQL 16 + Drizzle ORM + Versioned SQL Migrations:**
  - **Why PostgreSQL instead of MongoDB:** The hardest requirements are **exactly-once escalation across concurrent server replicas**, **transactional SLA pause/resume**, **`pg_trgm` fuzzy duplicate detection**, and **tamper-evident append-only audit logs**. PostgreSQL gives `SELECT ... FOR UPDATE SKIP LOCKED`, `UNIQUE` constraints (`ON CONFLICT DO NOTHING`), `pg_advisory_lock`, `REVOKE UPDATE/DELETE`, and `BEFORE UPDATE OR DELETE` triggers.
- **Frontend: React (JSX) + Vite + Tailwind CSS + TanStack Query + Recharts:** Clean government-grade UI with predictable server-state caching and responsive charts.
- **Auth & Files:** JWT inside `httpOnly`, `SameSite=Lax` cookies; `bcryptjs` password hashing; local disk uploads served only through access-checked endpoints (never public static).

---

## 3. Architecture Diagram

```mermaid
flowchart LR
  User["Browser (Contractor / Officer / Admin)"] --> Web["Nginx (web:80 -> localhost:3000)"]
  Web -->|"Round-robin /api/*"| App1["Express API Replica 1 (app-1)"]
  Web -->|"Round-robin /api/*"| App2["Express API Replica 2 (app-2)"]
  App1 -->|"FOR UPDATE SKIP LOCKED + Advisory Lock"| DB[("PostgreSQL 16 + pg_trgm")]
  App2 -->|"FOR UPDATE SKIP LOCKED + Advisory Lock"| DB
  App1 --> Uploads[("Shared Volume /app/uploads")]
  App2 --> Uploads
```

Layered backend modules (`backend/src/modules/`):
`auth`, `clock`, `sla`, `routing`, `grievances`, `escalation`, `notes`, `duplicates`, `notifications`, `audit`, `dashboard`, `admin`, `files`, `export`.

---

## 4. Data Model (ERD)

```mermaid
erDiagram
  COMPANIES ||--o{ USERS : employs
  COMPANIES ||--o{ GRIEVANCES : raises
  PACKAGES ||--o{ PACKAGE_CONTRACTORS : links
  COMPANIES ||--o{ PACKAGE_CONTRACTORS : assigned
  CATEGORIES ||--o{ ROUTING_RULES : configures
  PACKAGES ||--o{ ROUTING_RULES : configures
  USERS ||--o{ ROUTING_RULES : assigned_to
  GRIEVANCES ||--o{ GRIEVANCE_EVENTS : logs
  GRIEVANCES ||--o{ REPLIES : has
  GRIEVANCES ||--o{ ATTACHMENTS : has
  GRIEVANCES ||--o{ INTERNAL_NOTES : isolates
  INTERNAL_NOTES ||--o{ INTERNAL_ATTACHMENTS : isolates
  GRIEVANCES ||--o{ ESCALATIONS : "unique(grievance_id, from_level)"
  GRIEVANCES ||--o{ NOTIFICATIONS_OUTBOX : emits
  USERS ||--o{ OFFICER_LEAVES : takes
```

---

## 5. Explicit Assumptions

1. **Timezone:** All calendar & SLA calculations execute in `Asia/Kolkata` (IST, UTC+05:30). DB timestamps are stored as UTC `timestamptz`.
2. **Working Days & Cutoff:** Monday–Saturday excluding **Sundays**, **2nd and 4th Saturdays**, and **DB-stored holidays**. Submissions at/after `18:00:00` IST or on a non-working day start the SLA clock on the next working day (`09:30:00` IST). Working-day deadlines are due at `18:00:00` IST on the target working day.
3. **SLA Targets:** L1 Acknowledge = 2 working days (`ack_due`), L1 Resolve = 7 working days (`deadline_original` / `deadline_current`), L2 = 5 working days, L3 = 5 working days. If `Submitted` passes `ack_due` or active statuses pass `deadline_current`, the grievance auto-escalates.
4. **Clock Pause / Resume:** Moving to `Awaiting contractor` records `paused_at = ClockService.now()`. On contractor reply, `workingDaysBetween(paused_at, now)` working days are added to `deadline_current`; `deadline_original` stays unchanged. Same-day pause/resume adds `0` days; repeated pauses accumulate.
5. **Reopen & Auto-Close Window:** A `Resolved` grievance with no contractor action for **10 working days** auto-closes (`Closed`). Contractors may dispute (`Reopened`) within **10 working days** of resolution.
6. **Duplicate Detection:** Same company + package + category within 30 days using PostgreSQL `pg_trgm` `similarity(subject, query) >= 0.35` (configurable).
7. **Single Time Source:** `ClockService.now()` reads `system_clock` in PostgreSQL (`mode = 'realtime' | 'fixed'`). ESLint (`no-restricted-syntax`) and unit tests forbid `new Date()` / `Date.now()` outside `modules/clock/`.

---

## 6. Exactly-Once Escalation & Security Model

- **Exactly-Once Escalation (`backend/src/modules/escalation/escalation.service.js`):**
  1. Optional `pg_try_advisory_lock` in background pollers so `app-1` and `app-2` do not duplicate sweep work.
  2. Inside a DB transaction: `SELECT ... FOR UPDATE SKIP LOCKED` on due grievances.
  3. `INSERT INTO escalations (...) ON CONFLICT (grievance_id, from_level) DO NOTHING RETURNING id` — only proceeds if `rowCount === 1`.
  4. On boot, `startEscalationWorker()` immediately executes a catch-up sweep so missed deadlines during downtime escalate right away.
- **Privacy & Contractor Isolation:**
  - Contractor queries filter `WHERE company_id = $user.companyId` and return `404` for foreign records.
  - `internal_notes` and `internal_attachments` live in separate tables; contractor endpoints and `register.xlsx` export use explicit whitelisted serializers and `/api/grievances/:id/internal-notes` rejects contractors with `403` at middleware level.
- **Append-Only Audit Log:** `audit_log` is protected by both `REVOKE UPDATE, DELETE ON audit_log FROM rodic_app` and a PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`prevent_audit_log_mutation()`), plus SHA-256 `prev_hash` chaining.

---

## 7. How to Switch Variants (A–D) and What Changes

Set `VARIANT=NONE|A|B|C|D` in environment variables or toggle live in the UI at **Admin → Variants A–D** (`PUT /api/admin/variant`):

| Variant | Pluggable Hook | Behavior Change |
| --- | --- | --- |
| **A** | `startLevelPolicy()` (`routing.service.js`) | Claim amount `> ₹25,00,000` skips L1, starts at L2, records `l1_skipped` event. |
| **B** | `SlaEngine` (`slaEngine.js`, `hoursCalendar.js`) | Counts SLA in **working hours** (`09:30–18:00` IST) instead of working days (`2d=17h`, `7d=59.5h`, `5d=42.5h`). |
| **C** | `reopenPolicy()` (`grievance.service.js`) | 1st dispute reopens normally; 2nd dispute routes straight to **L3 with 3-working-day deadline**; 3rd dispute rejected. |
| **D** | `resolveAssigneeWithLeave()` (`routing.service.js`) | Checks `officer_leaves` at creation and escalation; routes to alternate officer and logs both names. |

---

## 8. Running Tests

```bash
cd backend
npm run lint
npx vitest run src/tests/unit          # Pure unit tests (no DB required)
npm test                               # Full suite (unit + integration + panel E2E; requires Postgres running)
```

---

## 9. Known Limitations
- Notifications are persisted in `notifications_outbox` (`in_app` and `email` channels) without external SMTP dispatch, per assignment scope.
- Attachments are stored on a shared Docker volume (`/app/uploads`); for multi-host scaling in production, swap `files.service.js` to S3/MinIO object storage.
