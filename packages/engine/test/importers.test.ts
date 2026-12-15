/**
 * Importers, local quirks, and the unhappy paths around them.
 * Every CSV under fixtures/ is synthetic. The first line of each file says so.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBankCsv } from '../src/adapters/bank';
import { parseProcessorCsv } from '../src/adapters/processor';
import { parseDate } from '../src/dates';
import { reconcileFiles } from '../src/files';
import { BANK_IMPORTERS, PROCESSOR_IMPORTERS, unverifiedLayouts } from '../src/importers/registry';
import { naira } from '../src/money';
import { reconcile } from '../src/reconcile';
import { extractNarration } from '../src/quirks/narration';
import { vatOn } from '../src/quirks/vat';
import { at, bankLine, bankReceipt, collection, txn } from './helpers';
import { DEFAULT_FEE_SCHEDULE, computeFee } from '../src/fees';

const root = join(import.meta.dirname, 'fixtures');
const read = (kind: 'processors' | 'banks', id: string) => readFileSync(join(root, kind, `${id}.csv`), 'utf8');

const asOf = at('2026-12-20 18:00');
const good = (o: Parameters<typeof txn>[0] = {}) => {
  const amount = o.amount ?? naira(10_000);
  const fee = o.fee === undefined ? computeFee(DEFAULT_FEE_SCHEDULE.rules[0]!, amount) : o.fee;
  return txn({ amount, fee, net: amount - (fee ?? 0), ...o });
};

describe('pluggable layouts', () => {
  it('has a synthetic fixture for every registered importer', () => {
    const processors = readdirSync(join(root, 'processors')).map((name) => name.replace(/\.csv$/, ''));
    const banks = readdirSync(join(root, 'banks')).map((name) => name.replace(/\.csv$/, ''));
    expect(processors.sort()).toEqual(PROCESSOR_IMPORTERS.map((i) => i.id).sort());
    expect(banks.sort()).toEqual(BANK_IMPORTERS.map((i) => i.id).sort());
    for (const file of [...processors.map((id) => read('processors', id)), ...banks.map((id) => read('banks', id))]) {
      expect(file.startsWith('SYNTHETIC FIXTURE')).toBe(true);
    }
  });

  it('marks layouts unverified unless a public header row was confirmed', () => {
    expect(unverifiedLayouts().map((i) => i.id).sort()).toEqual([...PROCESSOR_IMPORTERS, ...BANK_IMPORTERS].map((i) => i.id).sort());
    for (const importer of unverifiedLayouts()) expect(importer.source.length).toBeGreaterThan(20);
  });

  it.each(PROCESSOR_IMPORTERS.map((i) => [i.id, i.label] as const))('detects %s and reads one NGN row', (id) => {
    const parsed = parseProcessorCsv(read('processors', id), { filename: `${id}.csv` });
    expect(parsed.importer?.id).toBe(id);
    expect(parsed.provider).toBe(id);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0]).toMatchObject({ amount: expect.any(Number), status: 'success' });
    expect(parsed.records[0] && 'paidAt' in parsed.records[0] ? parsed.records[0].paidAt : parsed.records[0]?.createdAt).toBe(parseDate('15/12/2026 10:00'));
  });

  it.each(BANK_IMPORTERS.map((i) => i.id))('detects the %s statement fixture', (id) => {
    const parsed = parseBankCsv(read('banks', id));
    expect(parsed.layout.preset?.id).toBe(id);
    expect(parsed.layout.importer?.verified).toBe(false);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]!.credit).toBeGreaterThan(0);
    expect(parsed.lines[0]!.date).toBe(parseDate('15/12/2026'));
  });

  it('names the expected columns when a processor file is not recognised', () => {
    const parsed = parseProcessorCsv('Foo,Bar\n1,2');
    expect(parsed.records).toHaveLength(0);
    expect(parsed.issues[0]?.message).toMatch(/missing required columns/);
    expect(parsed.issues[0]?.message).toMatch(/Paystack \(unverified\): Reference/);
    expect(parsed.issues[0]?.message).toMatch(/Found columns: Foo, Bar/);
  });

  it('names the expected columns when a bank file is not recognised', () => {
    const parsed = parseBankCsv('Foo,Bar\n1,2');
    expect(parsed.layout.ok).toBe(false);
    expect(parsed.lines).toHaveLength(0);
    expect(parsed.issues[0]?.message).toMatch(/GTBank \(unverified\): Trans\. Date/);
    expect(parsed.issues[0]?.message).toMatch(/Kuda \(unverified\)/);
    expect(parsed.issues[0]?.message).toMatch(/Found columns: Foo, Bar/);
  });
});

describe('unhappy files', () => {
  const ledger = 'entry_id,posted_at,reference,account,debit,credit\nJ1,2026-12-15,SYN-1,assets:bank:gtb,100.00,\nJ1,2026-12-15,SYN-1,revenue:sales,,100.00\n';
  const bank = 'Trans. Date,Value. Date,Reference,Debits,Credits,Balance,Remarks\n15/12/2026,15/12/2026,N1,,100.00,100.00,IN\n';

  it('refuses an empty processor file instead of reconciling nothing', () => {
    expect(() => reconcileFiles({ processor: [{ name: 'empty.csv', text: '' }], bank: { name: 'b.csv', text: bank }, ledger: { name: 'l.csv', text: ledger } }, { asOf })).toThrow(/This file is empty/);
  });

  it('refuses a header-only bank statement', () => {
    const headerOnly = 'Trans. Date,Value. Date,Reference,Debits,Credits,Balance,Remarks\n';
    expect(() =>
      reconcileFiles(
        { processor: [{ name: 'p.csv', text: 'reference,amount,status,paid_at\nA,10,success,2026-12-15' }], bank: { name: 'b.csv', text: headerOnly }, ledger: { name: 'l.csv', text: ledger } },
        { asOf },
      ),
    ).toThrow(/This file is empty/);
  });

  it('counts a malformed processor row instead of dropping it quietly', () => {
    const csv = 'reference,amount,status,paid_at\nok,10.00,success,15/12/2026\n"unterminated,10,success,15/12/2026\nbad,1.234,success,15/12/2026\n';
    const parsed = parseProcessorCsv(csv);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.issues.some((issue) => /enough columns/.test(issue.message))).toBe(true);
    const report = reconcileFiles(
      { processor: [{ name: 'p.csv', text: csv }], bank: { name: 'b.csv', text: bank }, ledger: { name: 'l.csv', text: ledger } },
      { asOf },
    );
    expect(report.dropped.count).toBeGreaterThan(0);
    expect(report.dropped.sentence).toMatch(/Left out/);
    expect(report.dropped.sentence).toMatch(/could not be read/);
    expect(report.warnings.join('\n')).toContain(report.dropped.sentence!);
  });

  it('leaves out a decimal amount in a kobo column', () => {
    const parsed = parseProcessorCsv('reference,amount (kobo),fees (kobo),status,paid_at\nok,150000,2250,success,2026-12-15\nbad,"1,500.00",2250,success,2026-12-15');
    expect(parsed.records).toHaveLength(1);
    expect(parsed.issues[0]?.message).toMatch(/decimal point/);
    expect(parsed.issues[0]?.message).toMatch(/left out/);
  });

  it('reads the word kobo inside a naira cell as kobo', () => {
    const parsed = parseProcessorCsv('reference,amount,fees,status,paid at\nx,150000 kobo,2250 kobo,success,2026-12-15');
    expect(parsed.records[0]).toMatchObject({ amount: 150000, fee: 2250 });
  });

  it('counts a non-NGN row and does not mix it into the NGN total', () => {
    const parsed = parseProcessorCsv('reference,amount,status,paid at,currency\na,10,success,2026-12-15,NGN\nb,10,success,2026-12-15,USD');
    expect(parsed.records).toHaveLength(1);
    expect(parsed.issues.map((issue) => issue.message).join(' ')).toMatch(/non-NGN/);
  });

  it('flags two identical successful rows as a duplicate', () => {
    const csv = 'reference,amount,fees,status,paid at\nDUP-1,10000,150,success,2026-12-15\nDUP-1,10000,150,success,2026-12-15';
    const parsed = parseProcessorCsv(csv);
    const report = reconcile({ processor: parsed.records, bank: [], journals: [] }, { asOf });
    expect(report.exceptions.some((e) => e.type === 'duplicate')).toBe(true);
  });

  it('parses two files at once without mixing their rows', async () => {
    const paystack = read('processors', 'paystack');
    const opay = read('processors', 'opay');
    const once = [parseProcessorCsv(paystack, { filename: 'paystack.csv' }), parseProcessorCsv(opay, { filename: 'opay.csv' })];
    const many = await Promise.all(
      Array.from({ length: 20 }, () => Promise.all([parseProcessorCsv(paystack, { filename: 'paystack.csv' }), parseProcessorCsv(opay, { filename: 'opay.csv' })])),
    );
    for (const pair of many) {
      expect(pair[0].records.map((r) => r.reference)).toEqual(once[0]!.records.map((r) => r.reference));
      expect(pair[1].provider).toBe('opay');
      expect(pair[0].provider).toBe('paystack');
    }
  });
});

describe('narration, levies, VAT, POS and T+1', () => {
  it('pulls a reference and a name out of a messy NIP line', () => {
    const parts = extractNarration('NIP/ADA OBI/INV-2026-880011/GTB');
    expect(parts.kind).toBe('nip');
    expect(parts.references.map((r) => r.toUpperCase())).toContain('INV-2026-880011');
    const kuda = parseBankCsv(read('banks', 'kuda'));
    expect(kuda.lines[0]).toMatchObject({ counterparty: 'ADA OBI', narrationKind: 'nip' });
    expect(kuda.lines[0]!.narrationRefs?.join(' ')).toMatch(/INV-2026-880044/);
  });

  it('matches a bank credit from the reference in the narration when the dates are far apart', () => {
    const report = reconcile(
      {
        processor: [],
        bank: [bankLine({ credit: naira(500), reference: 'NIP-INTERNAL', narration: 'NIP FROM ADA OBI REF INV-2026-991100', date: at('2026-12-01') })],
        journals: [bankReceipt('INV-2026-991100', naira(500), { postedAt: at('2026-12-15') })],
      },
      { asOf },
    );
    expect(report.summary.matched.bankLedger).toBe(1);
    expect(report.exceptions).toEqual([]);
  });

  it('recognises a ₦50 EMTL debit and speaks up when the amount is not ₦50', () => {
    const recognised = reconcile(
      { processor: [], bank: [bankLine({ debit: naira(50), credit: 0, narration: 'ELECTRONIC MONEY TRANSFER LEVY' })], journals: [] },
      { asOf },
    );
    expect(recognised.warnings.join('\n')).toMatch(/levy debit/);
    expect(recognised.warnings.join('\n')).not.toMatch(/1 bank debit/);

    const odd = reconcile(
      { processor: [], bank: [bankLine({ debit: naira(100), credit: 0, narration: 'STAMP DUTY' })], journals: [] },
      { asOf },
    );
    expect(odd.warnings.join('\n')).toMatch(/not ₦50/);
    expect(odd.warnings.join('\n')).toMatch(/not ignored/);
  });

  it('treats a fee that is exactly the schedule plus 7.5% VAT as VAT-inclusive', () => {
    const amount = naira(10_000);
    const bare = computeFee(DEFAULT_FEE_SCHEDULE.rules[0]!, amount);
    const withVat = bare + vatOn(bare);
    const report = reconcile(
      { processor: [good({ reference: 'vat1', amount, fee: withVat, net: amount - withVat })], bank: [], journals: [collection('vat1', amount)] },
      { asOf },
    );
    expect(report.exceptions.filter((e) => e.type === 'fee_mismatch')).toEqual([]);
    expect(report.warnings.join('\n')).toMatch(/7\.5% VAT/);
  });

  it('flags a VAT column that is not 7.5% of the fee', () => {
    const amount = naira(10_000);
    const fee = computeFee(DEFAULT_FEE_SCHEDULE.rules[0]!, amount);
    const report = reconcile(
      { processor: [good({ reference: 'vat2', amount, fee, net: amount - fee, vat: naira(1) })], bank: [], journals: [collection('vat2', amount)] },
      { asOf },
    );
    expect(report.exceptions.filter((e) => e.subtype === 'vat_on_fee')).toHaveLength(1);
  });

  it('nets a POS batch into one T+1 credit and says so when the credit is short', () => {
    const a = good({ reference: 'pos1', amount: naira(4_000), channel: 'pos', settlementId: 'POS-BATCH-1', settlementDate: at('2026-12-15 09:00') });
    const b = good({ reference: 'pos2', amount: naira(6_000), channel: 'pos', settlementId: 'POS-BATCH-1', settlementDate: at('2026-12-15 09:00') });
    const report = reconcile(
      {
        processor: [a, b],
        bank: [bankLine({ credit: a.net + b.net - naira(50), narration: 'POS SETTLEMENT POS-BATCH-1', date: at('2026-12-16') })],
        journals: [collection('pos1', a.amount), collection('pos2', b.amount)],
      },
      { asOf },
    );
    const partial = report.exceptions.find((e) => e.type === 'partial_settlement');
    expect(partial?.message).toMatch(/POS settlement/);
    expect(partial?.reference).toBe('POS-BATCH-1');
  });

  it('warns when a quoted settlement arrives more than a day late', () => {
    const t = good({ reference: 'late1', settlementId: 'STL-LATE-1', settlementDate: at('2026-12-10 09:00') });
    const report = reconcile(
      {
        processor: [t],
        bank: [bankLine({ credit: t.net, narration: 'PAYSTACK/STL-LATE-1', date: at('2026-12-14') })],
        journals: [collection('late1', t.amount)],
      },
      { asOf },
    );
    expect(report.summary.matched.settlementBank).toBe(1);
    expect(report.warnings.join('\n')).toMatch(/T\+1/);
    expect(report.warnings.join('\n')).toMatch(/4 days after/);
  });
});
