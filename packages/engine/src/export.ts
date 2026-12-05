import { toCsv } from './csv';
import { formatWat } from './dates';
import { koboToDecimalString } from './money';
import type { ReconcileReport } from './reconcile';
import { EXCEPTION_LABELS } from './types';

export const EXCEPTION_CSV_HEADER = [
  'id', 'type', 'label', 'subtype', 'severity', 'reference', 'date',
  'amount_ngn', 'expected_ngn', 'actual_ngn', 'variance_ngn', 'message', 'records',
];

/** One row per exception; amounts as plain decimal Naira strings for spreadsheets. */
export function exceptionsToCsv(report: ReconcileReport): string {
  const money = (k: number | null) => (k === null ? '' : koboToDecimalString(k));
  return toCsv(
    EXCEPTION_CSV_HEADER,
    report.exceptions.map((e) => [
      e.id,
      e.type,
      EXCEPTION_LABELS[e.type],
      e.subtype,
      e.severity,
      e.reference,
      e.date === null ? '' : formatWat(e.date),
      money(e.amount),
      money(e.expected),
      money(e.actual),
      money(e.variance),
      e.message,
      e.records.map((r) => `${r.source}:${r.line ?? r.id}`).join(' '),
    ]),
  );
}

/**
 * JSON export. Amounts stay integer kobo (field names end in kobo in the
 * docs) and timestamps become WAT ISO strings so the file is readable.
 */
export function reportToJson(report: ReconcileReport): string {
  return JSON.stringify(
    {
      ...report,
      asOf: formatWat(report.asOf),
      config: { ...report.config, asOf: formatWat(report.config.asOf) },
      amountUnit: 'kobo',
      exceptions: report.exceptions.map((e) => ({ ...e, date: e.date === null ? null : formatWat(e.date) })),
    },
    null,
    2,
  );
}
