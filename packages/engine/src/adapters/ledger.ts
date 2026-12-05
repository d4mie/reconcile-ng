/**
 * Internal ledger exports. Two shapes are accepted:
 *  1. Journal lines (double-entry): one row per posting, grouped by entry id.
 *  2. Orders export: one row per paid order, turned into a balanced
 *     collection journal (Dr processor clearing / Cr revenue).
 */
import { parseNaira, type Kobo } from '../money';
import { parseDate } from '../dates';
import { isBalanced, type Journal, type Posting } from '../ledger';
import { autoMap, lineOf, readTable, rowReader, type ColumnMapping, type FieldAliases, type ParseIssue, type Table } from './table';
import { normalizeStatus } from './processor';

export type LedgerField =
  | 'entryId' | 'postedAt' | 'reference' | 'account' | 'debit' | 'credit' | 'description' | 'idempotencyKey'
  | 'orderId' | 'amount' | 'status' | 'provider';

export const LEDGER_ALIASES: FieldAliases<LedgerField> = {
  entryId: ['entry_id', 'entry id', 'journal_id', 'journal id', 'journal', 'transaction_id', 'txn_id'],
  postedAt: ['posted_at', 'posted at', 'date', 'created_at', 'created at', 'paid_at', 'paid at', 'timestamp'],
  reference: ['reference', 'payment_reference', 'payment reference', 'external_reference', 'ref'],
  account: ['account', 'account_code', 'account code', 'ledger_account'],
  debit: ['debit', 'dr', 'debit_kobo'],
  credit: ['credit', 'cr', 'credit_kobo'],
  description: ['description', 'memo', 'narration', 'note'],
  idempotencyKey: ['idempotency_key', 'idempotency key', 'event_id', 'event id'],
  orderId: ['order_id', 'order id', 'order', 'invoice_id'],
  amount: ['amount', 'total', 'order_total', 'amount_paid'],
  status: ['status', 'payment_status', 'order_status'],
  provider: ['provider', 'gateway', 'processor', 'payment_provider'],
};

export interface LedgerParseOptions {
  mapping?: ColumnMapping<LedgerField>;
  /** Used when an orders export does not say which processor took the payment. */
  defaultProvider?: string;
}

export interface LedgerParseResult {
  format: 'journal' | 'orders' | 'unknown';
  journals: Journal[];
  issues: ParseIssue[];
  table: Table;
}

export function parseLedgerCsv(text: string, opts: LedgerParseOptions = {}): LedgerParseResult {
  const table = readTable(text, LEDGER_ALIASES);
  const mapping = { ...autoMap(table.headers, LEDGER_ALIASES), ...opts.mapping };
  const read = rowReader(table.headers, mapping);
  const issues: ParseIssue[] = [];

  if (read.has('account') && (read.has('debit') || read.has('credit'))) {
    return { format: 'journal', ...parseJournalLines(table, read), table };
  }
  if (read.has('amount') && (read.has('reference') || read.has('orderId'))) {
    return { format: 'orders', ...parseOrders(table, read, opts.defaultProvider ?? 'unknown'), table };
  }
  issues.push({ line: null, message: 'Ledger file must be journal lines (account, debit, credit) or an orders export (reference, amount)' });
  return { format: 'unknown', journals: [], issues, table };
}

type Reader = ReturnType<typeof rowReader<LedgerField>>;

function parseJournalLines(table: Table, read: Reader): { journals: Journal[]; issues: ParseIssue[] } {
  const issues: ParseIssue[] = [];
  const groups = new Map<string, Journal>();
  table.rows.forEach((row, i) => {
    const line = lineOf(table, i);
    try {
      const entryId = read.get(row, 'entryId') ?? read.get(row, 'reference');
      if (!entryId) throw new Error('entry id is required');
      const account = read.get(row, 'account');
      if (!account) throw new Error('account is required');
      const debit = parseNaira(read.get(row, 'debit')) ?? 0;
      const credit = parseNaira(read.get(row, 'credit')) ?? 0;
      if ((debit > 0) === (credit > 0)) throw new Error('each posting needs exactly one of debit or credit');
      const posting: Posting = { account: account.toLowerCase(), direction: debit > 0 ? 'debit' : 'credit', amount: debit || credit };
      let j = groups.get(entryId);
      if (!j) {
        j = {
          id: entryId,
          idempotencyKey: read.get(row, 'idempotencyKey'),
          postedAt: parseDate(read.get(row, 'postedAt') ?? ''),
          reference: read.get(row, 'reference') ?? entryId,
          description: read.get(row, 'description') ?? '',
          postings: [],
          line,
        };
        groups.set(entryId, j);
      }
      j.postings.push(posting);
    } catch (e) {
      issues.push({ line, message: `Ledger row skipped: ${(e as Error).message}` });
    }
  });
  const journals: Journal[] = [];
  for (const j of groups.values()) {
    if (!isBalanced(j)) issues.push({ line: j.line, message: `Journal ${j.id} does not balance; excluded from matching` });
    else journals.push(j);
  }
  return { journals, issues };
}

function parseOrders(table: Table, read: Reader, defaultProvider: string): { journals: Journal[]; issues: ParseIssue[] } {
  const issues: ParseIssue[] = [];
  const journals: Journal[] = [];
  table.rows.forEach((row, i) => {
    const line = lineOf(table, i);
    try {
      const status = read.get(row, 'status');
      if (status && normalizeStatus(status) !== 'success') return;
      const amount: Kobo | null = parseNaira(read.get(row, 'amount'));
      if (amount === null || amount <= 0) throw new Error('positive amount is required');
      const reference = read.get(row, 'reference') ?? read.get(row, 'orderId')!;
      const provider = (read.get(row, 'provider') ?? defaultProvider).toLowerCase();
      journals.push({
        id: read.get(row, 'orderId') ?? `ORDER-${line}`,
        idempotencyKey: null,
        postedAt: parseDate(read.get(row, 'postedAt') ?? ''),
        reference,
        description: read.get(row, 'description') ?? `Order ${read.get(row, 'orderId') ?? reference}`,
        postings: [
          { account: `assets:processor_clearing:${provider}`, direction: 'debit', amount },
          { account: 'revenue:sales', direction: 'credit', amount },
        ],
        line,
      });
    } catch (e) {
      issues.push({ line, message: `Order row skipped: ${(e as Error).message}` });
    }
  });
  return { journals, issues };
}
