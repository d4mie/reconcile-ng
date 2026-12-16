/**
 * The reconciliation pipeline. Pure: the same inputs and `asOf` always
 * produce the same report. No I/O, no clock, no framework.
 *
 *   1. Duplicates inside each source (processor refs, ledger credits)
 *   2. Processor collections <-> ledger collections   (per transaction)
 *   3. Processor fees vs the configured fee schedule
 *   4. Processor settlement batches <-> bank credits  (per payout batch)
 *   5. Remaining bank credits <-> ledger bank receipts
 *   6. Processor transfers vs ledger payouts and age windows
 *   7. Summary
 */
import { calendarDaysBetween, HOUR_MS, type EpochMs } from './dates';
import { computeFee, DEFAULT_FEE_SCHEDULE, findFeeRule, type FeeSchedule } from './fees';
import { classifyJournals, DEFAULT_ACCOUNTS, type AccountMap, type JournalIntent } from './ledger';
import { DEFAULT_MATCHING, matchRecords, type Matchable, type MatchingOptions } from './match';
import { formatNaira, type Kobo } from './money';
import { normalizeReference } from './text';
import { isExpectedLevy, isLevyNarration } from './quirks/levy';
import { narrationQuotes, quotedKnownReference } from './quirks/narration-match';
import { judgeFee } from './quirks/vat';
import { requireFinding } from './findings/map';
import { summarize, type ReportSummary } from './summary';
import type {
  BankLine,
  ExceptionType,
  MatchResult,
  ProcessorTransaction,
  ProcessorTransfer,
  ProcessorRecord,
  RecordRef,
  ReconException,
  Severity,
} from './types';
import type { Journal } from './ledger';
import { EXCEPTION_TYPES } from './types';

export const ENGINE_VERSION = '0.1.0';

export interface SettlementOptions {
  /** Bank credit may land this many days before the processor's settlement date... */
  daysBefore: number;
  /** ...or up to this many days after. Batches younger than this are "not yet due". */
  daysAfter: number;
}

export interface TransferOptions {
  /** Pending/failed transfers older than this need review. Default 24h. */
  reviewAfterHours: number;
  /** ...and older than this are escalated. Default 48h. */
  escalateAfterHours: number;
}

export interface ReconcileOptions {
  /** The "now" used for ageing. Required so reports are reproducible. */
  asOf: EpochMs;
  feeSchedule?: FeeSchedule;
  accounts?: AccountMap;
  matching?: Partial<MatchingOptions>;
  settlement?: Partial<SettlementOptions>;
  transfers?: Partial<TransferOptions>;
}

export interface ResolvedConfig {
  asOf: EpochMs;
  feeSchedule: FeeSchedule;
  accounts: AccountMap;
  matching: MatchingOptions;
  settlement: SettlementOptions;
  transfers: TransferOptions;
}

export interface ReconcileInput {
  processor: readonly ProcessorRecord[];
  bank: readonly BankLine[];
  journals: readonly Journal[];
}

export interface DroppedFile {
  file: string;
  count: number;
  lines: number[];
}

export interface DroppedRows {
  count: number;
  files: DroppedFile[];
  /** Plain sentence for the person reading the report. Null when every row was kept. */
  sentence: string | null;
}

export const EMPTY_DROPPED: DroppedRows = { count: 0, files: [], sentence: null };

export interface ReconcileReport {
  engineVersion: string;
  asOf: EpochMs;
  config: ResolvedConfig;
  inputs: { processorTransactions: number; processorTransfers: number; bankLines: number; journals: number };
  summary: ReportSummary;
  matches: MatchResult[];
  exceptions: ReconException[];
  warnings: string[];
  /** Rows the parsers left out. reconcile() itself sets an empty value; reconcileFiles fills it. */
  dropped: DroppedRows;
}

export function resolveConfig(opts: ReconcileOptions): ResolvedConfig {
  const transfers = { reviewAfterHours: 24, escalateAfterHours: 48, ...opts.transfers };
  if (transfers.escalateAfterHours < transfers.reviewAfterHours) {
    throw new Error('transfers.escalateAfterHours must be >= reviewAfterHours');
  }
  return {
    asOf: opts.asOf,
    feeSchedule: opts.feeSchedule ?? DEFAULT_FEE_SCHEDULE,
    accounts: opts.accounts ?? DEFAULT_ACCOUNTS,
    matching: { ...DEFAULT_MATCHING, ...opts.matching },
    settlement: { daysBefore: 1, daysAfter: 2, ...opts.settlement },
    transfers,
  };
}

