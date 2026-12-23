/**
 * Bank statement CSVs. Nigerian banks export similar columns under
 * different names (Remarks vs Narration, Lodgements vs Credits), often
 * with account details above the header row. Presets recognise common
 * layouts; anything else goes through an explicit column mapping.
 */
import { parseNaira } from '../money';
import { parseDate } from '../dates';
import { BANK_IMPORTERS, describeExpected, matchImporter } from '../importers/registry';
import type { LayoutImporter } from '../importers/types';
import { extractNarration } from '../quirks/narration';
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
 * Layout presets. Real bank CSV schemas are not published; each id comes
 * from packages/engine/src/importers/banks and is unverified. `generic`
 * is the signed-amount fallback, not a bank.
 */
export const BANK_PRESETS: BankPreset[] = [
  ...BANK_IMPORTERS.map((importer) => ({
    id: importer.id,
    label: `${importer.label}-style (${importer.expectedColumns.join(', ')})`,
    signature: [...importer.signature],
  })),
  { id: 'generic', label: 'Generic (Date, Description, Amount with DR/CR)', signature: ['date', 'description', 'amount'] },
];

export interface BankLayoutDetection {
  preset: BankPreset | null;
  importer: LayoutImporter | null;
  mapping: ColumnMapping<BankField>;
  missing: string[];
  ok: boolean;
  /** Names the columns a recognised bank file would have. */
  expected: string;
}

const EXTRA_ALIASES: Partial<FieldAliases<BankField>> = { date: ['date posted'] };

function allAliases(): FieldAliases<BankField> {
  const merged = { ...BANK_ALIASES };
  for (const [k, v] of Object.entries(EXTRA_ALIASES) as [BankField, string[]][]) merged[k] = [...merged[k], ...v];
  return merged;
}

export function missingBankFields(mapping: ColumnMapping<BankField>, side: 'in' | 'out' = 'in'): string[] {
  const missing: string[] = [];
  if (!mapping.date) missing.push('date');
  if (!mapping.narration) missing.push('narration');
  if (side === 'out') {
    if (!mapping.debit && !mapping.amount) missing.push('debit (or amount)');
  } else if (!mapping.credit && !mapping.amount) {
    missing.push('credit (or amount)');
  }
  return missing;
}

export function detectBankLayout(headers: readonly string[], mapping?: ColumnMapping<BankField>, side: 'in' | 'out' = 'in'): BankLayoutDetection {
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
  const importer = matchImporter(headers, BANK_IMPORTERS);
  const m = { ...autoMap(headers, allAliases()), ...mapping };
  const missing = missingBankFields(m, side);
  return { preset, importer, mapping: m, missing, ok: missing.length === 0, expected: describeExpected(BANK_IMPORTERS) };
}

export interface BankParseOptions {
  mapping?: ColumnMapping<BankField>;
  bankName?: string;
  dayFirst?: boolean;
  /** Money-in needs a credit column. Staff spending needs a debit column. */
  side?: 'in' | 'out';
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
  if (text.trim() === '') {
    const table = readTable('');
    const layout = detectBankLayout(table.headers, opts.mapping, opts.side);
    return { layout: { ...layout, ok: false }, lines: [], issues: [{ line: null, message: 'This file is empty. Nothing was imported.' }], table };
  }
  const table = readBankTable(text);
  const layout = detectBankLayout(table.headers, opts.mapping, opts.side);
  const issues: ParseIssue[] = [];
  if (!layout.ok) {
    const found = table.headers.filter((h) => h.trim() !== '').join(', ') || '(none)';
    issues.push({
      line: null,
      message:
        opts.side === 'out'
          ? `Bank statement needs column mapping for: ${layout.missing.join(', ')}. Found columns: ${found}. Staff spending needs a date, a narration and a debit (money out) column.`
          : `Bank statement needs column mapping for: ${layout.missing.join(', ')}. Found columns: ${found}. Expected one of: ${layout.expected}`,
    });
    return { layout, lines: [], issues, table };
  }
  if (table.rows.length === 0) {
    issues.push({ line: null, message: 'This file is empty. Nothing was imported.' });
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
      if (credit === 0 && debit === 0) {
        issues.push({ line, message: 'Left out this row because the amount was zero. It was not treated as a transaction.' });
        return;
      }
      const vd = read.get(row, 'valueDate');
      const narration = read.get(row, 'narration') ?? '';
      const parts = extractNarration(narration);
      lines.push({
        id: `B${line}`,
        bank,
        date,
        valueDate: vd ? parseDate(vd, { dayFirst: opts.dayFirst }) : null,
        narration,
        reference: read.get(row, 'reference'),
        credit,
        debit,
        balance: parseNaira(read.get(row, 'balance')),
        narrationRefs: parts.references,
        counterparty: parts.names[0] ?? null,
        narrationKind: parts.kind,
        line,
      });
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
  if (lines.length === 0 && !issues.some((issue) => issue.line === null)) {
    issues.unshift({ line: null, message: 'No money rows could be read from this statement.' });
  }
  return { layout, lines, issues, table };
}
