/**
 * Staff expense / claims CSVs. A small business usually keeps this as a
 * spreadsheet: date, staff name, amount, what it was for, and whether a
 * receipt was attached.
 */
import { parseDate } from '../dates';
import { parseNaira, type Kobo } from '../money';
import { autoMap, lineOf, readTable, rowReader, type ColumnMapping, type FieldAliases, type ParseIssue, type Table } from './table';

export type ClaimField = 'date' | 'staff' | 'amount' | 'description' | 'receipt' | 'reference';

export const CLAIM_ALIASES: FieldAliases<ClaimField> = {
  date: ['date', 'claim date', 'expense date', 'txn date', 'transaction date', 'spent on', 'paid at'],
  staff: ['staff', 'staff name', 'employee', 'employee name', 'claimant', 'name', 'person'],
  amount: ['amount', 'claim amount', 'expense amount', 'total', 'naira'],
  description: ['description', 'details', 'narration', 'purpose', 'memo', 'what for', 'item'],
  receipt: ['receipt', 'has receipt', 'receipt attached', 'receipt no', 'receipt number', 'receipt file'],
  reference: ['reference', 'claim id', 'claim ref', 'expense id', 'ref', 'claim reference'],
};

export interface StaffClaim {
  id: string;
  staff: string;
  date: number;
  amount: Kobo;
  description: string;
  reference: string | null;
  /** True when a receipt is present, false when the cell is empty or says no. Null when the file has no receipt column. */
  receipt: boolean | null;
  line: number;
}

export interface ClaimParseResult {
  claims: StaffClaim[];
  issues: ParseIssue[];
  table: Table;
  mapping: ColumnMapping<ClaimField>;
  missing: ClaimField[];
  hasReceiptColumn: boolean;
}

const REQUIRED: ClaimField[] = ['date', 'staff', 'amount'];

const NO_RECEIPT = new Set(['no', 'n', 'false', '0', 'missing', 'none', '-', 'nil', 'n/a', 'na']);

export function missingClaimFields(mapping: ColumnMapping<ClaimField>): ClaimField[] {
  return REQUIRED.filter((field) => !mapping[field]);
}

export function parseReceipt(value: string | null): boolean {
  if (value === null) return false;
  return !NO_RECEIPT.has(value.trim().toLowerCase());
}

export function parseClaimsCsv(text: string, opts: { mapping?: ColumnMapping<ClaimField> } = {}): ClaimParseResult {
  if (text.trim() === '') {
    const table = readTable('');
    return {
      claims: [],
      issues: [{ line: null, message: 'This file is empty. Nothing was imported.' }],
      table,
      mapping: {},
      missing: [...REQUIRED],
      hasReceiptColumn: false,
    };
  }

  const table = readTable(text, CLAIM_ALIASES);
  const mapping = { ...autoMap(table.headers, CLAIM_ALIASES), ...opts.mapping };
  const missing = missingClaimFields(mapping);
  const issues: ParseIssue[] = [];
  if (missing.length > 0) {
    const found = table.headers.filter((h) => h.trim() !== '').join(', ') || '(none)';
    issues.push({
      line: null,
      message: `Staff claims file needs columns: ${missing.join(', ')}. Found columns: ${found}. Expected Date, Staff, Amount, and optionally Description, Receipt and Reference.`,
    });
    return { claims: [], issues, table, mapping, missing, hasReceiptColumn: Boolean(mapping.receipt) };
  }
  if (table.rows.length === 0) {
    issues.push({ line: null, message: 'This file is empty. Nothing was imported.' });
    return { claims: [], issues, table, mapping, missing, hasReceiptColumn: Boolean(mapping.receipt) };
  }

  const read = rowReader(table.headers, mapping);
  const hasReceiptColumn = read.has('receipt');
  const claims: StaffClaim[] = [];

  table.rows.forEach((row, i) => {
    const line = lineOf(table, i);
    try {
      const staff = read.get(row, 'staff');
      if (!staff) throw new Error('staff name is required');
      const rawDate = read.get(row, 'date');
      if (!rawDate) throw new Error('date is required');
      const amount = parseNaira(read.get(row, 'amount'));
      if (amount === null) throw new Error('amount is required');
      if (amount <= 0) throw new Error('amount must be greater than zero');
      claims.push({
        id: `C${line}`,
        staff,
        date: parseDate(rawDate),
        amount,
        description: read.get(row, 'description') ?? '',
        reference: read.get(row, 'reference'),
        receipt: hasReceiptColumn ? parseReceipt(read.get(row, 'receipt')) : null,
        line,
      });
    } catch (e) {
      issues.push({ line, message: `Left out this row (it could not be read): ${(e as Error).message}` });
    }
  });

  if (table.omittedShort > 0) {
    issues.push({
      line: null,
      message: `Left out ${table.omittedShort} row(s) that did not have enough columns to be a claim. They could not be read.`,
    });
  }
  if (claims.length === 0 && !issues.some((issue) => issue.line === null)) {
    issues.unshift({ line: null, message: 'No claims could be read from this file.' });
  }
  return { claims, issues, table, mapping, missing, hasReceiptColumn };
}