/** Six hours: the torture chamber treats a signature that old as a replay, not a new payment. */
const STALE_BOOKING_MS = 6 * HOUR_MS;

function isHundredFold(a: Kobo, b: Kobo): boolean {
  if (a === 0 || b === 0) return false;
  return a === b * 100 || b === a * 100;
}

function amountSubtype(ordinary: string, expected: Kobo, actual: Kobo): string {
  return isHundredFold(expected, actual) ? 'unit_confusion' : ordinary;
}

function amountMessage(ordinary: string, expected: Kobo, actual: Kobo): string {
  if (!isHundredFold(expected, actual)) return ordinary;
  return `${ordinary} The two amounts differ by exactly 100, which is kobo written as naira or the reverse.`;
}

const ref = {
  txn: (t: ProcessorTransaction | ProcessorTransfer): RecordRef => ({ source: 'processor', id: t.id, reference: t.reference, line: t.line }),
  bank: (b: BankLine): RecordRef => ({ source: 'bank', id: b.id, reference: b.reference, line: b.line }),
  journal: (j: Journal): RecordRef => ({ source: 'ledger', id: j.id, reference: j.reference, line: j.line }),
};

interface Draft {
  type: ExceptionType;
  subtype: string | null;
  severity: Severity;
  reference: string | null;
  date: EpochMs | null;
  amount: Kobo;
  expected?: Kobo | null;
  actual?: Kobo | null;
  variance: Kobo;
  message: string;
  records: RecordRef[];
}

