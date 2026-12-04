# 3–5 Minute Screen Recording Demo Script

**Total Target Runtime:** ~4 minutes 15 seconds  
**Setup before recording:** Run `docker compose up --build`, open `http://localhost:3000`, verify clock is reset to realtime.

---

### [0:00 – 0:35] Intro & Architecture Overview
- **Show:** Login screen (`http://localhost:3000`) and quick terminal view of `docker compose ps` (`db`, `app-1`, `app-2`, `web`).
- **Say:** "Hi, I'm Ayush Bhardwaj. Building on my earlier E-Governance citizen complaint system, I built the Rodic Contractor Grievance Redressal Portal using Node.js, Express, PostgreSQL 16, and React. Notice we run **two backend API replicas** (`app-1` and `app-2`) behind Nginx sharing PostgreSQL so we can prove zero double-escalations and a shared test clock."

### [0:35 – 1:15] Step 1 — Test Clock + Friday 17:00 Before Monday Holiday
- **Do:** Log in as `admin@rodic.in` (`Password@123`). Go to **Admin & Test Clock → Holidays & Leave**; point out Monday `2026-12-14` (or add `2026-12-14` if needed). Go to **Test Clock**, set exact time to `2026-12-11T17:00:00+05:30` (Friday 17:00 IST).
- **Do:** Sign out, log in as `contractor1@apexinfra.com`. Go to **Raise Grievance**, select `PKG-01` & `Payment delay`, type a subject (briefly show duplicate warning if matching an earlier bill, or submit fresh), and submit.
- **Show:** On Detail Page, highlight **SLA Start** (`Fri Dec 11 17:00`), **Ack Due (2d)** (`Wed Dec 16 18:00 IST` — skipping 2nd Sat Dec 12, Sun Dec 13, and Mon holiday Dec 14), and **Original Deadline (7d)** (`Tue Dec 22 18:00 IST`).

### [1:15 – 2:05] Step 2 — Pause & Resume (Awaiting Contractor for 2 Working Days)
- **Do:** Log in as `l1.pkg1@rodic.in`. Open the grievance, click **Acknowledge**, then click **Request Info (Pause Clock)** with message `"Please attach certified measurement sheet"`. Also add an **Internal Note** (`"Internal check: hold pending finance verification"`) in the red locked panel.
- **Do:** Log in as `admin@rodic.in`, set clock forward **2 working days** (`2026-12-17T11:00:00+05:30` or click `+1 Day` twice on working days).
- **Do:** Log back in as `contractor1@apexinfra.com`, reply with `"Measurement sheet attached"`, click **Submit Reply & Resume Clock**.
- **Show:** **Original Deadline** stays `Dec 22`, while **Current Deadline** moved forward by **exactly 2 working days** to `Dec 24` (`Includes +2 paused working day(s)`).

### [2:05 – 2:55] Step 3 — Auto-Escalation, Server Restart & Exactly-Once Guarantee
- **Do:** As `admin@rodic.in`, jump clock past Dec 24 (`+1 Week`), click **Run Escalation & Auto-Close Sweep Now** (or wait 15s for background worker).
- **Do:** In terminal run `docker compose restart app-1 app-2` to prove restart resilience, then jump clock again past L2 deadline and trigger sweep.
- **Show:** Grievance Timeline & Escalation Records show **exactly one escalation L1 → L2** and **one L2 → L3**, with updated deadlines and notifications in the **Notifications Outbox**.

### [2:55 – 3:35] Step 4 — Contractor Privacy & API Isolation
- **Do:** While logged in as `contractor1@apexinfra.com`, show that the **Internal Officer Notes** panel is completely absent from the UI, and open browser DevTools / curl to show:
  - Requesting Vanguard's grievance (`/api/grievances/3`) returns `404 Not Found`.
  - Requesting `/api/grievances/<id>/internal-notes` returns `403 Forbidden`.
  - Downloading **Ack PDF** and **Excel Register** excludes all internal notes.

### [3:35 – 4:15] Variants A–D, Analytics Dashboard & Wrap-Up
- **Do:** Briefly show **Analytics** page (Open by Level × Category chart, Working-day Ageing buckets, Officer Breach Rates, Avg Resolution Working Days) and **Admin → Variants A–D** live switcher (`A`, `B`, `C`, `D`).
- **Say:** "All 4 variants are already wired behind config flags with automated tests. Thank you!"
