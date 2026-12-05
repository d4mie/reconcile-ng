import { describe, expect, it } from 'vitest';
import { applyBasisPoints, assertKobo, formatNaira, koboToDecimalString, naira, parseKobo, parseNaira, sumKobo } from '../src/money';

describe('parseNaira', () => {
  it.each([
    ['1234.56', 123456],
    ['₦1,234.56', 123456],
    ['NGN 1,234.5', 123450],
    ['N2,500', 250000],
    ['0.01', 1],
    ['-50', -5000],
    ['(2,000.00)', -200000],
    ['1,000.00 DR', -100000],
    ['1,000.00 CR', 100000],
    ['+75', 7500],
    ['  3 000.10 ', 300010],
    ['999999999.99', 99999999999],
  ])('%s -> %d kobo', (input, kobo) => expect(parseNaira(input)).toBe(kobo));

  it('returns null for blanks', () => {
    for (const v of ['', '  ', '-', '--', null, undefined]) expect(parseNaira(v)).toBeNull();
  });

  it('rejects more than two decimal places instead of rounding', () => {
    expect(() => parseNaira('1.005')).toThrow(/Cannot parse/);
  });

  it('rejects garbage', () => {
    expect(() => parseNaira('abc')).toThrow();
    expect(() => parseNaira('1.2.3')).toThrow();
  });

  it('never goes through floating point', () => {
    // 0.1 + 0.2 style errors would show up here.
    expect(parseNaira('0.10')! + parseNaira('0.20')!).toBe(30);
    expect(parseNaira('1.15')).toBe(115);
    expect(parseNaira('4.35')).toBe(435);
  });
});

describe('parseKobo', () => {
  it('parses integers only', () => {
    expect(parseKobo('150000')).toBe(150000);
    expect(parseKobo('1,500')).toBe(1500);
    expect(parseKobo('')).toBeNull();
    expect(() => parseKobo('15.5')).toThrow();
  });
});

describe('formatting', () => {
  it('formats with grouping and two decimals', () => {
    expect(formatNaira(0)).toBe('₦0.00');
    expect(formatNaira(5)).toBe('₦0.05');
    expect(formatNaira(123456789)).toBe('₦1,234,567.89');
    expect(formatNaira(-250000)).toBe('-₦2,500.00');
    expect(formatNaira(100, { symbol: false })).toBe('1.00');
  });
  it('decimal strings round-trip', () => {
    for (const k of [0, 1, 99, 100, 123456, -7, -100001]) expect(parseNaira(koboToDecimalString(k))).toBe(k);
  });
  it('naira() helper converts whole naira', () => {
    expect(naira(2500)).toBe(250000);
    expect(naira(0.5)).toBe(50);
  });
});

describe('applyBasisPoints', () => {
  it('computes percentages exactly with half-up rounding', () => {
    expect(applyBasisPoints(1_000_000, 150)).toBe(15_000); // 1.5% of 10,000 NGN
    expect(applyBasisPoints(333, 150)).toBe(5); // 4.995 -> 5
    expect(applyBasisPoints(300, 150)).toBe(5); // 4.5 -> 5
    expect(applyBasisPoints(299, 150)).toBe(4); // 4.485 -> 4
    expect(applyBasisPoints(-333, 150)).toBe(-5);
  });
  it('stays exact for amounts where float maths would drift', () => {
    expect(applyBasisPoints(900_719_925_474_099, 10_000)).toBe(900_719_925_474_099);
  });
  it('rejects fractional basis points', () => {
    expect(() => applyBasisPoints(100, 1.5)).toThrow();
  });
});

describe('guards', () => {
  it('assertKobo rejects floats and unsafe integers', () => {
    expect(() => assertKobo(1.5)).toThrow();
    expect(() => assertKobo(Number.MAX_SAFE_INTEGER + 1)).toThrow();
    expect(assertKobo(10)).toBe(10);
  });
  it('sumKobo adds integers', () => {
    expect(sumKobo([1, 2, 3])).toBe(6);
    expect(() => sumKobo([1, 0.5])).toThrow();
  });
});
