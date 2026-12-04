# Rodic Case Study (Assignment 2) — 12-Slide Presentation Outline

### Slide 1: Title & Candidate Context
- **Title:** Contractor Grievance Redressal Portal with Working-Day SLA & Auto-Escalation
- **Subtitle:** Rodic Infrastructure Case Study — Assignment 2
- **Presenter:** Ayush Bhardwaj | B.Tech CSE, IIIT Kota (2027) | CGPA 8.97 | 1100+ DSA Problems
- **Speaker Notes:** Introduce the problem and connect directly to prior experience building an **E-Governance Citizen Complaint Platform** (12+ role-based modules, RBAC, real-time status tracking).

### Slide 2: Problem Statement & User Personas
- **Content:**
  - Contractors need transparent, time-bound redressal across project packages.
  - **4 Roles:** Contractor (company-scoped), L1 Package Engineer (2d ack / 7d resolve), L2 Project Director (5d), L3 Chief Engineer (5d), Admin (routing, holidays, test clock).
  - **8-State Lifecycle:** `Submitted → Acknowledged → Under review ⇄ Awaiting contractor → Resolved → Closed / Reopened → Breached`.
- **Speaker Notes:** Explain why contractors must only see their own company's records and why SLA deadlines require strict IST calendar rules.

### Slide 3: System Architecture & Why PostgreSQL
- **Content:**
  - Diagram: `Browser → Nginx → [app-1, app-2] → PostgreSQL 16 + Shared Uploads`.
  - **Why Node.js + Express + PostgreSQL (not MongoDB):** Transactional pause/resume, `SELECT ... FOR UPDATE SKIP LOCKED`, `UNIQUE(grievance_id, from_level)`, `pg_trgm` fuzzy duplicate detection, and DB-enforced append-only `audit_log`.
- **Speaker Notes:** Emphasize that running 2 API replicas behind Nginx proves statelessness and concurrency safety.

### Slide 4: Normalized Data Model (ERD)
- **Content:**
  - Core tables: `companies`, `users`, `packages`, `categories`, `routing_rules`, `grievances` (with snapshotted `l1/l2/l3_officer_id`), `escalations`, `internal_notes` (isolated), `notifications_outbox`, `audit_log`, `system_clock`, `officer_leaves`.
  - **Key Invariant:** Routing changes affect only *new* grievances via creation-time officer snapshots.
- **Speaker Notes:** Point out separation of `internal_notes` and `internal_attachments` into dedicated tables.

### Slide 5: Working-Day SLA Calendar (IST) & Friday-17:00 Proof
- **Content:**
  - Pure calendar math in `Asia/Kolkata`: skips Sundays, **2nd & 4th Saturdays**, and DB holidays; `>= 18:00` starts next working day.
  - **Visual Trace (Panel Example):** Submitted **Fri Dec 11, 17:00 IST** (Mon Dec 14 = Holiday):
    - Sat Dec 12 = 2nd Saturday (Skip), Sun Dec 13 = Sunday (Skip), Mon Dec 14 = Holiday (Skip).
    - **Tue Dec 15 = Working Day 1**, **Wed Dec 16 = Working Day 2 (`ack_due`)**.
- **Speaker Notes:** Walk through the exact 1st/3rd vs 2nd/4th Saturday math (`Math.floor((day - 1) / 7) + 1`).

### Slide 6: Clock Pause / Resume & Single Time Source
- **Content:**
  - Single time source: `ClockService.now()` backed by `system_clock` in PostgreSQL. ESLint + automated test ban `new Date()` / `Date.now()` elsewhere.
  - Entering `Awaiting contractor` records `paused_at`. Contractor reply computes `workingDaysBetween(paused_at, now)` and shifts `deadline_current` while preserving `deadline_original`.
- **Speaker Notes:** Explain why persisting `system_clock` in DB ensures all replicas and restarts share the simulated time.

### Slide 7: Exactly-Once Escalation Proof (Survives Restarts & Replicas)
- **Content:**
  - **3-Layer Defense:**
    1. Background `pg_try_advisory_lock` prevents duplicate sweeps across `app-1` & `app-2`.
    2. `SELECT ... FOR UPDATE SKIP LOCKED` claims rows inside a transaction.
    3. `INSERT INTO escalations ... ON CONFLICT (grievance_id, from_level) DO NOTHING` guarantees at-most-once transition even if two workers collide.
  - Boot catch-up sweep handles downtime; `Resolved`/`Closed`/`Awaiting contractor` never escalate.
- **Speaker Notes:** Highlight the concurrency unit/integration test firing 10 simultaneous sweeps and getting 1 escalation row.

### Slide 8: Privacy, RBAC & Append-Only Audit Trail
- **Content:**
  - Contractor queries scoped by `WHERE company_id = $user.companyId` → `404` on foreign records.
  - Internal notes & attachments blocked at middleware (`403`) and omitted from serializers, notifications, PDF, and Excel export.
  - `audit_log`: `REVOKE UPDATE, DELETE` + PostgreSQL trigger + SHA-256 `prev_hash` chain.
- **Speaker Notes:** Contrast IDOR protection (`404` vs `403` to avoid existence leaks).

### Slide 9: Config-Driven Variant Architecture (A–D)
- **Content:**
  - `VARIANT=A`: `startLevelPolicy()` skips L1 when amount > ₹25L.
  - `VARIANT=B`: `SlaEngine` switches to `hoursCalendar.js` (09:30–18:00 IST working hours).
  - `VARIANT=C`: `reopenPolicy()` allows 1 normal reopen, routes 2nd dispute straight to L3 (3d), blocks 3rd.
  - `VARIANT=D`: `resolveAssigneeWithLeave()` routes to alternate officer during leave, recording both names.
- **Speaker Notes:** Explain how making each policy a pluggable function enables live changes in under 2 minutes.

### Slide 10: UX & Analytics Dashboard Highlights
- **Content:**
  - Screenshots / key views: Contractor Raise Form (with live `pg_trgm` duplicate warning), Detail View (dual deadlines + locked red Internal Notes panel), Admin Test Clock banner, Dashboard charts (Open by Level × Category, Working-day Ageing Buckets, Officer Breach Rate).
- **Speaker Notes:** Emphasize status chips using icon + color + text for accessibility.

### Slide 11: Automated Test Coverage & Verification Results
- **Content:**
  - **Unit Tests:** Calendar (2nd/4th Sat, holidays, 18:00 cutoff, Friday-17:00), Working-Hours (Variant B), Pause/Resume accumulation, Variants A & C, Clock-discipline grep check.
  - **Integration & E2E Tests:** State machine matrix, Routing snapshot, 10-way concurrent escalation, Audit immutability, Privacy/IDOR matrix, Full 4-step Panel Scenario E2E.
- **Speaker Notes:** Note that tests run against real PostgreSQL and real HTTP routes via Supertest.

### Slide 12: Trade-offs, Next Steps & Summary
- **Content:**
  - **Trade-offs:** Polling worker (`15s` + boot catch-up) vs external Redis/BullMQ keeps infra minimal and DB-consistent; local volume uploads vs S3.
  - **Next Steps:** SMTP adapter for `notifications_outbox`, Socket.IO live inbox refresh, S3 attachment storage.
  - **Summary:** Deterministic IST SLA math, provable exactly-once escalation, zero-leak privacy, live-change ready.
- **Speaker Notes:** Close with confidence and invite live-change questions.
