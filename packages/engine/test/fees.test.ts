import { describe, expect, it } from 'vitest';
import { computeFee, DEFAULT_FEE_SCHEDULE, findFeeRule, validateFeeSchedule, type FeeRule } from '../src/fees';
import { naira } from '../src/money';

const paystack = DEFAULT_FEE_SCHEDULE.rules[0]!;

describe('Paystack-style local schedule (1.5% + NGN 100, waived < NGN 2,500, cap NGN 2,000)', () => {
  it.each([
    [naira(1000), naira(15)], // flat waived
    [naira(2499.99), 3750], // 1.5% of 2,499.99 = 37.49985 -> 37.50, flat still waived
    [naira(2500), naira(137.5)], // threshold: flat applies at exactly NGN 2,500
    [naira(10000), naira(250)],
    [naira(50000), naira(850)],
    [naira(100000), naira(1600)],
    [naira(126666), 199999], // just under the cap
    [naira(126667), naira(2000)], // reaches the cap
    [naira(5_000_000), naira(2000)],
  ])('amount %d kobo -> fee %d kobo', (amount, fee) => expect(computeFee(paystack, amount)).toBe(fee));

  it('charges nothing on zero or negative amounts', () => {
    expect(computeFee(paystack, 0)).toBe(0);
    expect(computeFee(paystack, -100)).toBe(0);
  });
});

describe('rule selection', () => {
  const schedule = validateFeeSchedule({
    name: 't',
    tolerance: 0,
    rules: [
      { id: 'any', provider: 'flutterwave', channels: ['*'], scope: '*', percentBps: 200, flat: 0, flatWaivedBelow: null, cap: null, source: 'test' },
      { id: 'ussd', provider: 'flutterwave', channels: ['ussd'], scope: '*', percentBps: 100, flat: 0, flatWaivedBelow: null, cap: naira(500), source: 'test' },
      { id: 'intl', provider: 'flutterwave', channels: ['*'], scope: 'international', percentBps: 380, flat: 0, flatWaivedBelow: null, cap: null, source: 'test' },
    ] satisfies FeeRule[] as unknown,
  });
  it('prefers an explicit channel over a wildcard', () => {
    expect(findFeeRule(schedule, { provider: 'flutterwave', channel: 'USSD', scope: 'local' })?.id).toBe('ussd');
  });
  it('prefers an explicit scope over a wildcard', () => {
    expect(findFeeRule(schedule, { provider: 'flutterwave', channel: 'card', scope: 'international' })?.id).toBe('intl');
    expect(findFeeRule(schedule, { provider: 'flutterwave', channel: 'card', scope: 'local' })?.id).toBe('any');
  });
  it('returns null when nothing applies', () => {
    expect(findFeeRule(schedule, { provider: 'monnify', channel: 'card', scope: 'local' })).toBeNull();
    expect(findFeeRule(DEFAULT_FEE_SCHEDULE, { provider: 'paystack', channel: 'card', scope: 'international' })).toBeNull();
  });
});

describe('validateFeeSchedule', () => {
  const base = { id: 'x', provider: 'paystack', channels: ['*'], scope: '*', percentBps: 150, flat: 0, flatWaivedBelow: null, cap: null, source: 's' };
  it('accepts a valid schedule and defaults tolerance', () => {
    expect(validateFeeSchedule({ rules: [base] }).tolerance).toBe(0);
  });
  it('rejects fractional basis points, float kobo and missing sources', () => {
    expect(() => validateFeeSchedule({ rules: [{ ...base, percentBps: 1.5 }] })).toThrow(/percentBps/);
    expect(() => validateFeeSchedule({ rules: [{ ...base, flat: 100.5 }] })).toThrow();
    expect(() => validateFeeSchedule({ rules: [{ ...base, source: '' }] })).toThrow(/source/);
    expect(() => validateFeeSchedule({})).toThrow(/rules/);
  });
});