export function reconcile(input: ReconcileInput, options: ReconcileOptions): ReconcileReport {
  const config = resolveConfig(options);
  const exceptions: ReconException[] = [];
  const matches: MatchResult[] = [];
  const warnings: string[] = [];

  const raise = (d: Draft) => {
    const id = [d.type, d.subtype ?? '-', ...d.records.map((r) => `${r.source}:${r.id}`)].join('|');
    const finding = requireFinding(d.type, d.subtype);
    exceptions.push({ ...d, id, expected: d.expected ?? null, actual: d.actual ?? null, finding });
  };

  const txns = input.processor.filter((p): p is ProcessorTransaction => p.kind === 'collection');
  const transfers = input.processor.filter((p): p is ProcessorTransfer => p.kind === 'transfer');
  const successful = txns.filter((t) => t.status === 'success');
  const intents = classifyJournals(input.journals, config.accounts);

  // 1a. Duplicate processor records: same reference reported twice as successful.
  const uniqueTxns = dedupe(successful, (t) => normalizeReference(t.reference), (first, dup) => {
    const stale = Math.abs(dup.paidAt - first.paidAt) >= STALE_BOOKING_MS;
    raise({
      type: 'duplicate',
      subtype: stale ? 'stale_event_accepted' : 'duplicate_processor_record',
      severity: 'medium',
      reference: dup.reference,
      date: dup.paidAt,
      amount: dup.amount,
      variance: 0,
      message: stale
        ? `Processor lists ${dup.reference} again ${Math.floor(Math.abs(dup.paidAt - first.paidAt) / HOUR_MS)}h after the first row. An old payment was booked as a new one. Only the first row is used for matching.`
        : `Processor export lists reference ${dup.reference} twice (lines ${first.line} and ${dup.line}). Only the first is used for matching.`,
      records: [ref.txn(first), ref.txn(dup)],
    });
  });

  // 1b. Double ledger credit: two collection journals for one payment reference.
  const collections = intents.filter((i): i is Extract<JournalIntent, { kind: 'collection' }> => i.kind === 'collection');
  const uniqueCollections = dedupe(collections, (c) => normalizeReference(c.journal.reference) || c.journal.id, (first, dup) => {
    const sameKey = first.journal.idempotencyKey && first.journal.idempotencyKey === dup.journal.idempotencyKey;
    const stale = Math.abs(dup.journal.postedAt - first.journal.postedAt) >= STALE_BOOKING_MS;
    raise({
      type: 'duplicate',
      subtype: stale ? 'stale_event_accepted' : 'double_ledger_credit',
      severity: 'high',
      reference: dup.journal.reference,
      date: dup.journal.postedAt,
      amount: dup.amount,
      expected: first.amount,
      actual: first.amount + dup.amount,
      variance: -dup.amount,
      message:
        `Ledger credits payment ${dup.journal.reference} twice (journals ${first.journal.id} and ${dup.journal.id})` +
        (sameKey ? `, both with idempotency key ${dup.journal.idempotencyKey}. The consumer did not enforce idempotency.` : '.') +
        ` Books overstate receipts by ${formatNaira(dup.amount)}.`,
      records: [ref.journal(first.journal), ref.journal(dup.journal)],
    });
  });

  // 2. Processor collections <-> ledger collections.
  const pl = matchRecords(
    uniqueTxns.map((t) => ({ ...asMatchable(t.id, t.reference, t.amount, t.paidAt, [t.customer, t.description].join(' '), t.line), t })),
    uniqueCollections.map((c) => ({ ...asMatchable(c.journal.id, c.journal.reference, c.amount, c.journal.postedAt, c.journal.description, c.journal.line), c })),
    config.matching,
  );
  // Exact-reference pairs are matched even when amounts differ; fuzzy pairs already agree on amount.
  for (const p of pl.pairs) {
    const t = p.left.t;
    const j = p.right.c.journal;
    matches.push({
      id: `processor_ledger|${t.id}|${j.id}`,
      kind: 'processor_ledger',
      method: p.method,
      score: p.score,
      reference: t.reference,
      amount: t.amount,
      records: [ref.txn(t), ref.journal(j)],
    });
    if (t.amount !== p.right.c.amount) {
      const expected = p.right.c.amount;
      const actual = t.amount;
      const detail = `Processor charged ${formatNaira(actual)} for ${t.reference} but the ledger booked ${formatNaira(expected)}.`;
      raise({
        type: 'amount_mismatch',
        subtype: amountSubtype('processor_vs_ledger', expected, actual),
        severity: 'medium',
        reference: t.reference,
        date: t.paidAt,
        amount: Math.abs(actual - expected),
        expected,
        actual,
        variance: actual - expected,
        message: amountMessage(detail, expected, actual),
        records: [ref.txn(t), ref.journal(j)],
      });
    } else if (j.postedAt - t.paidAt >= STALE_BOOKING_MS) {
      const hours = Math.floor((j.postedAt - t.paidAt) / HOUR_MS);
      raise({
        type: 'duplicate',
        subtype: 'stale_event_accepted',
        severity: 'medium',
        reference: t.reference,
        date: j.postedAt,
        amount: t.amount,
        variance: 0,
        message: `Payment ${t.reference} (${formatNaira(t.amount)}) was booked ${hours}h after it was paid. That is an old event accepted as a new payment.`,
        records: [ref.txn(t), ref.journal(j)],
      });
    }
  }
  for (const { t } of pl.unmatchedLeft) {
    raise({
      type: 'missing_in_ledger',
      subtype: 'processor_payment_not_booked',
      severity: 'medium',
      reference: t.reference,
      date: t.paidAt,
      amount: t.amount,
      expected: 0,
      actual: t.amount,
      variance: t.amount,
      message: `Successful ${capitalise(t.provider)} payment ${t.reference} (${formatNaira(t.amount)}) has no ledger entry.`,
      records: [ref.txn(t)],
    });
  }
  const txnByRef = new Map(txns.map((t) => [normalizeReference(t.reference), t]));
  for (const { c } of pl.unmatchedRight) {
    const other = txnByRef.get(normalizeReference(c.journal.reference));
    const status = other && other.status !== 'success' ? other.status : null;
    raise({
      type: 'missing_in_processor',
      subtype: status ? `processor_status_${status}` : 'ledger_credit_without_payment',
      severity: 'high',
      reference: c.journal.reference,
      date: c.journal.postedAt,
      amount: c.amount,
      expected: c.amount,
      actual: 0,
      variance: -c.amount,
      message: status
        ? `Ledger booked ${c.journal.reference} as paid (${formatNaira(c.amount)}) but the processor reports it as ${status}.`
        : `Ledger booked ${c.journal.reference} as paid (${formatNaira(c.amount)}) but the processor has no successful payment for it.`,
      records: status && other ? [ref.journal(c.journal), ref.txn(other)] : [ref.journal(c.journal)],
    });
  }

  // A later pending or failed row after a success, with no ledger collection, means the order was unmarked paid.
  const txnsByRef = new Map<string, ProcessorTransaction[]>();
  for (const t of txns) {
    const key = normalizeReference(t.reference);
    if (!key) continue;
    const list = txnsByRef.get(key);
    if (list) list.push(t);
    else txnsByRef.set(key, [t]);
  }
  for (const [key, rows] of txnsByRef) {
    const successes = rows.filter((t) => t.status === 'success');
    if (successes.length === 0) continue;
    const latestSuccess = Math.max(...successes.map((t) => t.paidAt));
    const downgrade = rows
      .filter((t) => (t.status === 'pending' || t.status === 'failed' || t.status === 'abandoned') && t.paidAt > latestSuccess)
      .sort((a, b) => b.paidAt - a.paidAt)[0];
    if (!downgrade) continue;
    const stillPaid = collections.some((c) => normalizeReference(c.journal.reference) === key);
    if (stillPaid) continue;
    const first = successes[0]!;
    raise({
      type: 'missing_in_processor',
      subtype: 'status_regressed',
      severity: 'high',
      reference: first.reference,
      date: downgrade.paidAt,
      amount: first.amount,
      expected: first.amount,
      actual: 0,
      variance: -first.amount,
      message: `${capitalise(first.provider)} payment ${first.reference} (${formatNaira(first.amount)}) succeeded, then a later ${downgrade.status} row is what the books followed. The order is no longer marked paid.`,
      records: [ref.txn(first), ref.txn(downgrade)],
    });
  }

  // 3. Fees.
  const missingRules = new Map<string, number>();
  for (const t of uniqueTxns) {
    if (t.fee === null) continue;
    const rule = findFeeRule(config.feeSchedule, t);
    if (!rule) {
      const key = `${t.provider}/${t.channel}/${t.scope}`;
      missingRules.set(key, (missingRules.get(key) ?? 0) + 1);
      continue;
    }
    const expectedFee = computeFee(rule, t.amount);
    const verdict = judgeFee(t.fee, expectedFee, t.vat ?? null, config.feeSchedule.tolerance);
    if (verdict.kind === 'vat_inclusive') {
      warnings.push(
        `Fee on ${t.reference} (${formatNaira(t.amount)}) is ${formatNaira(t.fee)}, which is rule ${rule.id} plus 7.5% VAT. The fee column was read as VAT-inclusive, not as an overcharge.`,
      );
      continue;
    }
    if (verdict.kind === 'vat_wrong') {
      raise({
        type: 'fee_mismatch',
        subtype: 'vat_on_fee',
        severity: 'low',
        reference: t.reference,
        date: t.paidAt,
        amount: Math.abs((t.vat ?? 0) - verdict.expectedVat),
        expected: verdict.expectedVat,
        actual: t.vat ?? 0,
        variance: verdict.expectedVat - (t.vat ?? 0),
        message: `VAT on the fee for ${t.reference} was ${formatNaira(t.vat ?? 0)}. 7.5% of the ${formatNaira(t.fee)} fee is ${formatNaira(verdict.expectedVat)}.`,
        records: [ref.txn(t)],
      });
      if (Math.abs(t.fee - expectedFee) <= config.feeSchedule.tolerance) continue;
    }
    if (verdict.kind === 'mismatch' || (verdict.kind === 'vat_wrong' && Math.abs(t.fee - expectedFee) > config.feeSchedule.tolerance)) {
      raise({
        type: 'fee_mismatch',
        subtype: t.fee > expectedFee ? 'overcharged' : 'undercharged',
        severity: 'low',
        reference: t.reference,
        date: t.paidAt,
        amount: Math.abs(t.fee - expectedFee),
        expected: expectedFee,
        actual: t.fee,
        variance: expectedFee - t.fee,
        message: `Fee on ${t.reference} (${formatNaira(t.amount)}) was ${formatNaira(t.fee)}; rule ${rule.id} expects ${formatNaira(expectedFee)}.`,
        records: [ref.txn(t)],
      });
    }
  }
  for (const [key, n] of missingRules) warnings.push(`No fee rule for ${key}; ${n} transaction(s) not fee-checked. Add a rule to the fee schedule.`);

  // 4. Settlement batches <-> bank credits.
  const credits = input.bank.filter((b) => b.credit > 0);
  const usedBank = new Set<string>();
  const batches = buildBatches(uniqueTxns);
  const unbatched = uniqueTxns.filter((t) => !t.settlementId).length;
  if (unbatched) warnings.push(`${unbatched} successful transaction(s) have no settlement id and were not checked against the bank.`);

  for (const batch of batches) {
    const pos = batch.txns.length > 0 && batch.txns.every((t) => /\bpos\b|point of sale/.test(t.channel));
    const kind = pos ? 'POS settlement' : 'settlement';
    let linked = credits.filter((b) => !usedBank.has(b.id) && (narrationQuotes(b.narration, batch.id) || normalizeReference(b.reference) === normalizeReference(batch.id)));
    let method: 'settlement_reference' | 'settlement_amount' = 'settlement_reference';
    if (linked.length === 0) {
      const lo = batch.date - config.settlement.daysBefore * 24 * HOUR_MS;
      const hi = batch.date + config.settlement.daysAfter * 24 * HOUR_MS;
      const byAmount = credits
        .filter((b) => !usedBank.has(b.id) && b.credit === batch.net && b.date >= lo && b.date < hi)
        .sort((a, b) => Number(!mentions(b, batch.provider)) - Number(!mentions(a, batch.provider)) || Math.abs(a.date - batch.date) - Math.abs(b.date - batch.date) || a.line - b.line);
      if (byAmount[0]) linked = [byAmount[0]];
      method = 'settlement_amount';
    }
    linked.sort((a, b) => a.date - b.date || a.line - b.line);
    linked.forEach((b) => usedBank.add(b.id));
    const records = [...linked.map(ref.bank), ...batch.txns.map(ref.txn)];

    if (linked.length === 0) {
      const due = batch.date + config.settlement.daysAfter * 24 * HOUR_MS;
      if (due > config.asOf) {
        warnings.push(`${capitalise(kind)} ${batch.id} (${formatNaira(batch.net)}) is not yet due in the bank. Card, transfer and POS batches usually arrive on T+1.`);
        continue;
      }
      raise({
        type: 'missing_in_bank',
        subtype: 'settlement_not_received',
        severity: 'high',
        reference: batch.id,
        date: batch.date,
        amount: batch.net,
        expected: batch.net,
        actual: 0,
        variance: -batch.net,
        message: `${capitalise(batch.provider)} ${kind} ${batch.id} (${batch.txns.length} payments, net ${formatNaira(batch.net)}, fees taken off before the credit) never reached the bank.`,
        records: batch.txns.map(ref.txn),
      });
      continue;
    }

    const total = linked.reduce((s, b) => s + b.credit, 0);
    const first = linked[0]!;
    const lateDays = calendarDaysBetween(first.date, batch.date);
    if (lateDays > 1) {
      warnings.push(
        `${capitalise(kind)} ${batch.id} reached the bank ${lateDays} days after the settlement date. These batches are usually paid on T+1, with fees taken off the credit.`,
      );
    }
    if (linked.length > 1 && total === batch.net) {
      matches.push({ id: `settlement_bank|${batch.id}`, kind: 'settlement_bank', method, score: 1, reference: batch.id, amount: batch.net, records });
      continue;
    }
    // One credit is the settlement; any further credit quoting the same batch is a double settlement.
    matches.push({ id: `settlement_bank|${batch.id}`, kind: 'settlement_bank', method, score: 1, reference: batch.id, amount: first.credit, records: [ref.bank(first), ...batch.txns.map(ref.txn)] });
    if (first.credit < batch.net) {
      raise({
        type: 'partial_settlement',
        subtype: null,
        severity: 'high',
        reference: batch.id,
        date: first.date,
        amount: batch.net - first.credit,
        expected: batch.net,
        actual: first.credit,
        variance: first.credit - batch.net,
        message: `${capitalise(kind)} ${batch.id} should pay ${formatNaira(batch.net)} but the bank received ${formatNaira(first.credit)}. Short by ${formatNaira(batch.net - first.credit)}.`,
        records: [ref.bank(first), ...batch.txns.map(ref.txn)],
      });
    } else if (first.credit > batch.net) {
      raise({
        type: 'amount_mismatch',
        subtype: amountSubtype('settlement_over', batch.net, first.credit),
        severity: 'medium',
        reference: batch.id,
        date: first.date,
        amount: first.credit - batch.net,
        expected: batch.net,
        actual: first.credit,
        variance: first.credit - batch.net,
        message: amountMessage(
          `Bank received ${formatNaira(first.credit)} for ${kind} ${batch.id}, ${formatNaira(first.credit - batch.net)} more than the processor reports.`,
          batch.net,
          first.credit,
        ),
        records: [ref.bank(first), ...batch.txns.map(ref.txn)],
      });
    }
    for (const dup of linked.slice(1)) {
      raise({
        type: 'duplicate',
        subtype: 'double_settlement',
        severity: 'high',
        reference: batch.id,
        date: dup.date,
        amount: dup.credit,
        expected: 0,
        actual: dup.credit,
        variance: dup.credit,
        message: `${capitalise(kind)} ${batch.id} was credited again on bank line ${dup.line} (${formatNaira(dup.credit)}). The processor is likely to recover the extra credit; do not treat it as revenue.`,
        records: [ref.bank(first), ref.bank(dup)],
      });
    }
  }

  // 5. Remaining bank credits <-> ledger receipts straight into the bank.
  const receipts = intents.filter((i): i is Extract<JournalIntent, { kind: 'bank_receipt' }> => i.kind === 'bank_receipt');
  const knownReceiptRefs = new Set(receipts.map((r) => normalizeReference(r.journal.reference)).filter((r) => r.length >= 6));
  const bl = matchRecords(
    credits.filter((b) => !usedBank.has(b.id)).map((b) => {
      const quoted = quotedKnownReference(b.narration, knownReceiptRefs);
      const sameAmount = quoted
        ? receipts.some((r) => normalizeReference(r.journal.reference) === normalizeReference(quoted) && r.amount === b.credit)
        : false;
      return { ...asMatchable(b.id, sameAmount && quoted ? quoted : (b.reference ?? ''), b.credit, b.date, [b.narration, b.counterparty ?? ''].join(' '), b.line), b };
    }),
    receipts.map((r) => ({ ...asMatchable(r.journal.id, r.journal.reference, r.amount, r.journal.postedAt, r.journal.description, r.journal.line), r })),
    config.matching,
  );
  for (const p of bl.pairs) {
    matches.push({ id: `bank_ledger|${p.left.b.id}|${p.right.r.journal.id}`, kind: 'bank_ledger', method: p.method, score: p.score, reference: p.right.r.journal.reference, amount: p.left.b.credit, records: [ref.bank(p.left.b), ref.journal(p.right.r.journal)] });
    if (p.left.b.credit !== p.right.r.amount) {
      raise({
        type: 'amount_mismatch',
        subtype: amountSubtype('bank_vs_ledger', p.right.r.amount, p.left.b.credit),
        severity: 'medium',
        reference: p.right.r.journal.reference,
        date: p.left.b.date,
        amount: Math.abs(p.left.b.credit - p.right.r.amount),
        expected: p.right.r.amount,
        actual: p.left.b.credit,
        variance: p.left.b.credit - p.right.r.amount,
        message: amountMessage(
          `Bank received ${formatNaira(p.left.b.credit)} for ${p.right.r.journal.reference} but the ledger booked ${formatNaira(p.right.r.amount)}.`,
          p.right.r.amount,
          p.left.b.credit,
        ),
        records: [ref.bank(p.left.b), ref.journal(p.right.r.journal)],
      });
    }
  }
  for (const { b } of bl.unmatchedLeft) {
    raise({
      type: 'missing_in_ledger',
      subtype: 'bank_credit_not_booked',
      severity: 'medium',
      reference: b.reference,
      date: b.date,
      amount: b.credit,
      expected: 0,
      actual: b.credit,
      variance: b.credit,
      message: `Bank credit of ${formatNaira(b.credit)} ("${b.narration}") matches no settlement and no ledger entry.`,
      records: [ref.bank(b)],
    });
  }
  for (const { r } of bl.unmatchedRight) {
    raise({
      type: 'missing_in_bank',
      subtype: 'ledger_receipt_not_in_bank',
      severity: 'high',
      reference: r.journal.reference,
      date: r.journal.postedAt,
      amount: r.amount,
      expected: r.amount,
      actual: 0,
      variance: -r.amount,
      message: `Ledger records ${formatNaira(r.amount)} received into ${r.account} for ${r.journal.reference}, but the bank statement has no matching credit.`,
      records: [ref.journal(r.journal)],
    });
  }
  const levyLines = input.bank.filter((b) => b.debit > 0 && (b.narrationKind === 'levy' || isLevyNarration(b.narration)));
  const otherDebits = input.bank.filter((b) => b.debit > 0 && !levyLines.includes(b));
  if (otherDebits.length) warnings.push(`${otherDebits.length} bank debit line(s) were not reconciled; this version reconciles inflows, the ₦50 transfer levy, and processor transfers.`);
  const expectedLevies = levyLines.filter((b) => isExpectedLevy(b.debit));
  if (expectedLevies.length) {
    warnings.push(
      `${expectedLevies.length} electronic money transfer levy debit(s) of ₦50 were recognised. They are the statutory ₦50 on electronic transfers of ₦10,000 and above, not missing payments.`,
    );
  }
  for (const line of levyLines) {
    if (isExpectedLevy(line.debit)) continue;
    warnings.push(
      `Bank line ${line.line} is narrated as a transfer levy or stamp duty but the amount is ${formatNaira(line.debit)}, not ₦50. It was kept in the report so it is not ignored.`,
    );
  }

  // 6. Transfers.
  reconcileTransfers(transfers, intents, config, matches, raise);
  flagBankTransferReversals(input.bank, intents, usedBank, raise);

  const ordered = sortExceptions(exceptions);
  return {
    engineVersion: ENGINE_VERSION,
    asOf: config.asOf,
    config,
    inputs: { processorTransactions: txns.length, processorTransfers: transfers.length, bankLines: input.bank.length, journals: input.journals.length },
    summary: summarize(ordered, matches, { txns: uniqueTxns, bank: input.bank, collections: uniqueCollections.map((c) => c.amount) }),
    matches,
    exceptions: ordered,
    warnings,
    dropped: EMPTY_DROPPED,
  };
}

