/**
 * Dates become epoch milliseconds. Exports from Nigerian banks and
 * processors rarely carry an offset, so naive timestamps are read as
 * West Africa Time (UTC+01:00, no daylight saving).
 */
export type EpochMs = number;

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const WAT_OFFSET_MINUTES = 60;

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function monthNumber(name: string): number | undefined {
  return MONTHS[name.toLowerCase().slice(0, 3)];
}

export class DateParseError extends Error {
  override name = 'DateParseError';
}

function build(y: number, mo: number, d: number, h: number, mi: number, s: number, offsetMinutes: number): EpochMs {
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) {
    throw new DateParseError(`Out of range date ${y}-${mo}-${d} ${h}:${mi}:${s}`);
  }
  const utc = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(utc);
  if (check.getUTCDate() !== d) throw new DateParseError(`Invalid calendar date ${y}-${mo}-${d}`);
  return utc - offsetMinutes * 60_000;
}

function parseOffset(tz: string | undefined): number | null {
  if (!tz) return null;
  if (tz === 'Z' || tz === 'z') return 0;
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(tz);
  if (!m) return null;
  const mins = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -mins : mins;
}

const TIME = String.raw`(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM|am|pm)?)?\s*(Z|[+-]\d{2}:?\d{2})?`;
const ISO = new RegExp(String.raw`^(\d{4})-(\d{1,2})-(\d{1,2})` + TIME + '$');
const DMY = new RegExp(String.raw`^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})` + TIME + '$');
const DMONY = new RegExp(String.raw`^(\d{1,2})[\s/-]([A-Za-z]{3,9})[\s/-],?\s*(\d{2,4})` + TIME + '$');
const MONDY = new RegExp(String.raw`^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})` + TIME + '$');

function hour24(h: string | undefined, ampm: string | undefined): number {
  let hour = Number(h ?? 0);
  if (ampm) {
    const pm = ampm.toLowerCase() === 'pm';
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
  }
  return hour;
}

/**
 * Accepts ISO 8601, dd/mm/yyyy (Nigerian day-first default), dd-MMM-yyyy,
 * "MMM d, yyyy", each with an optional time and offset.
 */
export function parseDate(input: string, opts: { dayFirst?: boolean } = {}): EpochMs {
  // "Feb 1st, 2026" shows up in Paystack dashboard exports. The support article
  // names "Paid at" but does not publish the strftime, so the ordinal is accepted
  // without treating that shape as an official format.
  const s = input.trim().replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
  const dayFirst = opts.dayFirst ?? true;
  let m: RegExpExecArray | null;

  if ((m = ISO.exec(s))) {
    const off = parseOffset(m[8]) ?? WAT_OFFSET_MINUTES;
    return build(+m[1]!, +m[2]!, +m[3]!, hour24(m[4], m[7]), +(m[5] ?? 0), +(m[6] ?? 0), off);
  }
  if ((m = DMY.exec(s))) {
    const a = +m[1]!;
    const b = +m[2]!;
    const [d, mo] = dayFirst ? [a, b] : [b, a];
    const off = parseOffset(m[8]) ?? WAT_OFFSET_MINUTES;
    return build(+m[3]!, mo, d, hour24(m[4], m[7]), +(m[5] ?? 0), +(m[6] ?? 0), off);
  }
  if ((m = DMONY.exec(s))) {
    const mo = monthNumber(m[2]!);
    if (!mo) throw new DateParseError(`Unknown month in "${input}"`);
    const off = parseOffset(m[8]) ?? WAT_OFFSET_MINUTES;
    return build(+m[3]!, mo, +m[1]!, hour24(m[4], m[7]), +(m[5] ?? 0), +(m[6] ?? 0), off);
  }
  if ((m = MONDY.exec(s))) {
    const mo = monthNumber(m[1]!);
    if (!mo) throw new DateParseError(`Unknown month in "${input}"`);
    const off = parseOffset(m[8]) ?? WAT_OFFSET_MINUTES;
    return build(+m[3]!, mo, +m[2]!, hour24(m[4], m[7]), +(m[5] ?? 0), +(m[6] ?? 0), off);
  }
  throw new DateParseError(`Unrecognised date "${input}"`);
}

/** ISO string in West Africa Time, e.g. 2026-11-03T14:05:00+01:00. */
export function formatWat(ms: EpochMs): string {
  const d = new Date(ms + WAT_OFFSET_MINUTES * 60_000);
  const p = (n: number) => n.toString().padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+01:00`;
}

export function formatWatDate(ms: EpochMs): string {
  return formatWat(ms).slice(0, 10);
}

/** Whole calendar days between two instants, in WAT. */
export function calendarDaysBetween(a: EpochMs, b: EpochMs): number {
  const day = (ms: EpochMs) => Math.floor((ms + WAT_OFFSET_MINUTES * 60_000) / DAY_MS);
  return Math.abs(day(a) - day(b));
}
