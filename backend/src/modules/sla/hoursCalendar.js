import {
  addCalendarDaysYmd,
  fromYmdIst,
  toIstDateString
} from './ist.js';
import {
  findWorkingDayYmd,
  isWorkingDayYmd,
  normalizeHolidays,
  WORKDAY_END_HOUR,
  WORKDAY_END_MINUTE,
  WORKDAY_START_HOUR,
  WORKDAY_START_MINUTE
} from './calendar.js';

export const WORKING_MINUTES_PER_DAY = 8.5 * 60; // 09:30 to 18:00 IST = 510 minutes

function dayWindow(ymd) {
  const start = fromYmdIst(ymd, WORKDAY_START_HOUR, WORKDAY_START_MINUTE, 0);
  const end = fromYmdIst(ymd, WORKDAY_END_HOUR, WORKDAY_END_MINUTE, 0);
  return { start, end };
}

/**
 * Effective start timestamp inside the 09:30–18:00 IST working window.
 */
export function effectiveHoursStart(date, holidays = new Set()) {
  const holidaySet = normalizeHolidays(holidays);
  const ymd = toIstDateString(date);

  if (isWorkingDayYmd(ymd, holidaySet)) {
    const { start, end } = dayWindow(ymd);
    if (date.getTime() < start.getTime()) return start;
    if (date.getTime() < end.getTime()) return new Date(date.getTime());
  }

  const nextYmd = findWorkingDayYmd(ymd, holidaySet, false);
  return dayWindow(nextYmd).start;
}

/**
 * Adds `minutes` of working time (09:30–18:00 IST on working days only).
 */
export function addWorkingMinutes(startAt, minutes, holidays = new Set()) {
  if (minutes < 0) throw new Error('Working minutes must be non-negative');
  const holidaySet = normalizeHolidays(holidays);
  let cursor = effectiveHoursStart(startAt, holidaySet);
  let remainingMs = Math.round(minutes * 60 * 1000);

  if (remainingMs === 0) return cursor;

  for (let i = 0; i < 3660; i++) {
    const ymd = toIstDateString(cursor);
    if (!isWorkingDayYmd(ymd, holidaySet)) {
      const nextYmd = findWorkingDayYmd(ymd, holidaySet, false);
      cursor = dayWindow(nextYmd).start;
      continue;
    }

    const { end } = dayWindow(ymd);
    const availableMs = Math.max(0, end.getTime() - cursor.getTime());
    if (remainingMs <= availableMs) {
      return new Date(cursor.getTime() + remainingMs);
    }

    remainingMs -= availableMs;
    const nextYmd = findWorkingDayYmd(ymd, holidaySet, false);
    cursor = dayWindow(nextYmd).start;
  }

  throw new Error('Could not compute working-hours deadline within 10 years');
}

export function addWorkingHours(startAt, hours, holidays = new Set()) {
  return addWorkingMinutes(startAt, Math.round(hours * 60), holidays);
}

/**
 * Counts working minutes elapsed between `start` and `end` inside 09:30–18:00 IST on working days.
 */
export function workingMinutesBetween(start, end, holidays = new Set()) {
  if (end.getTime() <= start.getTime()) return 0;
  const holidaySet = normalizeHolidays(holidays);
  const startYmd = toIstDateString(start);
  const endYmd = toIstDateString(end);

  let totalMs = 0;
  let ymd = startYmd;
  while (ymd <= endYmd) {
    if (isWorkingDayYmd(ymd, holidaySet)) {
      const win = dayWindow(ymd);
      const overlapStart = Math.max(win.start.getTime(), start.getTime());
      const overlapEnd = Math.min(win.end.getTime(), end.getTime());
      if (overlapEnd > overlapStart) {
        totalMs += overlapEnd - overlapStart;
      }
    }
    ymd = addCalendarDaysYmd(ymd, 1);
  }

  return Math.round(totalMs / 60000);
}
