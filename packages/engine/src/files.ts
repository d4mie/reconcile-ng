/**
 * One-call entry point used by the CLI and the web app: raw CSV text in,
 * report out. Parsing problems are returned as warnings, never thrown,
 * unless a whole file is unusable.
 */
import { parseBankCsv, type BankField } from './adapters/bank';
import { parseLedgerCsv } from './adapters/ledger';
import { parseProcessorCsv } from './adapters/processor';
import type { ColumnMapping } from './adapters/table';
import { reconcile, type DroppedFile, type DroppedRows, type ReconcileOptions, type ReconcileReport } from './reconcile';
import type { ProcessorRecord } from './types';

export type { DroppedFile, DroppedRows };

export interface InputFile {
  name: string;
  text: string;
}

export interface ReconcileFilesInput {
  processor: InputFile[];
  bank: InputFile;
  ledger: InputFile;
  bankMapping?: ColumnMapping<BankField>;
}

export class InputError extends Error {
  override name = 'InputError';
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

export function reconcileFiles(input: ReconcileFilesInput, options: ReconcileOptions): ReconcileReport {
  const warnings: string[] = [];
  const processor: ProcessorRecord[] = [];
  const droppedFiles: DroppedFile[] = [];
  input.processor.forEach((f, i) => {
    const r = parseProcessorCsv(f.text, { filename: f.name, idPrefix: input.processor.length > 1 ? `P${i + 1}-` : 'P' });
    if (r.records.length === 0) throw new InputError(`${f.name}: ${r.issues[0]?.message ?? 'This file has no usable rows. Nothing was imported.'}`);
    processor.push(...r.records);
    const dropped = droppedFrom(f.name, r.issues);
    if (dropped) droppedFiles.push(dropped);
    warnings.push(...r.issues.map((x) => `${f.name}${x.line ? `:${x.line}` : ''} ${x.message}`));
    if (r.importer && !r.importer.verified) {
      warnings.push(`${f.name} was read as ${r.importer.label}. This column layout is unverified. Confirm it against a real export before you rely on the totals.`);
    }
  });

  const bank = parseBankCsv(input.bank.text, { mapping: input.bankMapping });
  if (!bank.layout.ok) {
    const found = bank.table.headers.filter((h) => h.trim() !== '').join(', ') || '(none)';
    throw new InputError(
      `${input.bank.name}: bank layout not recognised. Map these columns: ${bank.layout.missing.join(', ')}. Found columns: ${found}. Expected one of: ${bank.layout.expected}`,
    );
  }
  if (bank.lines.length === 0) throw new InputError(`${input.bank.name}: ${bank.issues[0]?.message ?? 'This statement has no money rows.'}`);
  const bankDropped = droppedFrom(input.bank.name, bank.issues);
  if (bankDropped) droppedFiles.push(bankDropped);
  warnings.push(...bank.issues.map((x) => `${input.bank.name}${x.line ? `:${x.line}` : ''} ${x.message}`));
  if (bank.layout.importer && !bank.layout.importer.verified) {
    warnings.push(`${input.bank.name} was read as ${bank.layout.importer.label}. This column layout is unverified. Confirm it against a real statement before you rely on the totals.`);
  }

  const ledger = parseLedgerCsv(input.ledger.text);
  if (ledger.format === 'unknown') throw new InputError(`${input.ledger.name}: ${ledger.issues[0]?.message ?? 'unrecognised ledger file'}`);
  if (ledger.journals.length === 0) throw new InputError(`${input.ledger.name}: ${ledger.issues[0]?.message ?? 'This file has no usable rows. Nothing was imported.'}`);
  const ledgerDropped = droppedFrom(input.ledger.name, ledger.issues);
  if (ledgerDropped) droppedFiles.push(ledgerDropped);
  warnings.push(...ledger.issues.map((x) => `${input.ledger.name}${x.line ? `:${x.line}` : ''} ${x.message}`));

  const dropped: DroppedRows = {
    count: droppedFiles.reduce((sum, file) => sum + file.count, 0),
    files: droppedFiles,
    sentence: droppedSentence(droppedFiles),
  };
  if (dropped.sentence) warnings.push(dropped.sentence);

  const report = reconcile({ processor, bank: bank.lines, journals: ledger.journals }, options);
  return { ...report, warnings: [...warnings, ...report.warnings], dropped };
}