function flagBankTransferReversals(
  bank: readonly BankLine[],
  intents: readonly JournalIntent[],
  usedBank: ReadonlySet<string>,
  raise: (d: Draft) => void,
) {
  const payouts = intents.filter((i): i is Extract<JournalIntent, { kind: 'payout' }> => i.kind === 'payout' && !i.reversed);
  const credits = bank.filter((b) => b.credit > 0 && !usedBank.has(b.id));
  const claimed = new Set<string>();
  for (const line of credits) {
    const saysReversal = /\b(reversal|reversed|rvsl|refund)\b/i.test(line.narration);
    const uniqueAmount = payouts.filter((payout) => !claimed.has(payout.journal.id) && payout.amount === line.credit).length === 1;
    const chosen = payouts.filter((payout) => {
      if (claimed.has(payout.journal.id) || line.credit !== payout.amount) return false;
      const quoted =
        narrationQuotes(line.narration, payout.journal.reference) ||
        normalizeReference(line.reference) === normalizeReference(payout.journal.reference);
      return quoted || (saysReversal && uniqueAmount);
    });
    if (chosen.length !== 1) continue;
    const payout = chosen[0]!;
    claimed.add(payout.journal.id);
    raise({
      type: 'stuck_transfer',
      subtype: 'transfer_reversal_missing',
      severity: 'high',
      reference: payout.journal.reference,
      date: line.date,
      amount: line.credit,
      expected: 0,
      actual: line.credit,
      variance: line.credit,
      message: `The bank credited ${formatNaira(line.credit)} back for transfer ${payout.journal.reference}, but ledger payout ${payout.journal.id} still shows the money gone.`,
      records: [ref.bank(line), ref.journal(payout.journal)],
    });
  }
}

