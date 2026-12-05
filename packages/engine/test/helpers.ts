import { parseDate } from '../src/dates';
import type { Journal } from '../src/ledger';
import type { BankLine, ProcessorTransaction, ProcessorTransfer } from '../src/types';

let seq = 0;
const next = () => ++seq;
export const at = (s: string) => parseDate(s);

export function txn(o: Partial<ProcessorTransaction> = {}): ProcessorTransaction {
  const n = next();
  const amount = o.amount ?? 1_000_000;
  const fee = o.fee === undefined ? 25_000 : o.fee;
  return {
    id: `P${n}`,
    kind: 'collection',
    provider: 'paystack',
    reference: `ref_${n}`,
    amount,
    fee,
    net: amount - (fee ?? 0),
    status: 'success',
    channel: 'card',
    scope: 'local',
    paidAt: at('2026-11-02 10:00'),
    settlementId: null,
    settlementDate: null,
    customer: `c${n}@example.com`,
    description: null,
    line: n,
    ...o,
  };
}

export function transfer(o: Partial<ProcessorTransfer> = {}): ProcessorTransfer {
  const n = next();
  return {
    id: `T${n}`,
    kind: 'transfer',
    provider: 'paystack',
    reference: `TRF-${n}`,
    amount: 500_000,
    fee: null,
    status: 'success',
    recipient: 'Fictional Vendor',
    createdAt: at('2026-11-02 10:00'),
    updatedAt: null,
    reason: null,
    line: n,
    ...o,
  };
}

export function bankLine(o: Partial<BankLine> = {}): BankLine {
  const n = next();
  return {
    id: `B${n}`,
    bank: 'gtbank',
    date: at('2026-11-03'),
    valueDate: null,
    narration: 'PAYSTACK PAYMENTS LTD',
    reference: `NIP${n}`,
    credit: 0,
    debit: 0,
    balance: null,
    line: n,
    ...o,
  };
}

type Leg = [account: string, dir: 'debit' | 'credit', amount: number];
export function journal(reference: string, legs: Leg[], o: Partial<Journal> = {}): Journal {
  const n = next();
  return {
    id: `J${n}`,
    idempotencyKey: null,
    postedAt: at('2026-11-02 10:01'),
    reference,
    description: '',
    postings: legs.map(([account, direction, amount]) => ({ account, direction, amount })),
    line: n,
    ...o,
  };
}

export const collection = (reference: string, amount: number, o: Partial<Journal> = {}) =>
  journal(reference, [['assets:processor_clearing:paystack', 'debit', amount], ['revenue:sales', 'credit', amount]], o);

export const bankReceipt = (reference: string, amount: number, o: Partial<Journal> = {}) =>
  journal(reference, [['assets:bank:gtb', 'debit', amount], ['revenue:sales', 'credit', amount]], o);

export const payout = (reference: string, amount: number, o: Partial<Journal> = {}) =>
  journal(reference, [['liabilities:supplier_payables', 'debit', amount], ['assets:processor_clearing:paystack', 'credit', amount]], o);
