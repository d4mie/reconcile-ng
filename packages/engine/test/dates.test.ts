import { describe, expect, it } from 'vitest';
import { calendarDaysBetween, formatWat, formatWatDate, parseDate } from '../src/dates';

const utc = (s: string) => Date.parse(s);

describe('parseDate', () => {
  it('treats naive timestamps as West Africa Time (UTC+1)', () => {
    expect(parseDate('2026-11-03 14:00:00')).toBe(utc('2026-11-03T13:00:00Z'));
    expect(parseDate('2026-11-03')).toBe(utc('2026-11-02T23:00:00Z'));
  });
  it('honours explicit offsets', () => {
    expect(parseDate('2026-11-03T14:00:00Z')).toBe(utc('2026-11-03T14:00:00Z'));
    expect(parseDate('2026-11-03T14:00:00.123+0100')).toBe(utc('2026-11-03T13:00:00Z'));
  });
  it('reads Nigerian day-first dates', () => {
    expect(parseDate('03/11/2026')).toBe(parseDate('2026-11-03'));
    expect(parseDate('3-11-26')).toBe(parseDate('2026-11-03'));
    expect(parseDate('03.11.2026 09:15')).toBe(parseDate('2026-11-03 09:15'));
  });
  it('supports month-first when asked', () => {
    expect(parseDate('11/03/2026', { dayFirst: false })).toBe(parseDate('2026-11-03'));
  });
  it('reads month names', () => {
    expect(parseDate('03-Nov-2026')).toBe(parseDate('2026-11-03'));
    expect(parseDate('03 November 2026 2:30 PM')).toBe(parseDate('2026-11-03 14:30'));
    expect(parseDate('Nov 3, 2026')).toBe(parseDate('2026-11-03'));
    expect(parseDate('Feb 1st, 2026 07:25:51 AM')).toBe(parseDate('2026-02-01 07:25:51'));
    expect(parseDate('03-Sept-2026')).toBe(parseDate('2026-09-03'));
  });
  it('handles 12 AM / 12 PM', () => {
    expect(parseDate('2026-11-03 12:00 AM')).toBe(parseDate('2026-11-03 00:00'));
    expect(parseDate('2026-11-03 12:00 PM')).toBe(parseDate('2026-11-03 12:00'));
  });
  it('rejects impossible dates', () => {
    expect(() => parseDate('31/02/2026')).toThrow();
    expect(() => parseDate('2026-13-01')).toThrow();
    expect(() => parseDate('yesterday')).toThrow();
    expect(() => parseDate('03-Foo-2026')).toThrow();
  });
});

describe('formatting and day maths', () => {
  it('formats in WAT', () => {
    expect(formatWat(utc('2026-11-03T23:30:00Z'))).toBe('2026-11-04T00:30:00+01:00');
    expect(formatWatDate(utc('2026-11-03T23:30:00Z'))).toBe('2026-11-04');
  });
  it('counts calendar days in WAT, not UTC', () => {
    // 23:30 and 00:30 WAT on consecutive days are one day apart.
    expect(calendarDaysBetween(parseDate('2026-11-03 23:30'), parseDate('2026-11-04 00:30'))).toBe(1);
    expect(calendarDaysBetween(parseDate('2026-11-03 00:10'), parseDate('2026-11-03 23:50'))).toBe(0);
    expect(calendarDaysBetween(parseDate('2026-11-06'), parseDate('2026-11-03'))).toBe(3);
  });
});
