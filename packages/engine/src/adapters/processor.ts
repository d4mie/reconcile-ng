/**
 * Processor exports: Paystack, Flutterwave and Monnify-style layouts.
 *
 * The header spellings below are the ones these dashboards and APIs
 * commonly use; exact export layouts change, so every field accepts
 * several aliases and any unknown layout can be mapped by hand.
 */
import { parseKobo, parseNaira, type Kobo } from '../money';
import { parseDate } from '../dates';
import type { CardScope, ProcessorRecord, ProcessorTransaction, ProcessorTransfer, Provider, TxnStatus } from '../types';
import { autoMap, lineOf, readTable, rowReader, type ColumnMapping, type FieldAliases, type ParseIssue, type Table } from './table';

export type ProcessorField =
  | 'reference' | 'amount' | 'fee' | 'net' | 'status' | 'channel' | 'scope' | 'date'
  | 'settlementId' | 'settlementDate' | 'customer' | 'description' | 'currency'
  | 'type' | 'recipient' | 'transferCode' | 'updatedAt' | 'reason';

export const PROCESSOR_ALIASES: FieldAliases<ProcessorField> = {
  reference: ['reference', 'transaction reference', 'tx_ref', 'txref', 'merchant reference', 'payment reference', 'transfer reference'],
  amount: ['amount', 'amount paid', 'transaction amount', 'charged amount', 'amount (kobo)', 'amount_kobo'],
  fee: ['fees', 'fee', 'app fee', 'app_fee', 'transaction fee', 'merchant fee', 'fees (kobo)', 'fee_kobo'],
  net: ['settlement amount', 'amount settled', 'amount payable', 'net amount', 'amount_settled', 'net'],
  status: ['status', 'payment status', 'transaction status'],
  channel: ['channel', 'payment method', 'payment type', 'payment_type', 'payment channel'],
  scope: ['scope', 'card scope', 'card origin', 'domestic/international'],
  date: ['paid at', 'paid_at', 'transaction date', 'created at', 'created_at', 'date', 'payment date', 'completed on', 'createdat'],
  settlementId: ['settlement', 'settlement id', 'settlement reference', 'settlement_id', 'settlement batch'],
  settlementDate: ['settled at', 'settlement date', 'settled on', 'settled_at'],
  customer: ['customer email', 'customer', 'email', 'customer_email', 'customer name'],
  description: ['description', 'narration', 'metadata', 'payment description', 'note'],
  currency: ['currency'],
  type: ['type', 'transaction type', 'record type'],
  recipient: ['recipient', 'recipient name', 'beneficiary', 'account name', 'recipient account'],
  transferCode: ['transfer code', 'transfer_code', 'transfer id'],
  updatedAt: ['updated at', 'updated_at', 'last updated'],
  reason: ['reason', 'transfer reason', 'failure reason', 'remark'],
};

const PROVIDER_SIGNATURES: { provider: Provider; headers: string[] }[] = [
  { provider: 'flutterwave', headers: ['tx_ref', 'flw_ref', 'app fee', 'app_fee', 'payment_type'] },
  { provider: 'monnify', headers: ['amount payable', 'payment reference', 'completed on', 'settlement reference'] },
  { provider: 'paystack', headers: ['paid at', 'transfer code', 'fees', 'settlement', 'settled at'] },
];

export function detectProvider(headers: readonly string[], filename?: string): Provider {
  const f = (filename ?? '').toLowerCase();
  for (const p of ['paystack', 'flutterwave', 'monnify'] as const) if (f.includes(p)) return p;
  if (f.includes('moniepoint')) return 'monnify';
  const norm = new Set(headers.map((h) => h.toLowerCase().trim()));
  let best: Provider = 'generic';
  let bestScore = 0;
  for (const sig of PROVIDER_SIGNATURES) {
    const score = sig.headers.filter((h) => norm.has(h)).length;
    if (score > bestScore) {
      best = sig.provider;
      bestScore = score;
    }
  }
  return best;
}

export function normalizeStatus(raw: string | null): TxnStatus {
  const s = (raw ?? '').toLowerCase().trim();
  if (['success', 'successful', 'paid', 'completed', 'complete', 'approved', 'settled'].includes(s)) return 'success';
  if (['failed', 'failure', 'declined', 'error', 'cancelled', 'canceled'].includes(s)) return 'failed';
  if (['reversed', 'refunded', 'reversal'].includes(s)) return 'reversed';
  if (['abandoned', 'expired'].includes(s)) return 'abandoned';
  return 'pending';
}

