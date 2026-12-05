/**
 * Double-entry ledger model.
 *
 * This is deliberately the smallest shape that can be shared with
 * Webhook Torture Chamber: a Journal is one atomic business event, made
 * of Postings that must balance (total debits === total credits). Account
 * codes are colon paths so a chart of accounts can grow without schema
 * changes. `idempotencyKey` lets a webhook consumer post the same event
 * twice without creating two journals; the reconciler flags it when an
 * export shows that it happened anyway.
 *
 * Planned home: the shared `naira-ledger` package (see docs/ledger-model.md).
 */
import { assertKobo, type Kobo } from './money';
import type { EpochMs } from './dates';
import { normalizeReference } from './text';

export type AccountCode = string;
export type Direction = 'debit' | 'credit';

export interface Posting {
  account: AccountCode;
  direction: Direction;
  amount: Kobo;
}

export interface Journal {
  id: string;
  idempotencyKey: string | null;
  postedAt: EpochMs;
  reference: string;
  description: string;
  postings: Posting[];
  /** 1-based source line of the first posting, for traceability. */
  line: number;
}

export interface AccountMap {
  /** Money owed to us by a processor, e.g. assets:processor_clearing:paystack. */
  processorClearing: AccountCode;
  /** Our bank accounts, e.g. assets:bank:gtb. */
  bank: AccountCode;
  /** Processor fees expense. */
  processorFees: AccountCode;
}

export const DEFAULT_ACCOUNTS: AccountMap = {
  processorClearing: 'assets:processor_clearing',
  bank: 'assets:bank',
  processorFees: 'expenses:processor_fees',
};

export function isUnder(account: AccountCode, prefix: AccountCode): boolean {
  return account === prefix || account.startsWith(prefix + ':');
}

export function totals(journal: Journal): { debit: Kobo; credit: Kobo } {
  let debit = 0;
  let credit = 0;
  for (const p of journal.postings) {
    assertKobo(p.amount, `posting amount in journal ${journal.id}`);
    if (p.direction === 'debit') debit += p.amount;
    else credit += p.amount;
  }
  return { debit, credit };
}

export function isBalanced(journal: Journal): boolean {
  const t = totals(journal);
  return journal.postings.length >= 2 && t.debit === t.credit && journal.postings.every((p) => p.amount > 0);
}

/** Signed balance of an account subtree: debits positive, credits negative. */
export function accountBalance(journals: readonly Journal[], prefix: AccountCode): Kobo {
  let bal = 0;
  for (const j of journals)
    for (const p of j.postings) if (isUnder(p.account, prefix)) bal += p.direction === 'debit' ? p.amount : -p.amount;
  return bal;
}

/** Build the journal that exactly undoes another one. */
export function reversalOf(journal: Journal, id: string, postedAt: EpochMs): Journal {
  return {
    id,
    idempotencyKey: journal.idempotencyKey ? `${journal.idempotencyKey}:reversal` : null,
    postedAt,
    reference: journal.reference,
    description: `Reversal of ${journal.id}`,
    postings: journal.postings.map((p) => ({ ...p, direction: p.direction === 'debit' ? 'credit' : 'debit' })),
    line: journal.line,
  };
}

function postingKey(p: Posting, flip: boolean): string {
  const dir = flip ? (p.direction === 'debit' ? 'credit' : 'debit') : p.direction;
  return `${p.account}|${dir}|${p.amount}`;
}

/** True when `b` posts exactly the opposite of `a`. */
export function isMirror(a: Journal, b: Journal): boolean {
  if (a.postings.length !== b.postings.length) return false;
  const left = a.postings.map((p) => postingKey(p, true)).sort();
  const right = b.postings.map((p) => postingKey(p, false)).sort();
  return left.every((k, i) => k === right[i]);
}

export type JournalIntent =
  | { kind: 'collection'; journal: Journal; amount: Kobo; account: AccountCode }
  | { kind: 'bank_receipt'; journal: Journal; amount: Kobo; account: AccountCode }
  | { kind: 'payout'; journal: Journal; amount: Kobo; account: AccountCode; reversed: boolean }
  | { kind: 'settlement'; journal: Journal; amount: Kobo }
  | { kind: 'reversal'; journal: Journal; reverses: string }
  | { kind: 'other'; journal: Journal };

/**
 * Work out what each journal means for reconciliation, purely from the
 * accounts it touches:
 *  - Dr clearing            => a customer collection we expect the processor to report
 *  - Dr bank, Cr clearing   => a processor settlement landing in the bank
 *  - Dr bank (other)        => money received straight into the bank
 *  - Cr clearing or bank    => a payout/transfer
 *  - exact mirror of an earlier journal with the same reference => reversal
 */
export function classifyJournals(journals: readonly Journal[], accounts: AccountMap = DEFAULT_ACCOUNTS): JournalIntent[] {
  const sorted = [...journals].sort((a, b) => a.postedAt - b.postedAt || a.line - b.line);
  const byRef = new Map<string, Journal[]>();
  const reversedIds = new Set<string>();
  const reversalOfId = new Map<string, string>();

  for (const j of sorted) {
    const key = normalizeReference(j.reference);
    const earlier = byRef.get(key) ?? [];
    const target = key ? earlier.find((e) => !reversedIds.has(e.id) && !reversalOfId.has(e.id) && isMirror(e, j)) : undefined;
    if (target) {
      reversedIds.add(target.id);
      reversalOfId.set(j.id, target.id);
    }
    earlier.push(j);
    byRef.set(key, earlier);
  }

  return journals.map((journal): JournalIntent => {
    const reverses = reversalOfId.get(journal.id);
    if (reverses) return { kind: 'reversal', journal, reverses };

    const sum = (prefix: AccountCode, dir: Direction) =>
      journal.postings.filter((p) => p.direction === dir && isUnder(p.account, prefix)).reduce((t, p) => t + p.amount, 0);
    const firstAccount = (prefix: AccountCode, dir: Direction) =>
      journal.postings.find((p) => p.direction === dir && isUnder(p.account, prefix))?.account ?? prefix;

    const drClearing = sum(accounts.processorClearing, 'debit');
    const crClearing = sum(accounts.processorClearing, 'credit');
    const drBank = sum(accounts.bank, 'debit');
    const crBank = sum(accounts.bank, 'credit');

    if (drBank > 0 && crClearing > 0) return { kind: 'settlement', journal, amount: drBank };
    if (drClearing > 0) return { kind: 'collection', journal, amount: drClearing, account: firstAccount(accounts.processorClearing, 'debit') };
    if (drBank > 0) return { kind: 'bank_receipt', journal, amount: drBank, account: firstAccount(accounts.bank, 'debit') };
    if (crClearing > 0 || crBank > 0) {
      const fromClearing = crClearing > 0;
      return {
        kind: 'payout',
        journal,
        amount: fromClearing ? crClearing : crBank,
        account: fromClearing ? firstAccount(accounts.processorClearing, 'credit') : firstAccount(accounts.bank, 'credit'),
        reversed: reversedIds.has(journal.id),
      };
    }
    return { kind: 'other', journal };
  });
}
