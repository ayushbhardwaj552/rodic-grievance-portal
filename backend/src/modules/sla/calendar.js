import {
  addCalendarDaysYmd,
  dayOfWeekYmd,
  fromYmdIst,
  parseYmd,
  toIstDateString,
  toIstParts
} from './ist.js';

export const WORKDAY_START_HOUR = 9;
export const WORKDAY_START_MINUTE = 30;
export const WORKDAY_END_HOUR = 18;
export const WORKDAY_END_MINUTE = 0;

/**
 * Normalizes an array or Set of YYYY-MM-DD strings / Date objects into a Set of YYYY-MM-DD strings.
 */
export function normalizeHolidays(holidays = []) {
  if (holidays instanceof Set) return holidays;
  const set = new Set();
  for (const h of holidays) {
    if (h instanceof Date) {
      set.add(toIstDateString(h));
    } else if (typeof h === 'string') {
      set.add(h.slice(0, 10));
    }
  }
  return set;
}

/**
 * Returns true if the given IST YYYY-MM-DD date is a working day:
 * - Not Sunday (dayOfWeek === 0)
 * - Not 2nd or 4th Saturday of the month
 * - Not in the DB-backed holiday set
 */
export function isWorkingDayYmd(ymd, holidays = new Set()) {
  const holidaySet = normalizeHolidays(holidays);
  if (holidaySet.has(ymd)) return false;

  const dow = dayOfWeekYmd(ymd);
  if (dow === 0) return false; // Sunday

  if (dow === 6) {
    const { day } = parseYmd(ymd);
    const nthSaturday = Math.floor((day - 1) / 7) + 1;
    if (nthSaturday === 2 || nthSaturday === 4) {
      return false;
    }
  }

  return true;
}

export function isWorkingDay(date, holidays = new Set()) {
  return isWorkingDayYmd(toIstDateString(date), holidays);
}

/**
 * Returns the first working day strictly after `ymd` (or on/after if inclusive=true).
 */
export function findWorkingDayYmd(ymd, holidays = new Set(), inclusive = false) {
  const holidaySet = normalizeHolidays(holidays);
  let cursor = inclusive ? ymd : addCalendarDaysYmd(ymd, 1);
  for (let i = 0; i < 3660; i++) {
    if (isWorkingDayYmd(cursor, holidaySet)) {
      return cursor;
    }
    cursor = addCalendarDaysYmd(cursor, 1);
  }
  throw new Error('Could not find working day within 10 years');
}

/**
 * Effective SLA start for working-day mode:
 * - Submitted before 18:00 IST on a working day -> starts that working day (same timestamp).
 * - Submitted at/after 18:00 IST or on a non-working day -> starts next working day at 09:30 IST.
 */
export function effectiveStart(submittedAt, holidays = new Set()) {
  const holidaySet = normalizeHolidays(holidays);
  const parts = toIstParts(submittedAt);
  const ymd = toIstDateString(submittedAt);

  if (isWorkingDayYmd(ymd, holidaySet) && parts.hour < WORKDAY_END_HOUR) {
    return {
      startYmd: ymd,
      startAt: new Date(submittedAt.getTime())
    };
  }

  const nextYmd = findWorkingDayYmd(ymd, holidaySet, false);
  return {
    startYmd: nextYmd,
    startAt: fromYmdIst(nextYmd, WORKDAY_START_HOUR, WORKDAY_START_MINUTE, 0)
  };
}

/**
 * Advances `n` working days from a working-day YMD and returns 18:00 IST on that target working day.
 */
export function addWorkingDaysFromYmd(startYmd, n, holidays = new Set()) {
  if (n < 0) throw new Error('Working days to add must be non-negative');
  const holidaySet = normalizeHolidays(holidays);
  let cursor = isWorkingDayYmd(startYmd, holidaySet)
    ? startYmd
    : findWorkingDayYmd(startYmd, holidaySet, true);

  let remaining = n;
  while (remaining > 0) {
    cursor = findWorkingDayYmd(cursor, holidaySet, false);
    remaining -= 1;
  }

  return fromYmdIst(cursor, WORKDAY_END_HOUR, WORKDAY_END_MINUTE, 0);
}

/**
 * Computes deadline = effectiveStart(submittedAt) + n working days (due at 18:00 IST).
 */
export function addWorkingDays(submittedAt, n, holidays = new Set()) {
  const { startYmd } = effectiveStart(submittedAt, holidays);
  return addWorkingDaysFromYmd(startYmd, n, holidays);
}

/**
 * Shifts an existing deadline (already anchored to a working day) forward by `n` working days,
 * preserving 18:00 IST on the resulting working day. Used on pause/resume.
 */
export function shiftDeadlineWorkingDays(currentDeadline, deltaWorkingDays, holidays = new Set()) {
  if (deltaWorkingDays <= 0) {
    return new Date(currentDeadline.getTime());
  }
  const ymd = toIstDateString(currentDeadline);
  return addWorkingDaysFromYmd(ymd, deltaWorkingDays, holidays);
}

/**
 * Counts working days elapsed between `start` and `end` (in IST dates: startYmd < d <= endYmd).
 * Same-day start & end returns 0. Negative/inverted ranges return 0.
 */
export function workingDaysBetween(start, end, holidays = new Set()) {
  if (end.getTime() <= start.getTime()) return 0;
  const holidaySet = normalizeHolidays(holidays);
  const startYmd = toIstDateString(start);
  const endYmd = toIstDateString(end);
  if (endYmd <= startYmd) return 0;

  let count = 0;
  let cursor = addCalendarDaysYmd(startYmd, 1);
  while (cursor <= endYmd) {
    if (isWorkingDayYmd(cursor, holidaySet)) {
      count += 1;
    }
    cursor = addCalendarDaysYmd(cursor, 1);
  }
  return count;
}

/**
 * Counts working days inclusive of startYmd up to endYmd for dashboard ageing buckets.
 */
export function ageingWorkingDays(submittedAt, now, holidays = new Set()) {
  if (now.getTime() <= submittedAt.getTime()) return 0;
  const { startYmd } = effectiveStart(submittedAt, holidays);
  const endYmd = toIstDateString(now);
  if (endYmd <= startYmd) return 0;
  const holidaySet = normalizeHolidays(holidays);

  let count = 0;
  let cursor = addCalendarDaysYmd(startYmd, 1);
  while (cursor <= endYmd) {
    if (isWorkingDayYmd(cursor, holidaySet)) {
      count += 1;
    }
    cursor = addCalendarDaysYmd(cursor, 1);
  }
  return count;
}
