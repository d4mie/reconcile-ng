'use client';

import { useMemo, useState } from 'react';
import {
  EXCEPTION_LABELS,
  EXCEPTION_TYPES,
  exceptionsToCsv,
  formatNaira,
  formatWat,
  reportToJson,
  type ExceptionType,
  type ReconcileReport,
  type Severity,
} from '@reconcile-ng/engine';
import { download } from '../lib/run';

const DESCRIPTIONS: Record<ExceptionType, string> = {
  missing_in_ledger: 'Money the processor or bank saw that the books never recorded.',
  missing_in_processor: 'Books say paid or sent, but the processor has no successful record.',
  missing_in_bank: 'Settlements or receipts that never reached the bank.',
  duplicate: 'Double settlements, double ledger credits and repeated processor rows.',
  fee_mismatch: 'Processor fee differs from the configured fee schedule.',
  amount_mismatch: 'Same payment, different amounts on each side.',
  partial_settlement: 'Bank received less than the settlement batch should pay.',
  stuck_transfer: 'Pending or failed transfers past the review/escalation windows.',
};

export function Report({ report, sample, onReset }: { report: ReconcileReport; sample: boolean; onReset: () => void }) {
  const [type, setType] = useState<ExceptionType | 'all'>('all');
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [query, setQuery] = useState('');
  const s = report.summary;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.exceptions.filter(
      (e) =>
        (type === 'all' || e.type === type) &&
        (severity === 'all' || e.severity === severity) &&
        (!q || `${e.reference ?? ''} ${e.message}`.toLowerCase().includes(q)),
    );
  }, [report, type, severity, query]);

  const stamp = formatWat(report.asOf).slice(0, 16).replace(/[:T]/g, '');

  return (
    <section className="report" data-testid="report">
      <div className="report-head">
        <div>
          <h2>Reconciliation report</h2>
          <p className="muted">
            As of {formatWat(report.asOf).replace('T', ' ').slice(0, 16)} WAT · {report.inputs.processorTransactions} processor payments, {report.inputs.processorTransfers}{' '}
            transfers, {report.inputs.bankLines} bank lines, {report.inputs.journals} journals
            {sample && <span className="badge synthetic">Synthetic sample data</span>}
          </p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => download(`reconcile-ng-exceptions-${stamp}.csv`, exceptionsToCsv(report), 'text/csv')}>
            Export CSV
          </button>
          <button className="btn" onClick={() => download(`reconcile-ng-report-${stamp}.json`, reportToJson(report), 'application/json')}>
            Export JSON
          </button>
          <button className="btn ghost" onClick={onReset}>
            New run
          </button>
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Matched" value={String(s.matched.total)} sub={`${s.matched.fuzzy} fuzzy · ${s.matched.settlementBank} settlements`} />
        <Kpi label="Exceptions" value={String(s.exceptionCount)} sub={`${report.exceptions.filter((e) => e.severity === 'high').length} high severity`} tone={s.exceptionCount ? 'warn' : 'ok'} />
        <Kpi label="Net variance" value={formatNaira(s.netVariance)} sub="cash minus books; negative = missing" tone={s.netVariance < 0 ? 'bad' : s.netVariance > 0 ? 'warn' : 'ok'} />
        <Kpi label="Processor gross" value={formatNaira(s.totals.processorGross)} sub={`fees ${formatNaira(s.totals.processorFees)}`} />
      </div>

      <div className="buckets">
        {EXCEPTION_TYPES.map((t) => {
          const b = s.exceptions[t];
          return (
            <button key={t} className={`bucket ${type === t ? 'active' : ''} ${b.count ? 'has' : ''}`} onClick={() => setType(type === t ? 'all' : t)} title={DESCRIPTIONS[t]}>
              <span className="bucket-label">{EXCEPTION_LABELS[t]}</span>
              <span className="bucket-count">{b.count}</span>
              <span className="bucket-amt">{formatNaira(b.amount)}</span>
              <span className={`bucket-var ${b.variance < 0 ? 'neg' : b.variance > 0 ? 'pos' : ''}`}>var {formatNaira(b.variance)}</span>
            </button>
          );
        })}
      </div>

      <div className="filters">
        <select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value as ExceptionType | 'all')}>
          <option value="all">All types</option>
          {EXCEPTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {EXCEPTION_LABELS[t]}
            </option>
          ))}
        </select>
        <select aria-label="Filter by severity" value={severity} onChange={(e) => setSeverity(e.target.value as Severity | 'all')}>
          <option value="all">All severities</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <input aria-label="Search" placeholder="Search reference or message" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="muted">{rows.length} shown</span>
      </div>

      <div className="table-wrap">
        <table className="exceptions">
          <thead>
            <tr>
              <th>Severity</th>
              <th>Type</th>
              <th>Reference</th>
              <th>Date</th>
              <th className="num">Expected</th>
              <th className="num">Actual</th>
              <th className="num">Variance</th>
              <th>What happened</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td>
                  <span className={`sev ${e.severity}`}>{e.severity}</span>
                </td>
                <td>
                  {EXCEPTION_LABELS[e.type]}
                  {e.subtype && <div className="sub">{e.subtype.replace(/_/g, ' ')}</div>}
                </td>
                <td className="mono">{e.reference ?? '—'}</td>
                <td className="mono">{e.date === null ? '—' : formatWat(e.date).slice(0, 10)}</td>
                <td className="num mono">{e.expected === null ? '—' : formatNaira(e.expected)}</td>
                <td className="num mono">{e.actual === null ? '—' : formatNaira(e.actual)}</td>
                <td className={`num mono ${e.variance < 0 ? 'neg' : e.variance > 0 ? 'pos' : ''}`}>{formatNaira(e.variance)}</td>
                <td className="msg">
                  {e.message}
                  <div className="sub">{e.records.map((r) => `${r.source} line ${r.line ?? '?'}`).join(' · ')}</div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="empty">
                  Nothing here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {report.warnings.length > 0 && (
        <details className="warnings" open>
          <summary>Notes ({report.warnings.length})</summary>
          <ul>
            {report.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      <details className="config">
        <summary>Settings used</summary>
        <ul>
          <li>
            Fuzzy matching: amount within {formatNaira(report.config.matching.amountTolerance)}, dates within {report.config.matching.dateWindowDays} days, minimum score{' '}
            {report.config.matching.minScore}
          </li>
          <li>
            Settlements expected in the bank {report.config.settlement.daysBefore} day before to {report.config.settlement.daysAfter} days after the settlement date
          </li>
          <li>
            Transfers reviewed after {report.config.transfers.reviewAfterHours}h, escalated after {report.config.transfers.escalateAfterHours}h
          </li>
          {report.config.feeSchedule.rules.map((r) => (
            <li key={r.id}>
              Fee rule {r.id}: {r.percentBps / 100}% + {formatNaira(r.flat)}
              {r.flatWaivedBelow !== null && `, flat waived under ${formatNaira(r.flatWaivedBelow)}`}
              {r.cap !== null && `, capped at ${formatNaira(r.cap)}`}. Source: {r.source}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className={`kpi ${tone ?? ''}`}>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      <span className="kpi-sub">{sub}</span>
    </div>
  );
}
