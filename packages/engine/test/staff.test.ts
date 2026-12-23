import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseClaimsCsv } from '../src/adapters/claims';
import { parseDate } from '../src/dates';
import { InputError } from '../src/files';
import { naira } from '../src/money';
import { checkStaffSpending, STAFF_ISSUE_TYPES } from '../src/staff';
import { staffCheckFiles } from '../src/staff-files';
import { staffIssuesToCsv, staffReportToJson } from '../src/export';
import { parseCsv } from '../src/csv';
import { LANGUAGES, catalogueKeys } from '../src/i18n';
import { plainStaffReport } from '../src/staff-plain';
import type { StaffClaim } from '../src/adapters/claims';
import { bankLine } from './helpers';

const dir = join(import.meta.dirname, '..', '..', '..', 'samples');
const file = (name: string) => ({ name, text: readFileSync(join(dir, name), 'utf8') });

let seq = 0;
function claim(o: Partial<StaffClaim> = {}): StaffClaim {
  const n = ++seq;
  return {
    id: `C${n}`,
    staff: 'Adaeze Nwosu',
    date: parseDate('2026-11-03'),
    amount: naira(10_000),
    description: 'Fuel',
    reference: `EXP-${100 + n}`,
    receipt: true,
    line: n,
    ...o,
  };
}

const types = (issues: { type: string }[]) => issues.map((i) => i.type);

describe('claims parser', () => {
  it('reads a staff claims spreadsheet', () => {
    const r = parseClaimsCsv('Date,Staff,Amount,Description,Receipt,Reference\n03-Nov-2026,Adaeze Nwosu,"15,000.00",Fuel,yes,EXP-101\n');
    expect(r.claims).toHaveLength(1);
    expect(r.claims[0]).toMatchObject({ staff: 'Adaeze Nwosu', amount: 1_500_000, receipt: true, reference: 'EXP-101' });
  });

  it('names missing columns instead of guessing', () => {
    const r = parseClaimsCsv('When,Who,Notes\n03-Nov-2026,Ada,Fuel\n');
    expect(r.claims).toEqual([]);
    expect(r.missing).toEqual(['date', 'staff', 'amount']);
    expect(r.issues[0]?.message).toMatch(/needs columns: date, staff, amount/);
    expect(r.issues[0]?.message).toMatch(/Found columns: When, Who, Notes/);
  });

  it('refuses an empty claims file', () => {
    expect(parseClaimsCsv('').issues[0]?.message).toMatch(/empty/);
    expect(parseClaimsCsv('Date,Staff,Amount\n').issues[0]?.message).toMatch(/empty/);
  });

  it('leaves out a row with a bad amount or date and says so', () => {
    const r = parseClaimsCsv('Date,Staff,Amount,Receipt\n03-Nov-2026,Ada,not-money,yes\nnot-a-date,Bola,1000,yes\n04-Nov-2026,Chi,2000,yes\n');
    expect(r.claims).toHaveLength(1);
    expect(r.issues.map((i) => i.message).join('\n')).toMatch(/could not be read/);
  });
});

describe('staff spending checks', () => {
  it('flags a claim with no receipt', () => {
    const r = checkStaffSpending({
      claims: [claim({ receipt: false, reference: 'EXP-201' })],
      bank: [bankLine({ debit: naira(10_000), narration: 'NIP TRF TO ADAEZE NWOSU/EXP-201', reference: 'EXP-201' })],
      hasReceiptColumn: true,
    });
    expect(types(r.issues)).toContain('missing_receipt');
  });

  it('skips the receipt check when the file has no receipt column', () => {
    const r = checkStaffSpending({
      claims: [claim({ receipt: null, reference: 'EXP-202' })],
      bank: [bankLine({ debit: naira(10_000), narration: 'NIP TRF TO ADAEZE NWOSU/EXP-202', reference: 'EXP-202' })],
      hasReceiptColumn: false,
    });
    expect(types(r.issues)).not.toContain('missing_receipt');
    expect(r.warnings.join('\n')).toMatch(/no receipt column/);
  });

  it('flags a duplicate claim and matches only the first to the bank', () => {
    const first = claim({ reference: 'EXP-203', line: 2 });
    const dup = claim({ reference: 'EXP-203', line: 3 });
    const r = checkStaffSpending({
      claims: [first, dup],
      bank: [bankLine({ debit: naira(10_000), narration: 'NIP TRF TO ADAEZE NWOSU/EXP-203', reference: 'EXP-203' })],
      hasReceiptColumn: true,
    });
    expect(types(r.issues)).toEqual(['duplicate_claim']);
    expect(r.matches).toHaveLength(1);
  });

  it('flags a claim amount that does not match the bank debit', () => {
    const r = checkStaffSpending({
      claims: [claim({ reference: 'EXP-204', amount: naira(8_000) })],
      bank: [bankLine({ debit: naira(8_500), narration: 'NIP TRF TO ADAEZE NWOSU/EXP-204', reference: 'NIP9' })],
      hasReceiptColumn: true,
    });
    expect(r.issues).toEqual([expect.objectContaining({ type: 'amount_mismatch', expected: naira(8_000), actual: naira(8_500) })]);
  });

  it('flags a claim with no matching bank debit', () => {
    const r = checkStaffSpending({
      claims: [claim({ reference: 'EXP-205' })],
      bank: [bankLine({ debit: naira(500), narration: 'SMS ALERT CHARGES' })],
      hasReceiptColumn: true,
    });
    expect(types(r.issues)).toContain('claim_not_in_bank');
  });

  it('flags a staff-looking bank debit with no claim, and leaves salary alone', () => {
    const r = checkStaffSpending({
      claims: [claim({ staff: 'Tunde Bakare', reference: 'EXP-206' })],
      bank: [
        bankLine({ debit: naira(10_000), narration: 'NIP TRF TO TUNDE BAKARE/EXP-206', reference: 'EXP-206' }),
        bankLine({ debit: naira(9_000), narration: 'NIP TRF TO TUNDE BAKARE/EXP-199', reference: 'NIP199' }),
        bankLine({ debit: naira(1_200_000), narration: 'SALARY BATCH NOV 2026', reference: 'SAL-NOV' }),
      ],
      hasReceiptColumn: true,
    });
    expect(types(r.issues)).toEqual(['bank_debit_no_claim']);
    expect(r.warnings.join('\n')).toMatch(/1 other bank debit/);
  });

  it('flags a staff member over the spending limit', () => {
    const r = checkStaffSpending(
      {
        claims: [
          claim({ staff: 'Funmi Adeyemi', amount: naira(30_000), reference: 'EXP-207' }),
          claim({ staff: 'Funmi Adeyemi', amount: naira(25_000), reference: 'EXP-208', description: 'Printer' }),
        ],
        bank: [
          bankLine({ debit: naira(30_000), narration: 'NIP TRF TO FUNMI ADEYEMI/EXP-207', reference: 'EXP-207' }),
          bankLine({ debit: naira(25_000), narration: 'NIP TRF TO FUNMI ADEYEMI/EXP-208', reference: 'EXP-208' }),
        ],
        hasReceiptColumn: true,
      },
      { spendingLimit: naira(50_000) },
    );
    expect(r.issues).toEqual([expect.objectContaining({ type: 'over_limit', staff: 'Funmi Adeyemi', actual: naira(55_000), expected: naira(50_000) })]);
  });

  it('skips the limit check when no limit is set', () => {
    const r = checkStaffSpending({
      claims: [claim({ amount: naira(80_000), reference: 'EXP-209' })],
      bank: [bankLine({ debit: naira(80_000), narration: 'NIP TRF TO ADAEZE NWOSU/EXP-209', reference: 'EXP-209' })],
      hasReceiptColumn: true,
    });
    expect(types(r.issues)).not.toContain('over_limit');
    expect(r.warnings.join('\n')).toMatch(/No spending limit was set/);
    expect(r.spendingLimit).toBeNull();
  });
});

