'use client';

import { BookX, Copy, Download, FileJson, Hourglass, Landmark, Percent, RotateCcw, Scale, Search, SearchX, Split, type LucideIcon } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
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

const BUCKETS: Record<ExceptionType, { icon: LucideIcon; tone: 'red' | 'amber' | 'violet' | 'sky'; blurb: string }> = {
  missing_in_ledger: { icon: BookX, tone: 'amber', blurb: 'Seen by the processor or bank, never booked.' },
  missing_in_processor: { icon: SearchX, tone: 'red', blurb: 'Booked as paid or sent, unknown to the processor.' },
  missing_in_bank: { icon: Landmark, tone: 'red', blurb: 'Settlements or receipts that never landed.' },
  duplicate: { icon: Copy, tone: 'violet', blurb: 'Double settlements and double ledger credits.' },
  fee_mismatch: { icon: Percent, tone: 'amber', blurb: 'Fee differs from the configured schedule.' },
  amount_mismatch: { icon: Scale, tone: 'sky', blurb: 'Same payment, different amounts.' },
  partial_settlement: { icon: Split, tone: 'red', blurb: 'Bank received less than the batch net.' },
  stuck_transfer: { icon: Hourglass, tone: 'amber', blurb: 'Pending or failed past the review windows.' },
};

const varClass = (k: number) => (k < 0 ? 'neg' : k > 0 ? 'pos' : 'zero');
const delay = (i: number) => ({ ['--d' as string]: `${i * 45}ms` }) as CSSProperties;

