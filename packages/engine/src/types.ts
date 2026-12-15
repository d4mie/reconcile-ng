import type { Kobo } from './money';
import type { EpochMs } from './dates';
import type { FindingLink } from './findings/map';

export type Provider = 'paystack' | 'flutterwave' | 'monnify' | 'squad' | 'opay' | 'moniepoint' | 'generic';
export type TxnStatus = 'success' | 'failed' | 'pending' | 'reversed' | 'abandoned';
export type CardScope = 'local' | 'international';

/** One customer payment as reported by the processor. Gross amount; net = amount - fee. */
export interface ProcessorTransaction {
  id: string;
  kind: 'collection';
  provider: Provider;
  reference: string;
  amount: Kobo;
  fee: Kobo | null;
  net: Kobo;
  status: TxnStatus;
  channel: string;
  scope: CardScope;
  paidAt: EpochMs;
  settlementId: string | null;
  settlementDate: EpochMs | null;
  customer: string | null;
  description: string | null;
  /** VAT charged on the fee, when the export has its own VAT column. */
  vat?: Kobo | null;
  line: number;
}

/** A payout/transfer initiated through the processor (money leaving). */
export interface ProcessorTransfer {
  id: string;
  kind: 'transfer';
  provider: Provider;
  reference: string;
  amount: Kobo;
  fee: Kobo | null;
  status: TxnStatus;
  recipient: string | null;
  createdAt: EpochMs;
  updatedAt: EpochMs | null;
  reason: string | null;
  line: number;
}

export type ProcessorRecord = ProcessorTransaction | ProcessorTransfer;

export interface BankLine {
  id: string;
  bank: string;
  date: EpochMs;
  valueDate: EpochMs | null;
  narration: string;
  reference: string | null;
  credit: Kobo;
  debit: Kobo;
  balance: Kobo | null;
  /** References pulled out of the narration. */
  narrationRefs?: string[];
  /** Name pulled out of the narration, when there is one. */
  counterparty?: string | null;
  narrationKind?: 'nip' | 'pos' | 'levy' | 'transfer' | 'other';
  line: number;
}

export type SourceKind = 'processor' | 'bank' | 'ledger';

export interface RecordRef {
  source: SourceKind;
  id: string;
  reference: string | null;
  line: number | null;
}

export type ExceptionType =
  | 'missing_in_ledger'
  | 'missing_in_processor'
  | 'missing_in_bank'
  | 'duplicate'
  | 'fee_mismatch'
  | 'amount_mismatch'
  | 'partial_settlement'
  | 'stuck_transfer';

export const EXCEPTION_TYPES: readonly ExceptionType[] = [
  'missing_in_ledger',
  'missing_in_processor',
  'missing_in_bank',
  'duplicate',
  'fee_mismatch',
  'amount_mismatch',
  'partial_settlement',
  'stuck_transfer',
];

export const EXCEPTION_LABELS: Record<ExceptionType, string> = {
  missing_in_ledger: 'Missing in ledger',
  missing_in_processor: 'Missing in processor',
  missing_in_bank: 'Missing in bank',
  duplicate: 'Duplicate',
  fee_mismatch: 'Fee mismatch',
  amount_mismatch: 'Amount mismatch',
  partial_settlement: 'Partial settlement',
  stuck_transfer: 'Stuck or failed transfer',
};

export type Severity = 'low' | 'medium' | 'high';

export interface ReconException {
  /** Deterministic id so the same input always yields the same exception ids. */
  id: string;
  type: ExceptionType;
  /** Finer classification, e.g. double_settlement, pending_over_48h. */
  subtype: string | null;
  severity: Severity;
  reference: string | null;
  date: EpochMs | null;
  /** The amount involved (always >= 0). */
  amount: Kobo;
  expected: Kobo | null;
  actual: Kobo | null;
  /**
   * Signed effect on cash compared with what the other side says should
   * have happened: actual - expected. Negative = money short.
   */
  variance: Kobo;
  message: string;
  records: RecordRef[];
  /** Which torture-chamber scenario would have caught this before launch. */
  finding: FindingLink;
}

export type MatchMethod = 'reference' | 'fuzzy' | 'settlement_reference' | 'settlement_amount';

export interface MatchResult {
  id: string;
  kind: 'processor_ledger' | 'settlement_bank' | 'bank_ledger';
  method: MatchMethod;
  /** 1 for exact reference matches, 0..1 for fuzzy matches. */
  score: number;
  reference: string | null;
  amount: Kobo;
  records: RecordRef[];
}
