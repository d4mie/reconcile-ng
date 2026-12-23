/**
 * Staff spending check from raw CSV text. Same pattern as reconcileFiles:
 * a whole unusable file throws; bad rows are counted and named.
 */
import { parseBankCsv, type BankField } from './adapters/bank';
import { parseClaimsCsv } from './adapters/claims';
import type { ColumnMapping } from './adapters/table';
import { parseNaira, type Kobo } from './money';
import { InputError, type InputFile } from './files';
import type { DroppedFile, DroppedRows } from './reconcile';
import { checkStaffSpending, type StaffCheckOptions, type StaffCheckReport } from './staff';

export interface StaffCheckFilesInput {
  claims: InputFile;
  bank: InputFile;
  bankMapping?: ColumnMapping<BankField>;
  /** Naira amount as typed by the owner, e.g. "50000" or "₦50,000". Blank skips the limit check. */
  spendingLimit?: string | null;
}

function droppedFrom(file: string, issues: { line: number | null; message: string }[]): DroppedFile | null {
  const lines = issues.flatMap((issue) => (issue.line === null ? [] : [issue.line]));
  let count = lines.length;
  for (const issue of issues) {
    if (issue.line !== null) continue;
    const match = /^Left out (\d+) row/.exec(issue.message);
    if (match) count += Number(match[1]);
  }
  if (count === 0) return null;
  return { file, count, lines };
}

function droppedSentence(files: DroppedFile[]): string | null {
  if (files.length === 0) return null;
  const count = files.reduce((sum, file) => sum + file.count, 0);
  const detail = files
    .map((file) => (file.lines.length > 0 ? `${file.count} in ${file.file} (lines ${file.lines.join(', ')})` : `${file.count} in ${file.file}`))
    .join('; ');
  const rows = count === 1 ? '1 row was' : `${count} rows were`;
  return `Left out ${rows} because they could not be read, so they are not in this result: ${detail}.`;
}

export function parseSpendingLimit(raw: string | null | undefined): Kobo | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  let amount: Kobo | null;
  try {
    amount = parseNaira(trimmed);
  } catch (e) {
    throw new InputError(`Spending limit could not be read: ${(e as Error).message}`);
  }
  if (amount === null) return null;
  if (amount < 0) throw new InputError('Spending limit cannot be negative.');
  return amount;
}

export function staffCheckFiles(input: StaffCheckFilesInput, options: Omit<StaffCheckOptions, 'spendingLimit'> = {}): StaffCheckReport {
  const warnings: string[] = [];
  const droppedFiles: DroppedFile[] = [];

  const claims = parseClaimsCsv(input.claims.text);
  if (claims.missing.length > 0) {
    throw new InputError(`${input.claims.name}: ${claims.issues[0]?.message ?? 'This claims file is missing required columns.'}`);
  }
  if (claims.claims.length === 0) {
    throw new InputError(`${input.claims.name}: ${claims.issues[0]?.message ?? 'This file has no usable rows. Nothing was imported.'}`);
  }
  const claimsDropped = droppedFrom(input.claims.name, claims.issues);
  if (claimsDropped) droppedFiles.push(claimsDropped);
  warnings.push(...claims.issues.map((x) => `${input.claims.name}${x.line ? `:${x.line}` : ''} ${x.message}`));

  const bank = parseBankCsv(input.bank.text, { mapping: input.bankMapping, side: 'out' });
  if (input.bank.text.trim() === '' || bank.issues[0]?.message === 'This file is empty. Nothing was imported.') {
    throw new InputError(`${input.bank.name}: This file is empty. Nothing was imported.`);
  }
  if (!bank.layout.ok) {
    const found = bank.table.headers.filter((h) => h.trim() !== '').join(', ') || '(none)';
    throw new InputError(
      `${input.bank.name}: bank layout not recognised. Map these columns: ${bank.layout.missing.join(', ')}. Found columns: ${found}. Staff spending needs a date, a narration and a debit (money out) column.`,
    );
  }
  if (bank.lines.length === 0) throw new InputError(`${input.bank.name}: ${bank.issues[0]?.message ?? 'This statement has no money rows.'}`);
  if (!bank.lines.some((line) => line.debit > 0)) {
    throw new InputError(`${input.bank.name}: this statement has no money-out rows. Staff spending looks at debits, not credits.`);
  }
  const bankDropped = droppedFrom(input.bank.name, bank.issues);
  if (bankDropped) droppedFiles.push(bankDropped);
  warnings.push(...bank.issues.map((x) => `${input.bank.name}${x.line ? `:${x.line}` : ''} ${x.message}`));
  if (bank.layout.importer && !bank.layout.importer.verified) {
    warnings.push(`${input.bank.name} was read as ${bank.layout.importer.label}. This column layout is unverified. Confirm it against a real statement before you rely on the totals.`);
  }

  const dropped: DroppedRows = {
    count: droppedFiles.reduce((sum, file) => sum + file.count, 0),
    files: droppedFiles,
    sentence: droppedSentence(droppedFiles),
  };
  if (dropped.sentence) warnings.push(dropped.sentence);

  const report = checkStaffSpending(
    { claims: claims.claims, bank: bank.lines, hasReceiptColumn: claims.hasReceiptColumn },
    { ...options, spendingLimit: parseSpendingLimit(input.spendingLimit) },
  );
  return { ...report, warnings: [...warnings, ...report.warnings], dropped };
}
