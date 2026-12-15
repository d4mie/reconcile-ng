import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { parseArgs } from 'node:util';
import {
  ENGINE_VERSION,
  EXCEPTION_LABELS,
  EXCEPTION_TYPES,
  exceptionsToCsv,
  formatNaira,
  formatWat,
  InputError,
  isLanguage,
  parseDate,
  plainReport,
  reconcileFiles,
  reportToJson,
  validateFeeSchedule,
  type BankField,
  type ColumnMapping,
  type ReconcileReport,
} from '@reconcile-ng/engine';

const HELP = `reconcile-ng ${ENGINE_VERSION}
Reconcile a payment processor export, a bank statement and a ledger. Runs locally.

Usage:
  reconcile-ng --processor paystack.csv --bank gtb.csv --ledger ledger.csv --out report.json

Inputs:
  --processor <file>     Processor export (Paystack, Flutterwave, Monnify-style). Repeat for transfers.
  --bank <file>          Bank statement CSV
  --ledger <file>        Ledger journal lines or an orders export

Output:
  --out <file>           Write the report. .json = full report, .csv = exceptions only
  --exceptions-csv <f>   Also write exceptions as CSV
  --quiet                Do not print the summary

Options:
  --as-of <datetime>     "Now" for ageing transfers (default: current time). e.g. 2026-11-07T18:00:00+01:00
  --fees <file.json>     Fee schedule (see docs/fee-schedule.md)
  --bank-map <mapping>   Column mapping for unknown bank layouts, e.g.
                         "date=Txn Day,narration=Info,credit=Inflow,debit=Outflow"
  --date-window <days>   Fuzzy match date window (default 3)
  --review-hours <h>     Flag pending/failed transfers older than this (default 24)
  --escalate-hours <h>   Escalate them after this (default 48)
  --fail-on-exceptions   Exit with code 1 when any exception is found (for CI/cron)
  --lang <code>          Plain-report language: en, pcm, yo, ha, ig (default en)
  --plain                Also print a shop-owner summary (use with --lang)
  -h, --help             Show help
  -v, --version          Show version
`;

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  now: () => number;
}

const defaultIo: Io = {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
  now: () => Date.now(),
};

export function parseBankMap(spec: string): ColumnMapping<BankField> {
  const mapping: ColumnMapping<BankField> = {};
  for (const part of spec.split(',')) {
    const [field, ...rest] = part.split('=');
    const header = rest.join('=').trim();
    if (!field || !header) throw new InputError(`Invalid --bank-map entry "${part}". Use field=Header`);
    mapping[field.trim() as BankField] = header;
  }
  return mapping;
}

function positiveInt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new InputError(`--${name} must be a non-negative integer`);
  return n;
}

export async function main(argv: string[], io: Io = defaultIo): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: argv,
      options: {
        processor: { type: 'string', multiple: true },
        bank: { type: 'string' },
        ledger: { type: 'string' },
        out: { type: 'string' },
        'exceptions-csv': { type: 'string' },
        'as-of': { type: 'string' },
        fees: { type: 'string' },
        'bank-map': { type: 'string' },
        'date-window': { type: 'string' },
        'review-hours': { type: 'string' },
        'escalate-hours': { type: 'string' },
        'fail-on-exceptions': { type: 'boolean', default: false },
        lang: { type: 'string' },
        plain: { type: 'boolean', default: false },
        quiet: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
      },
      strict: true,
    }).values;
  } catch (e) {
    io.stderr(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }

  if (args.help) {
    io.stdout(HELP);
    return 0;
  }
  if (args.version) {
    io.stdout(`${ENGINE_VERSION}\n`);
    return 0;
  }
  if (!args.processor?.length || !args.bank || !args.ledger) {
    io.stderr(`--processor, --bank and --ledger are required.\n\n${HELP}`);
    return 2;
  }

  try {
    const read = (path: string) => ({ name: basename(path), text: readFileSync(path, 'utf8') });
    const report = reconcileFiles(
      {
        processor: args.processor.map(read),
        bank: read(args.bank),
        ledger: read(args.ledger),
        bankMapping: args['bank-map'] ? parseBankMap(args['bank-map']) : undefined,
      },
      {
        asOf: args['as-of'] ? parseDate(args['as-of']) : io.now(),
        feeSchedule: args.fees ? validateFeeSchedule(JSON.parse(readFileSync(args.fees, 'utf8'))) : undefined,
        matching: { dateWindowDays: positiveInt(args['date-window'], 'date-window') ?? 3 },
        transfers: {
          reviewAfterHours: positiveInt(args['review-hours'], 'review-hours') ?? 24,
          escalateAfterHours: positiveInt(args['escalate-hours'], 'escalate-hours') ?? 48,
        },
      },
    );

    if (args.out) writeFileSync(args.out, extname(args.out).toLowerCase() === '.csv' ? exceptionsToCsv(report) : reportToJson(report) + '\n');
    if (args['exceptions-csv']) writeFileSync(args['exceptions-csv'], exceptionsToCsv(report));
    const language = args.lang ?? 'en';
    if (!isLanguage(language)) throw new InputError(`--lang must be one of en, pcm, yo, ha, ig`);
    if (!args.quiet) io.stdout(renderSummary(report, args.out));
    if (args.plain) io.stdout(plainReport(report, language).whatsapp + '\n');
    return args['fail-on-exceptions'] && report.exceptions.length > 0 ? 1 : 0;
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') io.stderr(`File not found: ${err.path}\n`);
    else io.stderr(`${err.name === 'InputError' ? '' : `${err.name}: `}${err.message}\n`);
    return 2;
  }
}

export function renderSummary(report: ReconcileReport, out?: string): string {
  const s = report.summary;
  const lines: string[] = [];
  lines.push(`Reconcile NG ${report.engineVersion}  as of ${formatWat(report.asOf)}`);
  lines.push(
    `Inputs: ${report.inputs.processorTransactions} processor txns, ${report.inputs.processorTransfers} transfers, ${report.inputs.bankLines} bank lines, ${report.inputs.journals} journals`,
  );
  lines.push(`Matched: ${s.matched.total} (${s.matched.processorLedger} processor-ledger, ${s.matched.settlementBank} settlement-bank, ${s.matched.bankLedger} bank-ledger; ${s.matched.fuzzy} fuzzy)`);
  lines.push('');
  const width = Math.max(...EXCEPTION_TYPES.map((t) => EXCEPTION_LABELS[t].length));
  lines.push(`${'Exception'.padEnd(width)}  Count  ${'Amount'.padStart(16)}  ${'Variance'.padStart(16)}`);
  for (const t of EXCEPTION_TYPES) {
    const b = s.exceptions[t];
    lines.push(`${EXCEPTION_LABELS[t].padEnd(width)}  ${String(b.count).padStart(5)}  ${formatNaira(b.amount).padStart(16)}  ${formatNaira(b.variance).padStart(16)}`);
  }
  lines.push(`${'Total'.padEnd(width)}  ${String(s.exceptionCount).padStart(5)}  ${''.padStart(16)}  ${formatNaira(s.netVariance).padStart(16)}`);
  lines.push('');
  lines.push(`Net variance: ${formatNaira(s.netVariance)} (negative = money missing)`);
  if (report.warnings.length) {
    lines.push('', 'Warnings:');
    for (const w of report.warnings) lines.push(`  - ${w}`);
  }
  if (out) lines.push('', `Report written to ${out}`);
  return lines.join('\n') + '\n';
}
