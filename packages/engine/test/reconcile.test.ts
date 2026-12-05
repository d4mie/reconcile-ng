import { describe, expect, it } from 'vitest';
import { DEFAULT_FEE_SCHEDULE, computeFee } from '../src/fees';
import { naira } from '../src/money';
import { reconcile, resolveConfig, type ReconcileInput } from '../src/reconcile';
import type { ExceptionType } from '../src/types';
import { at, bankLine, bankReceipt, collection, payout, transfer, txn } from './helpers';

const asOf = at('2026-11-07 18:00');
const run = (input: Partial<ReconcileInput>, opts: Partial<Parameters<typeof reconcile>[1]> = {}) =>
  reconcile({ processor: [], bank: [], journals: [], ...input }, { asOf, ...opts });
const types = (r: ReturnType<typeof run>) => r.exceptions.map((e) => `${e.type}:${e.subtype}`);
const only = (r: ReturnType<typeof run>, t: ExceptionType) => r.exceptions.filter((e) => e.type === t);

// A correctly-charged txn (fee per default schedule) so fee checks stay quiet.
const goodTxn = (o: Parameters<typeof txn>[0] = {}) => {
  const amount = o.amount ?? naira(10_000);
  const fee = computeFee(DEFAULT_FEE_SCHEDULE.rules[0]!, amount);
  return txn({ amount, fee, net: amount - fee, ...o });
};

describe('clean books', () => {
  it('produces no exceptions when all three sources agree', () => {
    const t = goodTxn({ reference: 'ojf_a', settlementId: 'STL-PSK-0001', settlementDate: at('2026-11-03 09:00') });
    const r = run({ processor: [t], journals: [collection('ojf_a', t.amount)], bank: [bankLine({ credit: t.net, narration: 'PAYSTACK/STL-PSK-0001' })] });
    expect(r.exceptions).toEqual([]);
    expect(r.summary.matched).toMatchObject({ processorLedger: 1, settlementBank: 1, total: 2 });
    expect(r.summary.netVariance).toBe(0);
  });

  it('is deterministic', () => {
    const input = { processor: [goodTxn({ reference: 'z1' }), goodTxn()], journals: [collection('z1', naira(9_000))] };
    expect(JSON.stringify(run(input))).toBe(JSON.stringify(run(input)));
  });
});

describe('processor vs ledger', () => {
  it('missing_in_ledger when a successful payment was never booked', () => {
    const r = run({ processor: [goodTxn({ reference: 'lost' })] });
    expect(types(r)).toEqual(['missing_in_ledger:processor_payment_not_booked']);
    expect(r.exceptions[0]!.variance).toBe(naira(10_000));
  });

  it('missing_in_processor when the ledger books a payment the processor never saw', () => {
    const r = run({ journals: [collection('ghost', 5000)] });
    expect(types(r)).toEqual(['missing_in_processor:ledger_credit_without_payment']);
    expect(r.exceptions[0]!.variance).toBe(-5000);
  });

  it('says so when the processor has the payment but not as successful', () => {
    const r = run({ processor: [goodTxn({ reference: 'f1', status: 'failed' })], journals: [collection('f1', naira(10_000))] });
    expect(types(r)).toEqual(['missing_in_processor:processor_status_failed']);
    expect(r.exceptions[0]!.records.map((x) => x.source)).toEqual(['ledger', 'processor']);
  });

  it('ignores failed and abandoned processor rows that were never booked', () => {
    expect(run({ processor: [goodTxn({ status: 'failed' }), goodTxn({ status: 'abandoned' })] }).exceptions).toEqual([]);
  });

  it('amount_mismatch on an exact reference match with different amounts', () => {
    const r = run({ processor: [goodTxn({ reference: 'm1', amount: naira(15_500) })], journals: [collection('m1', naira(15_000))] });
    expect(types(r)).toEqual(['amount_mismatch:processor_vs_ledger']);
    expect(r.exceptions[0]).toMatchObject({ expected: naira(15_000), actual: naira(15_500), variance: naira(500) });
  });

  it('fuzzy-matches when the ledger stored an order id instead of the processor reference', () => {
    const t = goodTxn({ reference: 'ojf_xyz', customer: 'ada@example.com' });
    const j = collection('ORD-77', t.amount, { description: 'Order ORD-77 paid by ada@example.com', postedAt: at('2026-11-02 10:05') });
    const r = run({ processor: [t], journals: [j] });
    expect(r.exceptions).toEqual([]);
    expect(r.matches[0]).toMatchObject({ method: 'fuzzy', kind: 'processor_ledger' });
  });

  it('does not fuzzy-match outside the date window', () => {
    const t = goodTxn({ reference: 'ojf_xyz', customer: 'ada@example.com' });
    const j = collection('ORD-77', t.amount, { description: 'ada@example.com', postedAt: at('2026-11-09') });
    expect(types(run({ processor: [t], journals: [j] }))).toHaveLength(2);
  });
});

