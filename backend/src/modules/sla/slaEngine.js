import {
  addWorkingDays,
  addWorkingDaysFromYmd,
  effectiveStart,
  shiftDeadlineWorkingDays,
  workingDaysBetween
} from './calendar.js';
import {
  addWorkingMinutes,
  effectiveHoursStart,
  WORKING_MINUTES_PER_DAY,
  workingMinutesBetween
} from './hoursCalendar.js';

export const SLA_DAYS_BY_LEVEL = {
  ack: 2,
  1: 7,
  2: 5,
  3: 5
};

export const AUTO_CLOSE_WORKING_DAYS = 10;
export const DISPUTE_WINDOW_WORKING_DAYS = 10;

/**
 * Pluggable SLA Engine supporting both Working-Day (default) and Working-Hour (Variant B) strategies.
 */
export class SlaEngine {
  static computeInitial({ submittedAt, startLevel = 1, holidays = new Set(), mode = 'days' }) {
    const levelDays = SLA_DAYS_BY_LEVEL[startLevel] ?? 7;

    if (mode === 'hours') {
      const slaStartAt = effectiveHoursStart(submittedAt, holidays);
      const ackMinutes = SLA_DAYS_BY_LEVEL.ack * WORKING_MINUTES_PER_DAY;
      const resolveMinutes = levelDays * WORKING_MINUTES_PER_DAY;
      const ackDue = addWorkingMinutes(slaStartAt, ackMinutes, holidays);
      const deadlineOriginal = addWorkingMinutes(slaStartAt, resolveMinutes, holidays);
      return {
        slaMode: 'hours',
        slaStartAt,
        ackDue,
        deadlineOriginal,
        deadlineCurrent: new Date(deadlineOriginal.getTime())
      };
    }

    const { startYmd, startAt } = effectiveStart(submittedAt, holidays);
    const ackDue = addWorkingDaysFromYmd(startYmd, SLA_DAYS_BY_LEVEL.ack, holidays);
    const deadlineOriginal = addWorkingDaysFromYmd(startYmd, levelDays, holidays);
    return {
      slaMode: 'days',
      slaStartAt: startAt,
      ackDue,
      deadlineOriginal,
      deadlineCurrent: new Date(deadlineOriginal.getTime())
    };
  }

  static computeLevelDeadline({ startAt, level, holidays = new Set(), mode = 'days', customDays }) {
    const days = customDays ?? SLA_DAYS_BY_LEVEL[level] ?? 5;
    if (mode === 'hours') {
      const effective = effectiveHoursStart(startAt, holidays);
      return addWorkingMinutes(effective, days * WORKING_MINUTES_PER_DAY, holidays);
    }
    return addWorkingDays(startAt, days, holidays);
  }

  static computePauseResume({
    pausedAt,
    resumedAt,
    deadlineCurrent,
    pausedWorkingDays = 0,
    pausedWorkingMinutes = 0,
    holidays = new Set(),
    mode = 'days'
  }) {
    if (mode === 'hours') {
      const addedMinutes = workingMinutesBetween(pausedAt, resumedAt, holidays);
      const newDeadlineCurrent = addWorkingMinutes(deadlineCurrent, addedMinutes, holidays);
      return {
        addedDays: Math.floor(addedMinutes / WORKING_MINUTES_PER_DAY),
        addedMinutes,
        newPausedWorkingDays: pausedWorkingDays,
        newPausedWorkingMinutes: pausedWorkingMinutes + addedMinutes,
        newDeadlineCurrent
      };
    }

    const addedDays = workingDaysBetween(pausedAt, resumedAt, holidays);
    const newDeadlineCurrent = shiftDeadlineWorkingDays(deadlineCurrent, addedDays, holidays);
    return {
      addedDays,
      addedMinutes: 0,
      newPausedWorkingDays: pausedWorkingDays + addedDays,
      newPausedWorkingMinutes: pausedWorkingMinutes,
      newDeadlineCurrent
    };
  }

  static computeAutoCloseDue(resolvedAt, holidays = new Set()) {
    return addWorkingDays(resolvedAt, AUTO_CLOSE_WORKING_DAYS, holidays);
  }

  static isWithinDisputeWindow(resolvedAt, now, holidays = new Set()) {
    const disputeDeadline = addWorkingDays(resolvedAt, DISPUTE_WINDOW_WORKING_DAYS, holidays);
    return now.getTime() <= disputeDeadline.getTime();
  }
}
