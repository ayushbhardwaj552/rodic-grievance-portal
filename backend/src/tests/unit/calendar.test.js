import { describe, it, expect } from 'vitest';
import { fromIstParts, toIstDateString } from '../../modules/sla/ist.js';
import {
  isWorkingDayYmd,
  effectiveStart,
  addWorkingDays,
  shiftDeadlineWorkingDays,
  workingDaysBetween
} from '../../modules/sla/calendar.js';
import {
  effectiveHoursStart,
  addWorkingHours,
  workingMinutesBetween
} from '../../modules/sla/hoursCalendar.js';

describe('Phase 2: Working-Day Calendar (IST)', () => {
  it('skips Sundays, 2nd & 4th Saturdays, and DB holidays while keeping 1st/3rd/5th Saturdays', () => {
    const holidays = new Set(['2026-12-07', '2026-12-25']);

    // Dec 2026: Dec 5 = 1st Sat, Dec 12 = 2nd Sat, Dec 19 = 3rd Sat, Dec 26 = 4th Sat
    expect(isWorkingDayYmd('2026-12-04', holidays)).toBe(true); // Friday
    expect(isWorkingDayYmd('2026-12-05', holidays)).toBe(true); // 1st Saturday -> working
    expect(isWorkingDayYmd('2026-12-06', holidays)).toBe(false); // Sunday -> off
    expect(isWorkingDayYmd('2026-12-07', holidays)).toBe(false); // Monday holiday -> off
    expect(isWorkingDayYmd('2026-12-12', holidays)).toBe(false); // 2nd Saturday -> off
    expect(isWorkingDayYmd('2026-12-19', holidays)).toBe(true); // 3rd Saturday -> working
    expect(isWorkingDayYmd('2026-12-25', holidays)).toBe(false); // Friday holiday -> off
    expect(isWorkingDayYmd('2026-12-26', holidays)).toBe(false); // 4th Saturday -> off

    // Jan 2026 has 5 Saturdays: Jan 3 (1st), Jan 10 (2nd), Jan 17 (3rd), Jan 24 (4th), Jan 31 (5th)
    expect(isWorkingDayYmd('2026-01-10')).toBe(false);
    expect(isWorkingDayYmd('2026-01-24')).toBe(false);
    expect(isWorkingDayYmd('2026-01-31')).toBe(true); // 5th Saturday -> working
  });

  it('applies the 18:00 IST cutoff and non-working day start rule', () => {
    const holidays = new Set(['2026-12-07']);

    // Before 18:00 on Friday Dec 4 -> starts Friday Dec 4
    const fri1759 = fromIstParts(2026, 12, 4, 17, 59, 59);
    expect(effectiveStart(fri1759, holidays).startYmd).toBe('2026-12-04');

    // At 18:00 on Friday Dec 4 -> starts next working day (1st Sat Dec 5)
    const fri1800 = fromIstParts(2026, 12, 4, 18, 0, 0);
    expect(effectiveStart(fri1800, holidays).startYmd).toBe('2026-12-05');

    // At 18:00 on Friday Dec 11 (before 2nd Sat Dec 12 & Sun Dec 13) -> skips weekend to Mon Dec 14
    const fri2ndSat1800 = fromIstParts(2026, 12, 11, 18, 0, 0);
    expect(effectiveStart(fri2ndSat1800, holidays).startYmd).toBe('2026-12-14');

    // Submitted on Sunday Dec 6 -> skips Monday holiday Dec 7 -> starts Tuesday Dec 8 at 09:30 IST
    const sun = fromIstParts(2026, 12, 6, 11, 0, 0);
    const startSun = effectiveStart(sun, holidays);
    expect(startSun.startYmd).toBe('2026-12-08');
    expect(startSun.startAt.getTime()).toBe(fromIstParts(2026, 12, 8, 9, 30, 0).getTime());
  });

  it('Friday 17:00 before Monday holiday (with 2nd Saturday off) -> 2 working days lands on Wednesday (Tue=1, Wed=2)', () => {
    // Dec 11, 2026 is Friday; Dec 12 is 2nd Saturday (off); Dec 13 is Sunday (off); Dec 14 is Monday holiday (off)
    const holidays = new Set(['2026-12-14']);
    const submitted = fromIstParts(2026, 12, 11, 17, 0, 0);

    const deadline = addWorkingDays(submitted, 2, holidays);
    expect(toIstDateString(deadline)).toBe('2026-12-16'); // Tuesday=1 (Dec 15), Wednesday=2 (Dec 16)
    expect(deadline.getTime()).toBe(fromIstParts(2026, 12, 16, 18, 0, 0).getTime());
  });

  it('Friday 17:00 before Monday holiday on a 1st-Saturday week counts Saturday as day 1 and Tuesday as day 2', () => {
    const holidays = new Set(['2026-12-07']);
    const submitted = fromIstParts(2026, 12, 4, 17, 0, 0);

    const deadline = addWorkingDays(submitted, 2, holidays);
    // Dec 5 (1st Sat) = day 1, Dec 6 (Sun) = skip, Dec 7 (Mon holiday) = skip, Dec 8 (Tue) = day 2
    expect(toIstDateString(deadline)).toBe('2026-12-08');
  });

  it('handles month and year boundaries, 0-day, and large N', () => {
    const holidays = new Set(['2027-01-01']);
    const dec31 = fromIstParts(2026, 12, 31, 14, 0, 0); // Thursday

    expect(toIstDateString(addWorkingDays(dec31, 0, holidays))).toBe('2026-12-31');
    // Jan 1 holiday, Jan 2 (1st Sat of Jan 2027) = day 1
    expect(toIstDateString(addWorkingDays(dec31, 1, holidays))).toBe('2027-01-02');

    // Large N = 30 working days produces deterministic working day > 30 calendar days later
    const large = addWorkingDays(dec31, 30, holidays);
    expect(workingDaysBetween(dec31, large, holidays)).toBe(30);
  });

  it('counts workingDaysBetween accurately for same-day, weekend, and holidays', () => {
    const holidays = new Set(['2026-12-14']);
    const fri = fromIstParts(2026, 12, 11, 11, 0, 0);
    const friSameDay = fromIstParts(2026, 12, 11, 17, 30, 0);
    const wed = fromIstParts(2026, 12, 16, 10, 0, 0);

    expect(workingDaysBetween(fri, friSameDay, holidays)).toBe(0);
    // Dec 12 (2nd Sat off), Dec 13 (Sun off), Dec 14 (holiday off), Dec 15 (Tue=1), Dec 16 (Wed=2)
    expect(workingDaysBetween(fri, wed, holidays)).toBe(2);
  });

  it('shifts existing 18:00 deadline accurately without double-counting 18:00 cutoff', () => {
    const holidays = new Set(['2026-12-14']);
    const initialDeadline = fromIstParts(2026, 12, 11, 18, 0, 0); // Friday 18:00 IST
    // Shift +2 working days across 2nd Sat (12), Sun (13), Mon holiday (14) -> Tue (15)=1, Wed (16)=2
    const shifted = shiftDeadlineWorkingDays(initialDeadline, 2, holidays);
    expect(toIstDateString(shifted)).toBe('2026-12-16');
    expect(shifted.getTime()).toBe(fromIstParts(2026, 12, 16, 18, 0, 0).getTime());
  });
});

