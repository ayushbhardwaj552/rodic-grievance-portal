export const IST_OFFSET_MS = 330 * 60 * 1000;

/**
 * Converts a UTC Date into Asia/Kolkata (IST, UTC+05:30) wall-clock parts.
 */
export function toIstParts(date) {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    dayOfWeek: shifted.getUTCDay()
  };
}

/**
 * Builds a UTC Date from Asia/Kolkata (IST) wall-clock parts.
 */
export function fromIstParts(year, month, day, hour = 0, minute = 0, second = 0) {
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, 0) - IST_OFFSET_MS;
  return new Date(utcMs);
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toIstDateString(date) {
  const p = toIstParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function parseYmd(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function fromYmdIst(ymd, hour = 0, minute = 0, second = 0) {
  const { year, month, day } = parseYmd(ymd);
  return fromIstParts(year, month, day, hour, minute, second);
}

export function addCalendarDaysYmd(ymd, deltaDays) {
  const { year, month, day } = parseYmd(ymd);
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function dayOfWeekYmd(ymd) {
  const { year, month, day } = parseYmd(ymd);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}
