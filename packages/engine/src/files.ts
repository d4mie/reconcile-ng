/**
 * One-call entry point used by the CLI and the web app: raw CSV text in,
 * report out. Parsing problems are returned as warnings, never thrown,
 * unless a whole file is unusable.
 */
import { parseBankCsv, type BankField } from './adapters/bank';
import { parseLedgerCsv } from './adapters/ledger';
import { parseProcessorCsv } from './adapters/processor';
import type { ColumnMapping } from './adapters/table';
import { reconcile, type ReconcileOptions, type ReconcileReport } from './reconcile';
import type { ProcessorRecord } from './types';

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

export function reconcileFiles(input: ReconcileFilesInput, options: ReconcileOptions): ReconcileReport {
  const warnings: string[] = [];
  const processor: ProcessorRecord[] = [];
  input.processor.forEach((f, i) => {
    const r = parseProcessorCsv(f.text, { filename: f.name, idPrefix: input.processor.length > 1 ? `P${i + 1}-` : 'P' });
    if (r.records.length === 0 && r.issues.length) throw new InputError(`${f.name}: ${r.issues[0]!.message}`);
    processor.push(...r.records);
    warnings.push(...r.issues.map((x) => `${f.name}${x.line ? `:${x.line}` : ''} ${x.message}`));
  });

  const bank = parseBankCsv(input.bank.text, { mapping: input.bankMapping });
  if (!bank.layout.ok) throw new InputError(`${input.bank.name}: bank layout not recognised. Map these columns: ${bank.layout.missing.join(', ')}`);
  warnings.push(...bank.issues.map((x) => `${input.bank.name}${x.line ? `:${x.line}` : ''} ${x.message}`));

  const ledger = parseLedgerCsv(input.ledger.text);
  if (ledger.format === 'unknown') throw new InputError(`${input.ledger.name}: ${ledger.issues[0]?.message ?? 'unrecognised ledger file'}`);
  warnings.push(...ledger.issues.map((x) => `${input.ledger.name}${x.line ? `:${x.line}` : ''} ${x.message}`));

  const report = reconcile({ processor, bank: bank.lines, journals: ledger.journals }, options);
  return { ...report, warnings: [...warnings, ...report.warnings] };
}