describe('Phase 2: Working-Hours Calendar (Variant B, 09:30–18:00 IST)', () => {
  it('snaps outside-hours timestamps to next working window', () => {
    const holidays = new Set(['2026-12-14']);
    const earlyTue = fromIstParts(2026, 12, 15, 8, 15, 0);
    expect(effectiveHoursStart(earlyTue, holidays).getTime()).toBe(
      fromIstParts(2026, 12, 15, 9, 30, 0).getTime()
    );

    const lateFri = fromIstParts(2026, 12, 11, 18, 10, 0);
    expect(effectiveHoursStart(lateFri, holidays).getTime()).toBe(
      fromIstParts(2026, 12, 15, 9, 30, 0).getTime()
    );
  });

  it('adds working hours across evenings, 2nd Saturday, Sunday, and Monday holiday', () => {
    const holidays = new Set(['2026-12-14']);
    const fri1600 = fromIstParts(2026, 12, 11, 16, 0, 0); // 2 hours left on Friday
    // Add 5 working hours -> 2h on Friday + 3h on Tuesday (09:30 -> 12:30)
    const due = addWorkingHours(fri1600, 5, holidays);
    expect(due.getTime()).toBe(fromIstParts(2026, 12, 15, 12, 30, 0).getTime());
    expect(workingMinutesBetween(fri1600, due, holidays)).toBe(300);
  });
});