describe('duplicates', () => {
  it('double ledger credit, naming a reused idempotency key', () => {
    const t = goodTxn({ reference: 'd1' });
    const r = run({ processor: [t], journals: [collection('d1', t.amount, { idempotencyKey: 'evt_1' }), collection('d1', t.amount, { idempotencyKey: 'evt_1', postedAt: at('2026-11-02 10:06') })] });
    expect(types(r)).toEqual(['duplicate:double_ledger_credit']);
    expect(r.exceptions[0]!.message).toMatch(/idempotency key evt_1/);
    expect(r.exceptions[0]!.variance).toBe(-t.amount);
  });

  it('duplicate processor record', () => {
    const r = run({ processor: [goodTxn({ reference: 'p1' }), goodTxn({ reference: 'p1' })], journals: [collection('p1', naira(10_000))] });
    expect(types(r)).toEqual(['duplicate:duplicate_processor_record']);
  });

  it('double settlement: the same batch credited twice', () => {
    const t = goodTxn({ settlementId: 'STL-PSK-0002', settlementDate: at('2026-11-03 09:00'), reference: 's1' });
    const credit = () => bankLine({ credit: t.net, narration: 'PAYSTACK PAYMENTS/STL-PSK-0002/ACME' });
    const r = run({ processor: [t], journals: [collection('s1', t.amount)], bank: [credit(), credit()] });
    expect(types(r)).toEqual(['duplicate:double_settlement']);
    expect(r.exceptions[0]!.variance).toBe(t.net);
  });

  it('a settlement split across two credits that add up is not a duplicate', () => {
    const t = goodTxn({ settlementId: 'STL-PSK-0003', settlementDate: at('2026-11-03 09:00'), reference: 's2' });
    const half = t.net / 2;
    const r = run({ processor: [t], journals: [collection('s2', t.amount)], bank: [bankLine({ credit: half, narration: 'STL-PSK-0003 part 1' }), bankLine({ credit: t.net - half, narration: 'STL-PSK-0003 part 2' })] });
    expect(r.exceptions).toEqual([]);
  });
});

describe('settlements vs bank', () => {
  let seq = 0;
  const t = () => goodTxn({ settlementId: 'STL-PSK-0009', settlementDate: at('2026-11-03 09:00'), reference: `x${++seq}` });

  it('partial settlement when the bank receives less than the batch net', () => {
    const a = t();
    const r = run({ processor: [a], journals: [collection(a.reference, a.amount)], bank: [bankLine({ credit: a.net - 500_000, narration: 'PAYSTACK STL-PSK-0009' })] });
    expect(types(r)).toEqual(['partial_settlement:null']);
    expect(r.exceptions[0]).toMatchObject({ expected: a.net, actual: a.net - 500_000, variance: -500_000 });
  });

  it('over-settlement is an amount mismatch', () => {
    const a = t();
    const r = run({ processor: [a], journals: [collection(a.reference, a.amount)], bank: [bankLine({ credit: a.net + 1, narration: 'STL-PSK-0009' })] });
    expect(types(r)).toEqual(['amount_mismatch:settlement_over']);
  });

  it('matches a settlement by amount and date when the narration lacks the batch id', () => {
    const a = t();
    const r = run({ processor: [a], journals: [collection(a.reference, a.amount)], bank: [bankLine({ credit: a.net, narration: 'PAYSTACK PAYMENTS LTD', date: at('2026-11-04') })] });
    expect(r.exceptions).toEqual([]);
    expect(r.matches.find((m) => m.kind === 'settlement_bank')?.method).toBe('settlement_amount');
  });

  it('missing_in_bank once the settlement grace window has passed', () => {
    const a = t();
    const r = run({ processor: [a], journals: [collection(a.reference, a.amount)] });
    expect(types(r)).toEqual(['missing_in_bank:settlement_not_received']);
    expect(r.exceptions[0]!.variance).toBe(-a.net);
  });

  it('a recent settlement is a warning, not an exception', () => {
    const a = goodTxn({ settlementId: 'STL-NEW', settlementDate: at('2026-11-07 09:00') });
    const r = run({ processor: [a], journals: [collection(a.reference, a.amount)] });
    expect(r.exceptions).toEqual([]);
    expect(r.warnings.join()).toMatch(/STL-NEW .* not yet due/);
  });

  it('warns about payments without a settlement id', () => {
    const a = goodTxn();
    expect(run({ processor: [a], journals: [collection(a.reference, a.amount)] }).warnings.join()).toMatch(/no settlement id/);
  });
});

