/**
 * Processor exports: Paystack, Flutterwave and Monnify-style layouts.
 *
 * The header spellings below are the ones these dashboards and APIs
 * commonly use; exact export layouts change, so every field accepts
 * several aliases and any unknown layout can be mapped by hand.
 */
import { parseKobo, parseNaira, type Kobo } from '../money';
import { parseDate } from '../dates';
import { describeExpected, importerAliases, matchImporter, PROCESSOR_IMPORTERS } from '../importers/registry';
import type { LayoutImporter } from '../importers/types';
import type { CardScope, ProcessorRecord, ProcessorTransaction, ProcessorTransfer, Provider, TxnStatus } from '../types';
import { autoMap, lineOf, readTable, rowReader, type ColumnMapping, type FieldAliases, type ParseIssue, type Table } from './table';

export type ProcessorField =
  | 'reference' | 'amount' | 'fee' | 'net' | 'status' | 'channel' | 'scope' | 'date'
  | 'settlementId' | 'settlementDate' | 'customer' | 'description' | 'currency'
  | 'type' | 'recipient' | 'transferCode' | 'updatedAt' | 'reason' | 'vat';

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
  vat: ['value added tax', 'vat', 'vat amount'],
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
  // moniepoint before any shorter token that could sit inside it. None do today.
  for (const p of ['moniepoint', 'paystack', 'flutterwave', 'monnify', 'squad', 'opay'] as const) if (f.includes(p)) return p;
  const fromLayout = matchImporter(headers, PROCESSOR_IMPORTERS);
  if (fromLayout) return fromLayout.id as Provider;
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
  /** Set when a registered layout matched the header. Null when the file is only aliases. */
  importer: LayoutImporter | null;
  records: ProcessorRecord[];
  issues: ParseIssue[];
  mapping: ColumnMapping<ProcessorField>;
  table: Table;
}

const REQUIRED: ProcessorField[] = ['reference', 'amount', 'status', 'date'];

function readMoney(raw: string | null, kobo: boolean): Kobo | null {
  if (raw === null) return null;
  if (kobo && /\d\.\d/.test(raw)) {
    throw new Error(`amount "${raw}" has a decimal point but this column is in kobo. It was left out so it is not read as 100 times too much`);
  }
  if (!kobo && /\bkobo\b/i.test(raw)) return parseKobo(raw.replace(/kobo/gi, ''));
  return kobo ? parseKobo(raw) : parseNaira(raw);
}

export function parseProcessorCsv(text: string, opts: ProcessorParseOptions = {}): ProcessorParseResult {
  if (text.trim() === '') {
    const table = readTable('');
    return {
      provider: opts.provider ?? 'generic',
      importer: null,
      records: [],
      issues: [{ line: null, message: 'This file is empty. Nothing was imported.' }],
      mapping: {},
      table,
    };
  }
  const aliases = importerAliases(PROCESSOR_IMPORTERS, PROCESSOR_ALIASES);
  const table = readTable(text, aliases);
  const mapping = { ...autoMap(table.headers, aliases), ...opts.mapping };
  const importer = matchImporter(table.headers, PROCESSOR_IMPORTERS);
  const provider = opts.provider ?? detectProvider(table.headers, opts.filename);
  const issues: ParseIssue[] = [];
  const missing = REQUIRED.filter((f) => !mapping[f]);
  if (missing.length) {
    const found = table.headers.filter((h) => h.trim() !== '').join(', ') || '(none)';
    issues.push({
      line: null,
      message: `Processor file is missing required columns: ${missing.join(', ')}. Found columns: ${found}. Expected one of: ${describeExpected(PROCESSOR_IMPORTERS)}`,
    });
    return { provider, importer, records: [], issues, mapping, table };
  }
  if (table.rows.length === 0) {
    issues.push({ line: null, message: 'This file has no usable rows. Nothing was imported.' });
    return { provider, importer, records: [], issues, mapping, table };
  }

  const read = rowReader(table.headers, mapping);
  const kobo = opts.amountUnit === 'kobo' || (opts.amountUnit === undefined && /kobo/i.test(mapping.amount ?? ''));
  const money = (v: string | null): Kobo | null => readMoney(v, kobo);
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
        vat: money(read.get(row, 'vat')),
        line,
      };
      records.push(txn);
    } catch (e) {
      issues.push({ line, message: `Left out this row (it could not be read): ${(e as Error).message}` });
    }
  });

  if (table.omittedShort > 0) {
    issues.push({
      line: null,
      message: `Left out ${table.omittedShort} row(s) that did not have enough columns to be a transaction. They could not be read.`,
    });
  }
  if (records.length === 0 && !issues.some((issue) => issue.line === null)) {
    issues.unshift({ line: null, message: 'This file has no usable rows. Nothing was imported.' });
  }

  return { provider, importer, records, issues, mapping, table };
}