export function Report({ report, sample, onReset }: { report: ReconcileReport; sample: boolean; onReset: () => void }) {
  const [type, setType] = useState<ExceptionType | 'all'>('all');
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [query, setQuery] = useState('');
  const s = report.summary;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.exceptions.filter(
      (e) => (type === 'all' || e.type === type) && (severity === 'all' || e.severity === severity) && (!q || `${e.reference ?? ''} ${e.message}`.toLowerCase().includes(q)),
    );
  }, [report, type, severity, query]);

  const high = report.exceptions.filter((e) => e.severity === 'high').length;
  const medium = report.exceptions.filter((e) => e.severity === 'medium').length;
  const low = report.exceptions.length - high - medium;
  const matchRate = s.matched.total + s.exceptionCount === 0 ? 1 : s.matched.total / (s.matched.total + s.exceptionCount);
  const drivers = EXCEPTION_TYPES.map((t) => ({ t, v: s.exceptions[t].variance })).filter((d) => d.v !== 0);
  const maxAbs = Math.max(1, ...drivers.map((d) => Math.abs(d.v)));
  const stamp = formatWat(report.asOf).slice(0, 16).replace(/[:T]/g, '');

  return (
    <section className="report stack" data-testid="report" aria-labelledby="report-title">
      <div className="report-head rise">
        <div>
          <p className="eyebrow">
            Report · as of {formatWat(report.asOf).replace('T', ' ').slice(0, 16)} WAT
          </p>
          <h1 id="report-title" className="display display-sm">
            Reconciliation report
          </h1>
          <p className="muted">
            {report.inputs.processorTransactions} processor payments · {report.inputs.processorTransfers} transfers · {report.inputs.bankLines} bank lines ·{' '}
            {report.inputs.journals} journals
            {sample && <span className="pill pill-amber">Synthetic sample data</span>}
          </p>
        </div>
        <div className="actions">
          <button className="btn btn-glass btn-sm press" onClick={() => download(`reconcile-ng-exceptions-${stamp}.csv`, exceptionsToCsv(report), 'text/csv')}>
            <Download aria-hidden size={16} />
            Export CSV
          </button>
          <button className="btn btn-glass btn-sm press" onClick={() => download(`reconcile-ng-report-${stamp}.json`, reportToJson(report), 'application/json')}>
            <FileJson aria-hidden size={16} />
            Export JSON
          </button>
          <button className="btn btn-ghost btn-sm press" onClick={onReset}>
            <RotateCcw aria-hidden size={16} />
            New run
          </button>
        </div>
      </div>

      <div className="overview">
        <div className="variance-card glass-strong glass-sheen rise" style={delay(1)}>
          <p className="eyebrow">Net variance</p>
          <p className={`variance-figure ${varClass(s.netVariance)}`} data-testid="net-variance">
            {formatNaira(s.netVariance)}
          </p>
          <p className="muted small">Cash minus books across every exception. Negative means money is missing.</p>
          {drivers.length > 0 && (
            <div className="drivers" aria-label="Variance by bucket">
              {drivers.map(({ t, v }) => (
                <div key={t} className="driver">
                  <span className="driver-label">{EXCEPTION_LABELS[t]}</span>
                  <span className="driver-track" aria-hidden="true">
                    <span className={`driver-bar ${varClass(v)}`} style={{ width: `${Math.max(3, (Math.abs(v) / maxAbs) * 100)}%` }} />
                  </span>
                  <span className={`driver-value mono ${varClass(v)}`}>{formatNaira(v)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="kpi-col">
          <div className="kpi glass rise" style={delay(2)}>
            <Ring value={matchRate} />
            <div>
              <p className="eyebrow">Matched</p>
              <p className="kpi-value">{s.matched.total}</p>
              <p className="muted small">
                {s.matched.fuzzy} fuzzy · {s.matched.settlementBank} settlements
              </p>
            </div>
          </div>
          <div className="kpi glass rise" style={delay(3)}>
            <div className="kpi-body">
              <p className="eyebrow">Exceptions</p>
              <p className="kpi-value">{s.exceptionCount}</p>
              <p className="sev-split">
                <span className="sev high">{high} high</span>
                <span className="sev medium">{medium} medium</span>
                <span className="sev low">{low} low</span>
              </p>
            </div>
          </div>
          <div className="kpi glass rise" style={delay(4)}>
            <div className="kpi-body">
              <p className="eyebrow">Processor gross</p>
              <p className="kpi-value mono-figure">{formatNaira(s.totals.processorGross)}</p>
              <p className="muted small">fees {formatNaira(s.totals.processorFees)}</p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="section-head row">
          <div>
            <p className="eyebrow">Exception buckets</p>
            <h2>Where it doesn&rsquo;t add up</h2>
          </div>
          {type !== 'all' && (
            <button className="btn btn-ghost btn-sm press" onClick={() => setType('all')}>
              Show all
            </button>
          )}
        </div>
        <div className="buckets">
          {EXCEPTION_TYPES.map((t, i) => {
            const b = s.exceptions[t];
            const meta = BUCKETS[t];
            const Icon = meta.icon;
            return (
              <button
                key={t}
                className={`bucket glass tone-${meta.tone} press rise ${type === t ? 'active' : ''} ${b.count ? 'has' : 'none'}`}
                style={delay(i + 5)}
                onClick={() => setType(type === t ? 'all' : t)}
                aria-pressed={type === t}
                title={meta.blurb}
              >
                <span className="bucket-icon">
                  <Icon aria-hidden size={18} />
                </span>
                <span className="bucket-label">{EXCEPTION_LABELS[t]}</span>
                <span className="bucket-count">{b.count}</span>
                <span className="bucket-amt mono">{formatNaira(b.amount)}</span>
                <span className={`bucket-var mono ${varClass(b.variance)}`}>var {formatNaira(b.variance)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel glass rise" style={delay(13)}>
        <div className="filters">
          <label className="search">
            <Search aria-hidden size={16} />
            <input aria-label="Search" placeholder="Search reference or message" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <select className="input" aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value as ExceptionType | 'all')}>
            <option value="all">All types</option>
            {EXCEPTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {EXCEPTION_LABELS[t]}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Filter by severity" value={severity} onChange={(e) => setSeverity(e.target.value as Severity | 'all')}>
            <option value="all">All severities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <span className="muted small" aria-live="polite">
            {rows.length} shown
          </span>
        </div>

        <div className="table-wrap">
          <table className="exceptions">
            <caption className="visually-hidden">Exceptions</caption>
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Type</th>
                <th scope="col">Reference</th>
                <th scope="col">Date</th>
                <th scope="col" className="num">
                  Expected
                </th>
                <th scope="col" className="num">
                  Actual
                </th>
                <th scope="col" className="num">
                  Variance
                </th>
                <th scope="col">What happened</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className={`tone-${BUCKETS[e.type].tone}`}>
                  <td data-label="Severity">
                    <span className={`sev ${e.severity}`}>{e.severity}</span>
                  </td>
                  <td data-label="Type">
                    <span className="type-name">{EXCEPTION_LABELS[e.type]}</span>
                    {e.subtype && <span className="sub">{e.subtype.replace(/_/g, ' ')}</span>}
                  </td>
                  <td data-label="Reference" className="mono">
                    {e.reference ?? '—'}
                  </td>
                  <td data-label="Date" className="mono">
                    {e.date === null ? '—' : formatWat(e.date).slice(0, 10)}
                  </td>
                  <td data-label="Expected" className="num mono">
                    {e.expected === null ? '—' : formatNaira(e.expected)}
                  </td>
                  <td data-label="Actual" className="num mono">
                    {e.actual === null ? '—' : formatNaira(e.actual)}
                  </td>
                  <td data-label="Variance" className={`num mono ${varClass(e.variance)}`}>
                    {formatNaira(e.variance)}
                  </td>
                  <td data-label="What happened" className="msg">
                    {e.message}
                    <span className="sub">{e.records.map((r) => `${r.source} line ${r.line ?? '?'}`).join(' · ')}</span>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={8} className="empty">
                    Nothing here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {report.warnings.length > 0 && (
        <details className="disclosure glass" open>
          <summary>Notes ({report.warnings.length})</summary>
          <ul>
            {report.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      <details className="disclosure glass">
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

function Ring({ value }: { value: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.round(value * 100);
  return (
    <svg className="ring" width="68" height="68" viewBox="0 0 68 68" role="img" aria-label={`${pct}% of records reconciled cleanly`}>
      <circle cx="34" cy="34" r={r} className="ring-track" />
      <circle cx="34" cy="34" r={r} className="ring-fill" strokeDasharray={`${c * value} ${c}`} transform="rotate(-90 34 34)" />
      <text x="34" y="38" textAnchor="middle" className="ring-text">
        {pct}%
      </text>
    </svg>
  );
}