describe('bank vs ledger', () => {
  it('matches direct bank receipts by the reference quoted in the narration', () => {
    const r = run({ bank: [bankLine({ credit: 300_000, narration: 'NIP TRF FROM CHUKWU/INV-1001' })], journals: [bankReceipt('INV-1001', 300_000, { postedAt: at('2026-11-03 12:00') })] });
    expect(r.exceptions).toEqual([]);
    expect(r.summary.matched.bankLedger).toBe(1);
  });

  it('flags a bank credit nobody booked and a booked receipt that never arrived', () => {
    const r = run({ bank: [bankLine({ credit: 85_000, narration: 'NIP TRF FROM ADEBAYO' })], journals: [bankReceipt('INV-2000', 310_000)] });
    expect(types(r).sort()).toEqual(['missing_in_bank:ledger_receipt_not_in_bank', 'missing_in_ledger:bank_credit_not_booked']);
  });

  it('flags an amount mismatch on a referenced bank receipt', () => {
    const r = run({ bank: [bankLine({ credit: 9_000, narration: 'TRF/INV-3000', reference: 'INV-3000' })], journals: [bankReceipt('INV-3000', 10_000)] });
    expect(types(r)).toEqual(['amount_mismatch:bank_vs_ledger']);
  });

  it('warns that debits are out of scope', () => {
    expect(run({ bank: [bankLine({ debit: 500 })] }).warnings.join()).toMatch(/1 bank debit/);
  });
});

describe('fees', () => {
  it('flags overcharged and undercharged fees against the schedule', () => {
    const over = txn({ reference: 'f1', amount: naira(180_000), fee: naira(2_800) });
    const under = txn({ reference: 'f2', amount: naira(10_000), fee: naira(150) });
    const r = run({ processor: [over, under], journals: [collection('f1', over.amount), collection('f2', under.amount)] });
    const fees = only(r, 'fee_mismatch');
    expect(fees.map((f) => [f.subtype, f.expected, f.actual, f.variance])).toEqual([
      ['overcharged', naira(2_000), naira(2_800), -naira(800)],
      ['undercharged', naira(250), naira(150), naira(100)],
    ]);
  });

  it('respects the rounding tolerance', () => {
    const t = txn({ reference: 'f3', amount: naira(10_000), fee: naira(250) + 1 });
    const schedule = { ...resolveConfig({ asOf }).feeSchedule, tolerance: 1 };
    expect(only(run({ processor: [t], journals: [collection('f3', t.amount)] }, { feeSchedule: schedule }), 'fee_mismatch')).toEqual([]);
  });

  it('warns instead of guessing when no rule applies', () => {
    const t = txn({ reference: 'f4', provider: 'flutterwave' });
    const r = run({ processor: [t], journals: [collection('f4', t.amount)] });
    expect(only(r, 'fee_mismatch')).toEqual([]);
    expect(r.warnings.join()).toMatch(/No fee rule for flutterwave\/card\/local/);
  });
});