export interface ProcessorParseOptions {
  provider?: Provider;
  filename?: string;
  /** Dashboard exports are usually Naira; API dumps are kobo. Auto-detected from headers. */
  amountUnit?: 'naira' | 'kobo';
  mapping?: ColumnMapping<ProcessorField>;
  /** Prefix for record ids so several processor files can be combined. */
  idPrefix?: string;
}

export interface ProcessorParseResult {
  provider: Provider;
  records: ProcessorRecord[];
  issues: ParseIssue[];
  mapping: ColumnMapping<ProcessorField>;
  table: Table;
}

const REQUIRED: ProcessorField[] = ['reference', 'amount', 'status', 'date'];

export function parseProcessorCsv(text: string, opts: ProcessorParseOptions = {}): ProcessorParseResult {
  const table = readTable(text, PROCESSOR_ALIASES);
  const mapping = { ...autoMap(table.headers, PROCESSOR_ALIASES), ...opts.mapping };
  const provider = opts.provider ?? detectProvider(table.headers, opts.filename);
  const issues: ParseIssue[] = [];
  const missing = REQUIRED.filter((f) => !mapping[f]);
  if (missing.length) {
    issues.push({ line: null, message: `Processor file is missing required columns: ${missing.join(', ')}` });
    return { provider, records: [], issues, mapping, table };
  }

  const read = rowReader(table.headers, mapping);
  const kobo = opts.amountUnit === 'kobo' || (opts.amountUnit === undefined && /kobo/i.test(mapping.amount ?? ''));
  const money = (v: string | null): Kobo | null => (kobo ? parseKobo(v) : parseNaira(v));
  const isTransferFile = read.has('transferCode') || read.has('recipient');
  const prefix = opts.idPrefix ?? 'P';
  const records: ProcessorRecord[] = [];

  table.rows.forEach((row, i) => {
    const line = lineOf(table, i);
    try {
      const currency = read.get(row, 'currency');
      if (currency && currency.toUpperCase() !== 'NGN') {
        issues.push({ line, message: `Skipped non-NGN row (${currency})` });
        return;
      }
      const reference = read.get(row, 'reference') ?? '';
      const amount = money(read.get(row, 'amount'));
      if (!reference || amount === null) throw new Error('reference and amount are required');
      const status = normalizeStatus(read.get(row, 'status'));
      const date = parseDate(read.get(row, 'date') ?? '');
      let fee = money(read.get(row, 'fee'));
      const typeCell = (read.get(row, 'type') ?? '').toLowerCase();
      const id = `${prefix}${line}`;

      if (isTransferFile || typeCell.includes('transfer') || typeCell.includes('payout')) {
        const updated = read.get(row, 'updatedAt');
        const transfer: ProcessorTransfer = {
          id,
          kind: 'transfer',
          provider,
          reference,
          amount: Math.abs(amount),
          fee,
          status,
          recipient: read.get(row, 'recipient'),
          createdAt: date,
          updatedAt: updated ? parseDate(updated) : null,
          reason: read.get(row, 'reason'),
          line,
        };
        records.push(transfer);
        return;
      }

      const netCell = money(read.get(row, 'net'));
      if (fee === null && netCell !== null) fee = amount - netCell;
      const settlementDate = read.get(row, 'settlementDate');
      const scopeCell = (read.get(row, 'scope') ?? '').toLowerCase();
      const scope: CardScope = scopeCell.startsWith('int') || scopeCell === 'foreign' ? 'international' : 'local';
      const txn: ProcessorTransaction = {
        id,
        kind: 'collection',
        provider,
        reference,
        amount,
        fee,
        net: netCell ?? amount - (fee ?? 0),
        status,
        channel: (read.get(row, 'channel') ?? 'unknown').toLowerCase(),
        scope,
        paidAt: date,
        settlementId: read.get(row, 'settlementId'),
        settlementDate: settlementDate ? parseDate(settlementDate) : null,
        customer: read.get(row, 'customer'),
        description: read.get(row, 'description'),
        line,
      };
      records.push(txn);
    } catch (e) {
      issues.push({ line, message: `Processor row skipped: ${(e as Error).message}` });
    }
  });

  return { provider, records, issues, mapping, table };
}
