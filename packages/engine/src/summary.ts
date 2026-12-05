import { type Kobo } from './money';
import type { BankLine, ExceptionType, MatchResult, ProcessorTransaction, ReconException } from './types';
import { EXCEPTION_TYPES } from './types';

export interface BucketTotal {
  count: number;
  /** Sum of the amounts involved. */
  amount: Kobo;
  /** Sum of signed variances (cash minus books/expected). */
  variance: Kobo;
}

export interface ReportSummary {
  matched: { processorLedger: number; settlementBank: number; bankLedger: number; fuzzy: number; total: number };
  exceptions: Record<ExceptionType, BucketTotal>;
  exceptionCount: number;
  /** Sum of every exception's variance. Negative means money is missing. */
  netVariance: Kobo;
  totals: {
    processorGross: Kobo;
    processorFees: Kobo;
    processorNet: Kobo;
    bankCredits: Kobo;
    ledgerCollections: Kobo;
  };
}

export function summarize(
  exceptions: readonly ReconException[],
  matches: readonly MatchResult[],
  data: { txns: readonly ProcessorTransaction[]; bank: readonly BankLine[]; collections: readonly Kobo[] },
): ReportSummary {
  const buckets = Object.fromEntries(EXCEPTION_TYPES.map((t) => [t, { count: 0, amount: 0, variance: 0 }])) as Record<ExceptionType, BucketTotal>;
  let netVariance = 0;
  for (const e of exceptions) {
    const b = buckets[e.type];
    b.count++;
    b.amount += e.amount;
    b.variance += e.variance;
    netVariance += e.variance;
  }
  const count = (k: MatchResult['kind']) => matches.filter((m) => m.kind === k).length;
  return {
    matched: {
      processorLedger: count('processor_ledger'),
      settlementBank: count('settlement_bank'),
      bankLedger: count('bank_ledger'),
      fuzzy: matches.filter((m) => m.method === 'fuzzy').length,
      total: matches.length,
    },
    exceptions: buckets,
    exceptionCount: exceptions.length,
    netVariance,
    totals: {
      processorGross: data.txns.reduce((s, t) => s + t.amount, 0),
      processorFees: data.txns.reduce((s, t) => s + (t.fee ?? 0), 0),
      processorNet: data.txns.reduce((s, t) => s + t.net, 0),
      bankCredits: data.bank.reduce((s, b) => s + b.credit, 0),
      ledgerCollections: data.collections.reduce((s, a) => s + a, 0),
    },
  };
}