function reconcileTransfers(
  transfers: readonly ProcessorTransfer[],
  intents: readonly JournalIntent[],
  config: ResolvedConfig,
  matches: MatchResult[],
  raise: (d: Draft) => void,
) {
  const payouts = intents.filter((i): i is Extract<JournalIntent, { kind: 'payout' }> => i.kind === 'payout');
  const payoutByRef = new Map(payouts.map((p) => [normalizeReference(p.journal.reference), p]));
  const seen = new Set<string>();
  const { reviewAfterHours: review, escalateAfterHours: escalate } = config.transfers;

  for (const t of transfers) {
    const key = normalizeReference(t.reference);
    const payout = payoutByRef.get(key);
    if (payout) seen.add(payout.journal.id);
    const ageHours = Math.floor((config.asOf - t.createdAt) / HOUR_MS);
    const records = payout ? [ref.txn(t), ref.journal(payout.journal)] : [ref.txn(t)];

    if (t.status === 'pending' && ageHours >= review) {
      const escalated = ageHours >= escalate;
      raise({
        type: 'stuck_transfer',
        subtype: escalated ? `pending_over_${escalate}h` : `pending_over_${review}h`,
        severity: escalated ? 'high' : 'medium',
        reference: t.reference,
        date: t.createdAt,
        amount: t.amount,
        variance: 0,
        message:
          `Transfer ${t.reference} (${formatNaira(t.amount)}) has been pending for ${ageHours}h, past the ${escalated ? escalate : review}h ` +
          `${escalated ? 'escalation' : 'review'} window. Confirm final status with the processor before retrying, so the recipient is not paid twice.`,
        records,
      });
      continue;
    }

    if (t.status === 'failed' || t.status === 'reversed') {
      if (payout && !payout.reversed && (t.status === 'reversed' || ageHours >= review)) {
        const reversal = t.status === 'reversed';
        const escalated = ageHours >= escalate;
        raise({
          type: 'stuck_transfer',
          subtype: reversal ? 'transfer_reversal_missing' : 'failed_not_reversed_in_ledger',
          severity: escalated || reversal ? 'high' : 'medium',
          reference: t.reference,
          date: t.createdAt,
          amount: t.amount,
          expected: t.amount,
          actual: 0,
          variance: t.amount,
          message: reversal
            ? `Transfer ${t.reference} (${formatNaira(t.amount)}) was reversed by the processor but ledger payout ${payout.journal.id} still shows the money gone.`
            : `Transfer ${t.reference} ${t.status} ${ageHours}h ago but the ledger debit ${payout.journal.id} was never reversed. ` +
              `The customer may be owed ${formatNaira(t.amount)}; reversal windows are configurable (currently ${review}h/${escalate}h).`,
          records,
        });
      } else if (payout) {
        matches.push({ id: `transfer|${t.id}`, kind: 'processor_ledger', method: 'reference', score: 1, reference: t.reference, amount: t.amount, records });
      }
      continue;
    }

    if (t.status === 'success') {
      if (!payout) {
        raise({
          type: 'missing_in_ledger',
          subtype: 'transfer_not_booked',
          severity: 'medium',
          reference: t.reference,
          date: t.createdAt,
          amount: t.amount,
          expected: 0,
          actual: t.amount,
          variance: -t.amount,
          message: `Successful transfer ${t.reference} (${formatNaira(t.amount)}) has no ledger payout entry.`,
          records,
        });
      } else {
        matches.push({ id: `transfer|${t.id}`, kind: 'processor_ledger', method: 'reference', score: 1, reference: t.reference, amount: t.amount, records });
        if (payout.amount !== t.amount) {
          raise({
            type: 'amount_mismatch',
            subtype: amountSubtype('transfer_vs_ledger', payout.amount, t.amount),
            severity: 'medium',
            reference: t.reference,
            date: t.createdAt,
            amount: Math.abs(payout.amount - t.amount),
            expected: payout.amount,
            actual: t.amount,
            variance: payout.amount - t.amount,
            message: amountMessage(
              `Transfer ${t.reference} sent ${formatNaira(t.amount)} but the ledger paid out ${formatNaira(payout.amount)}.`,
              payout.amount,
              t.amount,
            ),
            records,
          });
        }
      }
    }
  }

  for (const p of payouts) {
    if (seen.has(p.journal.id) || p.reversed) continue;
    raise({
      type: 'missing_in_processor',
      subtype: 'payout_not_sent',
      severity: 'high',
      reference: p.journal.reference,
      date: p.journal.postedAt,
      amount: p.amount,
      expected: p.amount,
      actual: 0,
      variance: p.amount,
      message: `Ledger paid out ${formatNaira(p.amount)} for ${p.journal.reference} but the processor has no transfer with that reference.`,
      records: [ref.journal(p.journal)],
    });
  }
}

