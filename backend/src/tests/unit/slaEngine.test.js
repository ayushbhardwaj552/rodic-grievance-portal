import { describe, it, expect } from 'vitest';
import { fromIstParts, toIstDateString } from '../../modules/sla/ist.js';
import { SlaEngine } from '../../modules/sla/slaEngine.js';

describe('Phase 2: SlaEngine (days, hours, pause/resume, auto-close)', () => {
  it('computes initial L1 ack (2d) and resolve (7d) deadlines with holiday & 2nd Saturday', () => {
    const holidays = new Set(['2026-12-14']);
    const submittedAt = fromIstParts(2026, 12, 11, 17, 0, 0); // Friday 17:00

    const sla = SlaEngine.computeInitial({
      submittedAt,
      startLevel: 1,
      holidays,
      mode: 'days'
    });

    expect(toIstDateString(sla.ackDue)).toBe('2026-12-16'); // Tue=1, Wed=2
    // Working days from Dec 11: Dec 15(1), Dec 16(2), Dec 17(3), Dec 18(4), Dec 19 [3rd Sat](5), Dec 21(6), Dec 22(7)
    expect(toIstDateString(sla.deadlineOriginal)).toBe('2026-12-22');
    expect(sla.deadlineCurrent.getTime()).toBe(sla.deadlineOriginal.getTime());
  });

  it('accumulates repeated pauses across weekends/holidays and handles same-day pause', () => {
    const holidays = new Set(['2026-12-14', '2026-12-25']);
    let deadlineCurrent = fromIstParts(2026, 12, 22, 18, 0, 0);
    let pausedWorkingDays = 0;

    // Pause 1: Same day Dec 10 10:00 -> Dec 10 15:00 => 0 days
    const p1 = SlaEngine.computePauseResume({
      pausedAt: fromIstParts(2026, 12, 10, 10, 0, 0),
      resumedAt: fromIstParts(2026, 12, 10, 15, 0, 0),
      deadlineCurrent,
      pausedWorkingDays,
      holidays,
      mode: 'days'
    });
    expect(p1.addedDays).toBe(0);
    expect(toIstDateString(p1.newDeadlineCurrent)).toBe('2026-12-22');

    // Pause 2: Fri Dec 11 11:00 -> Wed Dec 16 11:00 (2nd Sat 12, Sun 13, Mon holiday 14 skipped; Tue 15 + Wed 16 = 2 days)
    const p2 = SlaEngine.computePauseResume({
      pausedAt: fromIstParts(2026, 12, 11, 11, 0, 0),
      resumedAt: fromIstParts(2026, 12, 16, 11, 0, 0),
      deadlineCurrent: p1.newDeadlineCurrent,
      pausedWorkingDays: p1.newPausedWorkingDays,
      holidays,
      mode: 'days'
    });
    expect(p2.addedDays).toBe(2);
    expect(p2.newPausedWorkingDays).toBe(2);
    // Dec 22 + 2 working days: Dec 23(1), Dec 24(2)
    expect(toIstDateString(p2.newDeadlineCurrent)).toBe('2026-12-24');

    // Pause 3: Dec 24 10:00 -> Dec 28 10:00 (Dec 25 holiday, Dec 26 4th Sat, Dec 27 Sun skipped -> Mon Dec 28 = 1 working day)
    const p3 = SlaEngine.computePauseResume({
      pausedAt: fromIstParts(2026, 12, 24, 10, 0, 0),
      resumedAt: fromIstParts(2026, 12, 28, 10, 0, 0),
      deadlineCurrent: p2.newDeadlineCurrent,
      pausedWorkingDays: p2.newPausedWorkingDays,
      holidays,
      mode: 'days'
    });
    expect(p3.addedDays).toBe(1);
    expect(p3.newPausedWorkingDays).toBe(3);
    // Dec 24 + 1 working day (Dec 25 holiday, Dec 26 4th Sat, Dec 27 Sun skipped) -> Mon Dec 28
    expect(toIstDateString(p3.newDeadlineCurrent)).toBe('2026-12-28');
  });

  it('supports Variant B working-hours SLA and pause/resume in minutes', () => {
    const holidays = new Set(['2026-12-14']);
    const submittedAt = fromIstParts(2026, 12, 11, 16, 0, 0);
    const sla = SlaEngine.computeInitial({
      submittedAt,
      startLevel: 1,
      holidays,
      mode: 'hours'
    });

    // Ack = 2 * 8.5h = 17h: Fri 16:00-18:00 (2h) + Tue 09:30-18:00 (8.5h) + Wed 09:30-16:00 (6.5h) = Wed Dec 16 16:00
    expect(sla.ackDue.getTime()).toBe(fromIstParts(2026, 12, 16, 16, 0, 0).getTime());

    // Pause for 2 working hours (Tue 10:00 -> Tue 12:00) pushes deadlineCurrent by 2 hours
    const paused = SlaEngine.computePauseResume({
      pausedAt: fromIstParts(2026, 12, 15, 10, 0, 0),
      resumedAt: fromIstParts(2026, 12, 15, 12, 0, 0),
      deadlineCurrent: sla.deadlineCurrent,
      pausedWorkingMinutes: 0,
      holidays,
      mode: 'hours'
    });
    expect(paused.addedMinutes).toBe(120);
    expect(paused.newPausedWorkingMinutes).toBe(120);
    expect(paused.newDeadlineCurrent.getTime()).toBeGreaterThan(sla.deadlineCurrent.getTime());
  });

  it('computes 10-working-day auto-close and dispute window consistently', () => {
    const holidays = new Set();
    const resolvedAt = fromIstParts(2026, 12, 1, 14, 0, 0);
    const autoCloseDue = SlaEngine.computeAutoCloseDue(resolvedAt, holidays);

    expect(SlaEngine.isWithinDisputeWindow(resolvedAt, autoCloseDue, holidays)).toBe(true);
    const afterWindow = new Date(autoCloseDue.getTime() + 1000);
    expect(SlaEngine.isWithinDisputeWindow(resolvedAt, afterWindow, holidays)).toBe(false);
  });
});