describe('staff spending files', () => {
  it('throws a clear error for missing columns, empty files, and a bad limit', () => {
    expect(() => staffCheckFiles({ claims: { name: 'c.csv', text: 'When,Who\n1,2\n' }, bank: file('staff-bank-statement.csv') })).toThrow(InputError);
    expect(() => staffCheckFiles({ claims: { name: 'c.csv', text: '' }, bank: file('staff-bank-statement.csv') })).toThrow(/empty|no usable/i);
    expect(() => staffCheckFiles({ claims: file('staff-claims.csv'), bank: { name: 'b.csv', text: '' } })).toThrow(/empty|no money/i);
    expect(() => staffCheckFiles({ claims: file('staff-claims.csv'), bank: file('staff-bank-statement.csv'), spendingLimit: 'abc' })).toThrow(/Spending limit/);
  });

  it('counts unreadable claim rows instead of dropping them quietly', () => {
    const claims = {
      name: 'claims.csv',
      text: 'Date,Staff,Amount,Receipt,Reference\n03-Nov-2026,Adaeze Nwosu,15000,yes,EXP-101\nbad-date,Tunde Bakare,4500,no,EXP-102\n',
    };
    const report = staffCheckFiles({ claims, bank: file('staff-bank-statement.csv') });
    expect(report.dropped.count).toBeGreaterThan(0);
    expect(report.dropped.sentence).toMatch(/Left out/);
  });
});

describe('staff sample dataset', () => {
  const key = JSON.parse(readFileSync(join(dir, 'staff-expected-exceptions.json'), 'utf8')) as {
    spendingLimitNgn: number;
    exceptions: { type: string; reference: string }[];
  };
  const report = staffCheckFiles({
    claims: file('staff-claims.csv'),
    bank: file('staff-bank-statement.csv'),
    spendingLimit: String(key.spendingLimitNgn),
  });

  it('flags exactly the planted staff issues', () => {
    const found = report.issues.map((e) => `${e.type}|${e.reference}`).sort();
    const expected = key.exceptions.map((e) => `${e.type}|${e.reference}`).sort();
    expect(found).toEqual(expected);
  });

  it('covers every staff issue type', () => {
    const covered = new Set(report.issues.map((e) => e.type));
    expect(STAFF_ISSUE_TYPES.filter((t) => !covered.has(t))).toEqual([]);
  });

  it('does not flag salary, rent, SMS or the levy as staff spending', () => {
    expect(report.issues.some((i) => /SALARY|RENT|SMS|LEVY/i.test(i.message))).toBe(false);
  });

  it('exports CSV and JSON', () => {
    const rows = parseCsv(staffIssuesToCsv(report));
    expect(rows[0]).toContain('staff');
    expect(rows).toHaveLength(report.issues.length + 1);
    expect(JSON.parse(staffReportToJson(report)).amountUnit).toBe('kobo');
  });

  it('writes a plain report in every language', () => {
    for (const language of LANGUAGES) {
      const plain = plainStaffReport(report, language);
      expect(plain.issues).toHaveLength(report.issues.length);
      expect(plain.headline.length).toBeGreaterThan(10);
    }
    const english = catalogueKeys('en');
    for (const language of LANGUAGES) expect(catalogueKeys(language)).toEqual(english);
  });
});