interface Batch {
  id: string;
  provider: string;
  date: EpochMs;
  net: Kobo;
  txns: ProcessorTransaction[];
}

function buildBatches(txns: readonly ProcessorTransaction[]): Batch[] {
  const map = new Map<string, Batch>();
  for (const t of txns) {
    if (!t.settlementId) continue;
    const date = t.settlementDate ?? t.paidAt;
    const b = map.get(t.settlementId);
    if (b) {
      b.net += t.net;
      b.date = Math.max(b.date, date);
      b.txns.push(t);
    } else map.set(t.settlementId, { id: t.settlementId, provider: t.provider, date, net: t.net, txns: [t] });
  }
  return [...map.values()].sort((a, b) => a.date - b.date || a.id.localeCompare(b.id));
}

function mentions(b: BankLine, provider: string): boolean {
  return b.narration.toUpperCase().includes(provider.toUpperCase());
}

function asMatchable(id: string, reference: string, amount: Kobo, date: EpochMs, text: string, order: number): Matchable {
  return { id, reference, amount, date, text, order };
}

function dedupe<T>(items: readonly T[], key: (t: T) => string, onDuplicate: (first: T, dup: T) => void): T[] {
  const firsts = new Map<string, T>();
  const out: T[] = [];
  for (const item of items) {
    const k = key(item);
    const first = k ? firsts.get(k) : undefined;
    if (first) onDuplicate(first, item);
    else {
      if (k) firsts.set(k, item);
      out.push(item);
    }
  }
  return out;
}

const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

function sortExceptions(list: ReconException[]): ReconException[] {
  return [...list].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      EXCEPTION_TYPES.indexOf(a.type) - EXCEPTION_TYPES.indexOf(b.type) ||
      (a.date ?? 0) - (b.date ?? 0) ||
      a.id.localeCompare(b.id),
  );
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
