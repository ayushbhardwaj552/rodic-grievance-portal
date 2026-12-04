# Live-Change Cheat Sheet (Interview Panel Rapid Modification Guide)

## 1. Switching Built-In Variants (Zero Code Changes)
- **Via UI:** Login as `admin@rodic.in` → **Admin & Test Clock → Variants A–D** → Click target variant (`NONE | A | B | C | D`).
- **Via API:** `PUT /api/admin/variant` with `{ "variant": "B" }` (or individual flags `{ "variantA": true, "variantD": true }`).
- **Via Env:** Set `VARIANT=A` (or `B`/`C`/`D`) in `docker-compose.yml` or `.env`.

### Where Each Variant Lives in Code
| Variant | Function / File |
| --- | --- |
| **A (>₹25L skip L1)** | `startLevelPolicy()` & `HIGH_VALUE_THRESHOLD_INR` in `backend/src/modules/routing/routing.service.js` |
| **B (Working hours 09:30–18:00)** | `effectiveHoursStart()`, `addWorkingMinutes()`, `workingMinutesBetween()` in `backend/src/modules/sla/hoursCalendar.js` + `SlaEngine` in `backend/src/modules/sla/slaEngine.js` |
| **C (Reopen limit + L3 3d)** | `reopenPolicy()` in `backend/src/modules/grievances/grievance.service.js` |
| **D (Leave rerouting)** | `resolveAssigneeWithLeave()` in `backend/src/modules/routing/routing.service.js` + `officer_leaves` endpoints in `backend/src/modules/admin/admin.routes.js` |

---

## 2. Likely Live-Change Panel Asks & Exact Edits

### Ask 1: "Change L1 SLA from 7 days to 5 days (or Ack from 2 to 1 day)"
- **File:** `backend/src/modules/sla/slaEngine.js`
- **Edit:** Update `SLA_DAYS_BY_LEVEL`:
  ```js
  export const SLA_DAYS_BY_LEVEL = { ack: 1, 1: 5, 2: 5, 3: 5 };
  ```
- **Verify:** Run `npx vitest run src/tests/unit/slaEngine.test.js` (update expected dates in test).

### Ask 2: "Add a new grievance category (e.g., 'Safety Violation')"
- **Option A (SQL/Migration):** Insert into `categories (slug, name)` + default `routing_rules` for each package (`002_add_category.sql` or `psql`).
- **Option B (Admin API):** Add `POST /api/admin/categories` in `backend/src/modules/admin/admin.routes.js` that inserts the category and seeds default `routing_rules`.

### Ask 3: "Add a new holiday (e.g., Diwali / Regional Holiday)"
- **No code change needed!** Go to **Admin → Holidays & Leave**, enter `YYYY-MM-DD` and name, click **Add** (`POST /api/admin/holidays`). All future SLA & pause calculations read `holidays` live from PostgreSQL.

### Ask 4: "Change duplicate similarity threshold or lookback window (30 -> 60 days)"
- **Threshold (no code change):** `PUT /api/admin/variant` with `{ "duplicateThreshold": 0.5 }`.
- **Window (1 line):** `backend/src/modules/duplicates/duplicates.service.js` line 7 (`30 * 24 * 60 * 60 * 1000` → `60 * ...`).

### Ask 5: "Add a Level 4 Escalation (Board / CMD) before Breached"
1. **Migration:** Alter `routing_rules.level` and `grievances.current_level` `CHECK` constraints to allow `4`; add `l4_officer_id` column on `grievances`.
2. **SLA Engine:** Add `4: 5` to `SLA_DAYS_BY_LEVEL` in `backend/src/modules/sla/slaEngine.js`.
3. **Escalation Worker:** Change `if (fromLevel < 3)` to `if (fromLevel < 4)` in `backend/src/modules/escalation/escalation.service.js` and add `l4_officer_id` lookup.

### Ask 6: "Add a new Dashboard metric (e.g., Total Claim Amount at Risk by Level)"
- **File:** `backend/src/modules/dashboard/dashboard.service.js`
- **Edit:** Add `g.amount` to the `SELECT` list, sum `Number(r.amount || 0)` per `r.current_level` inside the open-grievance loop, return `amountAtRiskByLevel`, and render in `frontend/src/pages/DashboardPage.jsx`.

### Ask 7: "Prove two server copies don't double-escalate"
- **Command:** `docker compose logs app-1 app-2` after jumping the Test Clock, or run `npx vitest run src/tests/integration/phase4_escalation.test.js` which launches 10 concurrent `runEscalationSweep()` calls and asserts `escRows.rowCount === 1` per level.
