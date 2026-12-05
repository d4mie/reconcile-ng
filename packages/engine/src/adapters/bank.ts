/**
 * Bank statement CSVs. Nigerian banks export similar columns under
 * different names (Remarks vs Narration, Lodgements vs Credits), often
 * with account details above the header row. Presets recognise common
 * layouts; anything else goes through an explicit column mapping.
 */
import { parseNaira } from '../money';
import { parseDate } from '../dates';
import type { BankLine } from '../types';
import { autoMap, lineOf, normalizeHeader, readTable, rowReader, type ColumnMapping, type FieldAliases, type ParseIssue, type Table } from './table';

export type BankField = 'date' | 'valueDate' | 'narration' | 'reference' | 'credit' | 'debit' | 'amount' | 'drcr' | 'balance';

export const BANK_ALIASES: FieldAliases<BankField> = {
  date: ['trans date', 'transaction date', 'trans. date', 'txn date', 'date', 'posted date', 'tran date', 'booking date', 'entry date'],
  valueDate: ['value date', 'value. date', 'val date'],
  narration: ['narration', 'remarks', 'description', 'details', 'transaction details', 'particulars', 'transaction description', 'narrative'],
  reference: ['reference', 'ref', 'reference no', 'ref no', 'reference number', 'transaction ref', 'cheque no', 'chq no', 'document no'],
  credit: ['credit', 'credits', 'credit amount', 'lodgements', 'lodgement', 'deposits', 'deposit', 'money in', 'cr', 'credit(ngn)', 'credit (ngn)'],
  debit: ['debit', 'debits', 'debit amount', 'withdrawals', 'withdrawal', 'money out', 'dr', 'debit(ngn)', 'debit (ngn)'],
  amount: ['amount', 'transaction amount'],
  drcr: ['dr/cr', 'cr/dr', 'type', 'transaction type', 'debit/credit'],
  balance: ['balance', 'running balance', 'closing balance', 'available balance', 'balance(ngn)', 'balance (ngn)'],
};

export interface BankPreset {
  id: string;
  label: string;
  /** Headers whose presence identifies the layout. */
  signature: string[];
}

/**
 * Layout presets observed across common Nigerian bank exports. Treat
 * them as hints: banks change formats, and the column-mapping step is
 * the fallback when a statement does not match.
 */
export const BANK_PRESETS: BankPreset[] = [
  { id: 'gtbank', label: 'GTBank-style (Trans. Date, Value Date, Reference, Debits, Credits, Balance, Remarks)', signature: ['transdate', 'valuedate', 'debits', 'credits', 'remarks'] },
  { id: 'access', label: 'Access-style (Posted Date, Value Date, Description, Debit, Credit, Balance)', signature: ['posteddate', 'valuedate', 'description', 'debit', 'credit'] },
  { id: 'zenith', label: 'Zenith-style (Date Posted, Description, Debit, Credit, Value Date, Balance)', signature: ['dateposted', 'description', 'debit', 'credit', 'balance'] },
  { id: 'firstbank', label: 'FirstBank-style (Trans Date, Reference, Narration, Value Date, Withdrawals, Lodgements, Balance)', signature: ['transdate', 'narration', 'withdrawals', 'lodgements'] },
  { id: 'uba', label: 'UBA-style (Tran Date, Value Date, Narration, Chq No, Debit, Credit, Balance)', signature: ['trandate', 'narration', 'chqno', 'debit', 'credit'] },
  { id: 'generic', label: 'Generic (Date, Description, Amount with DR/CR)', signature: ['date', 'description', 'amount'] },
];

export interface BankLayoutDetection {
  preset: BankPreset | null;
  mapping: ColumnMapping<BankField>;
  missing: string[];
  ok: boolean;
}

const EXTRA_ALIASES: Partial<FieldAliases<BankField>> = { date: ['date posted'] };

function allAliases(): FieldAliases<BankField> {
  const merged = { ...BANK_ALIASES };
  for (const [k, v] of Object.entries(EXTRA_ALIASES) as [BankField, string[]][]) merged[k] = [...merged[k], ...v];
  return merged;
}

export function missingBankFields(mapping: ColumnMapping<BankField>): string[] {
  const missing: string[] = [];
  if (!mapping.date) missing.push('date');
  if (!mapping.narration) missing.push('narration');
  if (!mapping.credit && !mapping.amount) missing.push('credit (or amount)');
  return missing;
}

export function detectBankLayout(headers: readonly string[], mapping?: ColumnMapping<BankField>): BankLayoutDetection {
  const norm = new Set(headers.map(normalizeHeader));
  let preset: BankPreset | null = null;
  let bestScore = 0;
  for (const p of BANK_PRESETS) {
    const hits = p.signature.filter((s) => norm.has(s)).length;
    const score = hits / p.signature.length;
    if (score > bestScore && score >= 0.75) {
      preset = p;
      bestScore = score;
    }
  }
  const m = { ...autoMap(headers, allAliases()), ...mapping };
  const missing = missingBankFields(m);
  return { preset, mapping: m, missing, ok: missing.length === 0 };
}

export interface BankParseOptions {
  mapping?: ColumnMapping<BankField>;
  bankName?: string;
  dayFirst?: boolean;
}

export interface BankParseResult {
  layout: BankLayoutDetection;
  lines: BankLine[];
  issues: ParseIssue[];
  table: Table;
}

export function readBankTable(text: string): Table {
  return readTable(text, allAliases());
}

export function parseBankCsv(text: string, opts: BankParseOptions = {}): BankParseResult {
  const table = readBankTable(text);
  const layout = detectBankLayout(table.headers, opts.mapping);
  const issues: ParseIssue[] = [];
  if (!layout.ok) {
    issues.push({ line: null, message: `Bank statement needs column mapping for: ${layout.missing.join(', ')}` });
    return { layout, lines: [], issues, table };
  }
  const read = rowReader(table.headers, layout.mapping);
  const bank = opts.bankName ?? layout.preset?.id ?? 'bank';
  const lines: BankLine[] = [];

  table.rows.forEach((row, i) => {
    const line = lineOf(table, i);
    const rawDate = read.get(row, 'date');
    const hasMoney = ['credit', 'debit', 'amount'].some((f) => read.get(row, f as BankField) !== null);
    if (!rawDate || !hasMoney) return; // opening/closing balance and footer rows
    try {
      const date = parseDate(rawDate, { dayFirst: opts.dayFirst });
      let credit = 0;
      let debit = 0;
      if (read.has('credit') || read.has('debit')) {
        credit = Math.abs(parseNaira(read.get(row, 'credit')) ?? 0);
        debit = Math.abs(parseNaira(read.get(row, 'debit')) ?? 0);
      } else {
        const amount = parseNaira(read.get(row, 'amount')) ?? 0;
        const drcr = (read.get(row, 'drcr') ?? '').toUpperCase();
        const isDebit = drcr.startsWith('D') || (drcr === '' && amount < 0);
        if (isDebit) debit = Math.abs(amount);
        else credit = Math.abs(amount);
      }
      if (credit === 0 && debit === 0) return;
      const vd = read.get(row, 'valueDate');
      lines.push({
        id: `B${line}`,
        bank,
        date,
        valueDate: vd ? parseDate(vd, { dayFirst: opts.dayFirst }) : null,
        narration: read.get(row, 'narration') ?? '',
        reference: read.get(row, 'reference'),
        credit,
        debit,
        balance: parseNaira(read.get(row, 'balance')),
        line,
      });
    } catch (e) {
      issues.push({ line, message: `Bank row skipped: ${(e as Error).message}` });
    }
  });
  return { layout, lines, issues, table };
}
