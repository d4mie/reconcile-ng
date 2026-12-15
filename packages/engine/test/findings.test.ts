import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDate } from '../src/dates';
import { requireFinding, scenarioUrl, SISTER_SCENARIO_IDS } from '../src/findings/map';
import { reconcileFiles } from '../src/files';
import { EXCEPTION_TYPES } from '../src/types';

const SISTER_IDS = [
  'exact-duplicate',
  'delayed-replay',
  'out-of-order',
  'concurrent-duplicates',
  'invalid-signature',
  'missing-signature',
  'stale-timestamp',
  'slow-then-retry',
  'error-then-retry',
  'amount-mismatch',
  'unknown-event',
  'malformed-body',
] as const;

const dir = join(import.meta.dirname, '..', '..', '..', 'samples');
const file = (name: string) => ({ name, text: readFileSync(join(dir, name), 'utf8') });

describe('finding to torture-chamber scenario', () => {
  it('uses the sister repo scenario ids, no more and no fewer', () => {
    expect([...SISTER_SCENARIO_IDS].sort()).toEqual([...SISTER_IDS].sort());
  });

  it('links each scenario at the pinned line in webhook-torture-chamber', () => {
    expect(scenarioUrl('exact-duplicate')).toBe(
      'https://github.com/d4mie/webhook-torture-chamber/blob/34698713e3a9a9138e2c5ca376f508d235f14e78/packages/core/src/scenarios.ts#L54',
    );
    expect(scenarioUrl('malformed-body')).toMatch(/#L249$/);
  });

  it('gives every sample exception a finding, a prevention line, and a scenario link', () => {
    const report = reconcileFiles(
      {
        processor: [file('paystack-transactions.csv'), file('paystack-transfers.csv')],
        bank: file('gtb-statement.csv'),
        ledger: file('ledger-journal.csv'),
      },
      { asOf: parseDate('2026-11-07T18:00:00+01:00') },
    );
    const seen = new Set(report.exceptions.map((e) => e.type));
    expect(EXCEPTION_TYPES.filter((t) => !seen.has(t))).toEqual([]);
    for (const exception of report.exceptions) {
      expect(exception.finding.prevention.length).toBeGreaterThan(20);
      expect(exception.finding.scenarios.length).toBeGreaterThan(0);
      for (const scenario of exception.finding.scenarios) {
        expect(SISTER_IDS).toContain(scenario.id);
        expect(scenario.url).toContain('webhook-torture-chamber');
        expect(scenario.url).toContain(scenario.id === 'exact-duplicate' ? '#L54' : '#L');
      }
    }
    const paidTwice = report.exceptions.find((e) => e.type === 'duplicate' && e.subtype === 'double_ledger_credit');
    expect(paidTwice?.finding.id).toBe('paid_twice');
    expect(paidTwice?.finding.scenarios.map((s) => s.id)).toContain('exact-duplicate');
    const amount = report.exceptions.find((e) => e.type === 'amount_mismatch');
    expect(amount?.finding.id).toBe('amount_differs');
    expect(amount?.finding.scenarios.map((s) => s.id)).toEqual(['amount-mismatch']);
  });

  it('refuses an exception the map does not name', () => {
    expect(() => requireFinding('missing_in_ledger', 'not_a_real_subtype')).toThrow(/No finding for missing_in_ledger\/not_a_real_subtype/);
  });

  it('does not let a reversed payment look like an order with no payment', () => {
    expect(requireFinding('missing_in_processor', 'processor_status_reversed').id).toBe('refund_not_reflected');
    expect(requireFinding('missing_in_processor', 'processor_status_failed').id).toBe('order_with_no_payment');
    expect(requireFinding('stuck_transfer', 'pending_over_48h').id).toBe('stuck_payout');
    expect(requireFinding('stuck_transfer', 'failed_not_reversed_in_ledger').id).toBe('refund_not_reflected');
    expect(requireFinding('missing_in_bank', 'settlement_not_received').id).toBe('late_settlement');
  });
});
