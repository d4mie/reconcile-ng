/**
 * Golden test: the synthetic sample dataset plants every exception type,
 * and samples/expected-exceptions.json is the answer key. The engine must
 * find exactly those, no more and no fewer.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exceptionsToCsv, reportToJson } from '../src/export';
import { reconcileFiles, InputError } from '../src/files';
import { parseCsv } from '../src/csv';
import { parseDate } from '../src/dates';
import { EXCEPTION_TYPES } from '../src/types';

const dir = join(import.meta.dirname, '..', '..', '..', 'samples');
const file = (name: string) => ({ name, text: readFileSync(join(dir, name), 'utf8') });
const key = JSON.parse(readFileSync(join(dir, 'expected-exceptions.json'), 'utf8')) as {
  asOf: string;
  exceptions: { type: string; subtype: string | null; reference: string }[];
};
const runSamples = (bank = file('gtb-statement.csv'), bankMapping?: Record<string, string>) =>
  reconcileFiles(
    { processor: [file('paystack-transactions.csv'), file('paystack-transfers.csv')], bank, ledger: file('ledger-journal.csv'), bankMapping },
    { asOf: parseDate(key.asOf) },
  );

describe('synthetic sample dataset', () => {
  const report = runSamples();
  const found = report.exceptions.map((e) => `${e.type}|${e.subtype}|${e.reference}`).sort();
  const expected = key.exceptions.map((e) => `${e.type}|${e.subtype}|${e.reference}`).sort();

  it('flags exactly the planted exceptions', () => {
    expect(found).toEqual(expected);
  });

  it('covers every exception type', () => {
    const covered = new Set(report.exceptions.map((e) => e.type));
    expect(EXCEPTION_TYPES.filter((t) => !covered.has(t))).toEqual([]);
  });

  it('matches the clean majority, including fuzzy matches', () => {
    expect(report.summary.matched.processorLedger).toBeGreaterThan(30);
    expect(report.summary.matched.fuzzy).toBeGreaterThanOrEqual(2);
    expect(report.inputs).toMatchObject({ processorTransfers: 7, bankLines: 12 });
  });

  it('net variance equals the sum of exception variances', () => {
    expect(report.summary.netVariance).toBe(report.exceptions.reduce((s, e) => s + e.variance, 0));
  });

  it('the unfamiliar bank layout gives the same result once mapped', () => {
    expect(() => runSamples(file('unknown-bank-statement.csv'))).toThrow(InputError);
    const mapped = runSamples(file('unknown-bank-statement.csv'), { date: 'Txn Day', narration: 'Info', credit: 'Inflow', debit: 'Outflow', balance: 'Running Total' });
    // The unfamiliar layout has no bank reference column, so the unbooked credit is keyed by narration instead.
    expect(mapped.exceptions.map((e) => e.type).sort()).toEqual(report.exceptions.map((e) => e.type).sort());
  });

  it('exports exceptions as CSV with one row each', () => {
    const rows = parseCsv(exceptionsToCsv(report));
    expect(rows[0]).toContain('variance_ngn');
    expect(rows).toHaveLength(report.exceptions.length + 1);
  });

  it('exports JSON with kobo amounts and WAT timestamps', () => {
    const json = JSON.parse(reportToJson(report));
    expect(json.amountUnit).toBe('kobo');
    expect(json.asOf).toBe('2026-11-07T18:00:00+01:00');
    expect(Number.isInteger(json.summary.netVariance)).toBe(true);
  });
});
