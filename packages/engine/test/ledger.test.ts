import { describe, expect, it } from 'vitest';
import { accountBalance, classifyJournals, isBalanced, isMirror, isUnder, reversalOf } from '../src/ledger';
import { at, bankReceipt, collection, journal, payout } from './helpers';

describe('double-entry invariants', () => {
  it('balanced journals have equal debits and credits and at least two positive legs', () => {
    expect(isBalanced(collection('r', 100))).toBe(true);
    expect(isBalanced(journal('r', [['a', 'debit', 100], ['b', 'credit', 99]]))).toBe(false);
    expect(isBalanced(journal('r', [['a', 'debit', 0], ['b', 'credit', 0]]))).toBe(false);
    expect(isBalanced(journal('r', [['a', 'debit', 100]]))).toBe(false);
  });
  it('account subtrees use colon paths', () => {
    expect(isUnder('assets:bank:gtb', 'assets:bank')).toBe(true);
    expect(isUnder('assets:bank', 'assets:bank')).toBe(true);
    expect(isUnder('assets:bankers', 'assets:bank')).toBe(false);
  });
  it('balances sum debits minus credits', () => {
    const js = [collection('a', 1000), collection('b', 500), payout('c', 300)];
    expect(accountBalance(js, 'assets:processor_clearing')).toBe(1200);
    expect(accountBalance(js, 'revenue')).toBe(-1500);
  });
  it('a reversal mirrors the original and nets to zero', () => {
    const j = payout('TRF-1', 700, { idempotencyKey: 'k1' });
    const r = reversalOf(j, 'J-rev', at('2026-11-03'));
    expect(isMirror(j, r)).toBe(true);
    expect(r.idempotencyKey).toBe('k1:reversal');
    expect(accountBalance([j, r], 'assets')).toBe(0);
  });
});

describe('classifyJournals', () => {
  it('derives intent from the accounts touched', () => {
    const settlement = journal('STL-1', [
      ['assets:bank:gtb', 'debit', 980],
      ['expenses:processor_fees', 'debit', 20],
      ['assets:processor_clearing:paystack', 'credit', 1000],
    ]);
    const kinds = classifyJournals([collection('a', 100), bankReceipt('b', 200), payout('c', 300), settlement, journal('d', [['expenses:rent', 'debit', 5], ['liabilities:ap', 'credit', 5]])]).map((i) => i.kind);
    expect(kinds).toEqual(['collection', 'bank_receipt', 'payout', 'settlement', 'other']);
  });
  it('pairs a reversal with the journal it undoes and marks the payout reversed', () => {
    const p = payout('TRF-9', 400, { postedAt: at('2026-11-02 09:00') });
    const r = reversalOf(p, 'J-r', at('2026-11-02 12:00'));
    const intents = classifyJournals([r, p]);
    // Results come back in input order even though pairing runs in date order.
    expect(intents[0]).toMatchObject({ kind: 'reversal', reverses: p.id });
    expect(intents[1]).toMatchObject({ kind: 'payout', reversed: true });
  });
  it('does not treat a same-reference journal with different amounts as a reversal', () => {
    const p = payout('TRF-9', 400);
    const other = journal('TRF-9', [['assets:processor_clearing:paystack', 'debit', 399], ['liabilities:supplier_payables', 'credit', 399]], { postedAt: at('2026-11-03') });
    expect(classifyJournals([p, other]).map((i) => i.kind)).toEqual(['payout', 'collection']);
  });
  it('a second identical collection is not a reversal (it is a duplicate, handled later)', () => {
    const a = collection('x', 100);
    const b = collection('x', 100, { postedAt: at('2026-11-02 11:00') });
    expect(classifyJournals([a, b]).map((i) => i.kind)).toEqual(['collection', 'collection']);
  });
});