describe('transfers', () => {
  const created = (hoursAgo: number) => asOf - hoursAgo * 3_600_000;

  it('pending past 24h needs review; past 48h escalates; recent pending is fine', () => {
    const r = run({
      processor: [transfer({ reference: 'T30', status: 'pending', createdAt: created(30) }), transfer({ reference: 'T50', status: 'pending', createdAt: created(50) }), transfer({ reference: 'T3', status: 'pending', createdAt: created(3) })],
      journals: [payout('T30', 500_000), payout('T50', 500_000), payout('T3', 500_000)],
    });
    expect(types(r)).toEqual(['stuck_transfer:pending_over_48h', 'stuck_transfer:pending_over_24h']);
    expect(r.exceptions.map((e) => e.severity)).toEqual(['high', 'medium']);
  });

  it('windows are configurable', () => {
    const r = run({ processor: [transfer({ reference: 'T5', status: 'pending', createdAt: created(5) })], journals: [payout('T5', 500_000)] }, { transfers: { reviewAfterHours: 4, escalateAfterHours: 12 } });
    expect(types(r)).toEqual(['stuck_transfer:pending_over_4h']);
    expect(() => resolveConfig({ asOf, transfers: { reviewAfterHours: 10, escalateAfterHours: 5 } })).toThrow();
  });

  it('failed transfer whose ledger debit was never reversed', () => {
    const r = run({ processor: [transfer({ reference: 'TF', status: 'failed', createdAt: created(54) })], journals: [payout('TF', 500_000)] });
    expect(types(r)).toEqual(['stuck_transfer:failed_not_reversed_in_ledger']);
    expect(r.exceptions[0]).toMatchObject({ severity: 'high', variance: 500_000 });
  });

  it('failed transfer that was reversed in the ledger is clean', () => {
    const p = payout('TR', 500_000, { postedAt: created(60) });
    const rev = payout('TR', 500_000, { postedAt: created(59) });
    rev.postings = p.postings.map((x) => ({ ...x, direction: x.direction === 'debit' ? 'credit' : 'debit' }));
    expect(run({ processor: [transfer({ reference: 'TR', status: 'failed', createdAt: created(60) })], journals: [p, rev] }).exceptions).toEqual([]);
  });

  it('successful transfer missing from the ledger, and a ledger payout the processor never sent', () => {
    const r = run({ processor: [transfer({ reference: 'TS', status: 'success' })], journals: [payout('TX', 1000)] });
    expect(types(r).sort()).toEqual(['missing_in_ledger:transfer_not_booked', 'missing_in_processor:payout_not_sent']);
  });

  it('transfer amount mismatch', () => {
    const r = run({ processor: [transfer({ reference: 'TA', amount: 500_000 })], journals: [payout('TA', 400_000)] });
    expect(types(r)).toEqual(['amount_mismatch:transfer_vs_ledger']);
  });
});

describe('summary', () => {
  it('totals every bucket and nets the variance', () => {
    const r = run({ processor: [goodTxn({ reference: 'lost' })], journals: [collection('ghost', 5000)] });
    expect(r.summary.exceptions.missing_in_ledger).toEqual({ count: 1, amount: naira(10_000), variance: naira(10_000) });
    expect(r.summary.exceptions.missing_in_processor).toEqual({ count: 1, amount: 5000, variance: -5000 });
    expect(r.summary.exceptions.fee_mismatch.count).toBe(0);
    expect(r.summary.netVariance).toBe(naira(10_000) - 5000);
    expect(r.summary.exceptionCount).toBe(2);
  });

  it('sorts exceptions by severity first', () => {
    const r = run({ processor: [goodTxn({ reference: 'lost' })], journals: [collection('ghost', 5000)] });
    expect(r.exceptions.map((e) => e.severity)).toEqual(['high', 'medium']);
  });

  it('exception ids are unique', () => {
    const r = run({ processor: [goodTxn(), goodTxn(), goodTxn()], journals: [collection('a', 1), collection('b', 2)] });
    expect(new Set(r.exceptions.map((e) => e.id)).size).toBe(r.exceptions.length);
  });
});
