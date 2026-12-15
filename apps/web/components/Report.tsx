'use client';

import {
  BookX,
  CheckCircle2,
  ClipboardCopy,
  Copy,
  Download,
  FileJson,
  Hourglass,
  Landmark,
  Percent,
  RotateCcw,
  Scale,
  Search,
  SearchX,
  Split,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  EXCEPTION_LABELS,
  EXCEPTION_TYPES,
  exceptionsToCsv,
  formatNaira,
  formatWat,
  LANGUAGES,
  plainReport,
  reportToJson,
  type ExceptionType,
  type Language,
  type ReconcileReport,
  type ReconException,
  type Severity,
} from '@reconcile-ng/engine';
import { download } from '../lib/run';
import { signedNaira, varTone } from '../lib/format';
import { CompareBars, Donut, Ring, SeverityBar, Waterfall } from './Charts';

const BUCKETS: Record<ExceptionType, { icon: LucideIcon; tone: 'neg' | 'warn' | 'plum' | 'info'; blurb: string }> = {
  missing_in_ledger: { icon: BookX, tone: 'warn', blurb: 'Seen by the processor or bank, never booked.' },
  missing_in_processor: { icon: SearchX, tone: 'neg', blurb: 'Booked as paid or sent, unknown to the processor.' },
  missing_in_bank: { icon: Landmark, tone: 'neg', blurb: 'Settlements or receipts that never landed.' },
  duplicate: { icon: Copy, tone: 'plum', blurb: 'Double settlements and double ledger credits.' },
  fee_mismatch: { icon: Percent, tone: 'warn', blurb: 'Fee differs from the configured schedule.' },
  amount_mismatch: { icon: Scale, tone: 'info', blurb: 'Same payment, different amounts.' },
  partial_settlement: { icon: Split, tone: 'neg', blurb: 'Bank received less than the batch net.' },
  stuck_transfer: { icon: Hourglass, tone: 'warn', blurb: 'Pending or failed past the review windows.' },
};

const SEV_TONE: Record<Severity, string> = { high: 'neg', medium: 'warn', low: 'muted' };
const delay = (i: number) => ({ ['--d' as string]: `${i * 40}ms` }) as CSSProperties;

export function Report({ report, sample, onReset }: { report: ReconcileReport; sample: boolean; onReset: () => void }) {
  const [type, setType] = useState<ExceptionType | 'all'>('all');
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [lang, setLang] = useState<Language>('en');
  const search = useRef<HTMLInputElement>(null);
  const s = report.summary;
  const plain = useMemo(() => plainReport(report, lang), [report, lang]);

  // "/" jumps to search, like most dev tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === '/' && !(target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.exceptions.filter(
      (e) => (type === 'all' || e.type === type) && (severity === 'all' || e.severity === severity) && (!q || `${e.reference ?? ''} ${e.message}`.toLowerCase().includes(q)),
    );
  }, [report, type, severity, query]);

  const high = report.exceptions.filter((e) => e.severity === 'high').length;
  const medium = report.exceptions.filter((e) => e.severity === 'medium').length;
  const low = report.exceptions.length - high - medium;
  const exact = s.matched.total - s.matched.fuzzy;
  const matchRate = s.matched.total + s.exceptionCount === 0 ? 1 : s.matched.total / (s.matched.total + s.exceptionCount);
  const steps = EXCEPTION_TYPES.map((t) => ({ type: t, variance: s.exceptions[t].variance })).filter((d) => d.variance !== 0);
  const maxAmount = Math.max(1, ...EXCEPTION_TYPES.map((t) => s.exceptions[t].amount));
  const stamp = formatWat(report.asOf).slice(0, 16).replace(/[:T]/g, '');
  const filtered = type !== 'all' || severity !== 'all' || query.trim() !== '';
  const current = report.exceptions.find((e) => e.id === selected) ?? null;

  const clearFilters = () => {
    setType('all');
    setSeverity('all');
    setQuery('');
  };

  return (
    <section className="report stack-lg" data-testid="report" aria-labelledby="report-title">
      <div className="report-head reveal">
        <div className="report-title-block">
          <p className="eyebrow">
            <span className="eyebrow-accent">Report</span> · as of {formatWat(report.asOf).replace('T', ' ').slice(0, 16)} WAT
          </p>
          <h1 id="report-title" className="display display-sm">
            Reconciliation report
          </h1>
          <p className="meta">
            <span className="mono">{report.inputs.processorTransactions}</span> payments
            <span className="sep" aria-hidden="true" />
            <span className="mono">{report.inputs.processorTransfers}</span> transfers
            <span className="sep" aria-hidden="true" />
            <span className="mono">{report.inputs.bankLines}</span> bank lines
            <span className="sep" aria-hidden="true" />
            <span className="mono">{report.inputs.journals}</span> journals
            {sample && <span className="pill pill-warn">Synthetic sample data</span>}
          </p>
        </div>
        <div className="actions">
          <button className="btn btn-quiet btn-sm press" onClick={() => download(`reconcile-ng-exceptions-${stamp}.csv`, exceptionsToCsv(report), 'text/csv')}>
            <Download aria-hidden size={15} />
            Export CSV
          </button>
          <button className="btn btn-quiet btn-sm press" onClick={() => download(`reconcile-ng-report-${stamp}.json`, reportToJson(report), 'application/json')}>
            <FileJson aria-hidden size={15} />
            Export JSON
          </button>
          <button className="btn btn-ghost btn-sm press" onClick={onReset}>
            <RotateCcw aria-hidden size={15} />
            New run
          </button>
        </div>
      </div>

      <section className="plain m-solid" data-testid="plain-report">
        <div className="plain-toolbar">
          <h2 className="plain-headline" data-testid="plain-headline">{plain.headline}</h2>
          <label className="lang">
            <span className="sr">Language</span>
            <select data-testid="lang" value={lang} onChange={(e) => setLang(e.target.value as Language)}>
              {LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {code === 'en' ? 'English' : code === 'pcm' ? 'Nigerian Pidgin' : code === 'yo' ? 'Yorùbá' : code === 'ha' ? 'Hausa' : 'Igbo'}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-quiet btn-sm press"
            data-testid="copy-whatsapp"
            onClick={() => {
              void navigator.clipboard.writeText(plain.whatsapp);
            }}
          >
            <ClipboardCopy aria-hidden size={15} />
            Copy for WhatsApp
          </button>
        </div>
        <ol className="plain-issues">
          {plain.issues.map((issue) => (
            <li key={issue.id}>
              <p>{issue.sentence}</p>
              <p className="muted small">{issue.next}</p>
            </li>
          ))}
        </ol>
        {plain.dropped && <p>{plain.dropped}</p>}
      </section>

      <div className="kpis">
        <div className="kpi kpi-hero m-glass m-sheen reveal" style={delay(1)}>
          <p className="eyebrow">Net variance</p>
          <p className={`kpi-figure tone-${varTone(s.netVariance)}`} data-testid="net-variance">
            {formatNaira(s.netVariance)}
          </p>
          <p className="muted small">Cash minus books across every exception. Negative means money is missing.</p>
        </div>
        <div className="kpi m-solid reveal" style={delay(2)}>
          <div className="kpi-row">
            <Ring value={matchRate} label="of records reconciled cleanly" />
            <div>
              <p className="eyebrow">Matched</p>
              <p className="kpi-value mono">{s.matched.total}</p>
              <p className="muted small">
                {exact} exact · {s.matched.fuzzy} fuzzy
              </p>
            </div>
          </div>
        </div>
        <div className="kpi m-solid reveal" style={delay(3)}>
          <p className="eyebrow">Exceptions</p>
          <p className="kpi-value mono">{s.exceptionCount}</p>
          <SeverityBar high={high} medium={medium} low={low} />
          <p className="sev-legend">
            <span className="pill pill-neg">{high} high</span>
            <span className="pill pill-warn">{medium} med</span>
            <span className="pill pill-muted">{low} low</span>
          </p>
        </div>
        <div className="kpi m-solid reveal" style={delay(4)}>
          <p className="eyebrow">Processor gross</p>
          <p className="kpi-value mono">{formatNaira(s.totals.processorGross)}</p>
          <p className="muted small">
            fees <span className="mono">{formatNaira(s.totals.processorFees)}</span> · bank credits <span className="mono">{formatNaira(s.totals.bankCredits)}</span>
          </p>
        </div>
      </div>

      {s.exceptionCount === 0 ? (
        <div className="balanced m-glass m-sheen reveal">
          <CheckCircle2 aria-hidden size={28} />
          <div>
            <h2>Books balance</h2>
            <p className="muted">Every payment, settlement and journal matched. Nothing to chase.</p>
          </div>
        </div>
      ) : (
        <div className="charts">
          <figure className="chart-card m-solid reveal" style={delay(5)}>
            <figcaption>
              <span className="eyebrow">Variance waterfall</span>
              <span className="muted small">How each bucket moves the books toward the net. Click a bar to filter.</span>
            </figcaption>
            <Waterfall steps={steps} net={s.netVariance} active={type} onSelect={(t) => setType(type === t ? 'all' : t)} />
          </figure>
          <figure className="chart-card m-solid reveal" style={delay(6)}>
            <figcaption>
              <span className="eyebrow">Outcome mix</span>
              <span className="muted small">Every record, matched or flagged.</span>
            </figcaption>
            <Donut
              center={`${Math.round(matchRate * 100)}%`}
              caption="clean"
              segments={[
                { key: 'exact', label: 'Matched exactly', value: exact, tone: 'accent' },
                { key: 'fuzzy', label: 'Matched fuzzily', value: s.matched.fuzzy, tone: 'accent-2' },
                { key: 'high', label: 'High severity', value: high, tone: 'neg' },
                { key: 'medium', label: 'Medium severity', value: medium, tone: 'warn' },
                { key: 'low', label: 'Low severity', value: low, tone: 'muted' },
              ]}
            />
          </figure>
        </div>
      )}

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
                className={`bucket tone-${meta.tone} press reveal ${type === t ? 'active' : ''} ${b.count ? 'has' : 'none'}`}
                style={delay(i + 7)}
                onClick={() => setType(type === t ? 'all' : t)}
                aria-pressed={type === t}
                title={meta.blurb}
              >
                <span className="bucket-top">
                  <span className="bucket-icon">
                    <Icon aria-hidden size={16} />
                  </span>
                  <span className="bucket-count mono">{b.count}</span>
                </span>
                <span className="bucket-label">{EXCEPTION_LABELS[t]}</span>
                <span className="bucket-amt mono">{formatNaira(b.amount)}</span>
                <span className="bucket-meter" aria-hidden="true">
                  <span style={{ width: `${(b.amount / maxAmount) * 100}%` }} />
                </span>
                <span className={`bucket-var mono tone-${varTone(b.variance)}`}>var {signedNaira(b.variance)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="table-card m-solid reveal" style={delay(15)}>
        <div className="filters">
          <label className="search">
            <Search aria-hidden size={15} />
            <input ref={search} aria-label="Search" placeholder="Search reference or message" value={query} onChange={(e) => setQuery(e.target.value)} />
            <kbd aria-hidden="true">/</kbd>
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
          <span className="muted small count" aria-live="polite">
            {rows.length} of {report.exceptions.length}
          </span>
        </div>

        <div className="table-wrap">
          <table className="exceptions">
            <caption className="visually-hidden">Exceptions. Select a reference to inspect it.</caption>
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
                <tr key={e.id} className={`tone-${BUCKETS[e.type].tone} ${selected === e.id ? 'selected' : ''}`} onClick={() => setSelected(e.id)}>
                  <td data-label="Severity">
                    <span className={`pill pill-${SEV_TONE[e.severity]}`}>{e.severity}</span>
                  </td>
                  <td data-label="Type">
                    <span className="type-name">{EXCEPTION_LABELS[e.type]}</span>
                    {e.subtype && <span className="sub">{e.subtype.replace(/_/g, ' ')}</span>}
                  </td>
                  <td data-label="Reference" className="mono">
                    <button
                      className="row-link"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelected(e.id);
                      }}
                      aria-label={`Inspect ${e.reference ?? EXCEPTION_LABELS[e.type]}`}
                    >
                      {e.reference ?? '—'}
                    </button>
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
                  <td data-label="Variance" className={`num mono tone-${varTone(e.variance)}`}>
                    {signedNaira(e.variance)}
                  </td>
                  <td data-label="What happened" className="msg">
                    {e.message}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={8}>
                    <div className="empty">
                      <span className="empty-icon">
                        <Search aria-hidden size={20} />
                      </span>
                      <strong>No exceptions match</strong>
                      <span className="muted small">{filtered ? 'Try a different bucket, severity or search.' : 'This run produced no exceptions.'}</span>
                      {filtered && (
                        <button className="btn btn-quiet btn-sm press" onClick={clearFilters}>
                          Clear filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {report.warnings.length > 0 && (
        <details className="disclosure m-solid" open>
          <summary>Notes ({report.warnings.length})</summary>
          <ul>
            {report.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      <details className="disclosure m-solid">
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

      {current && <Inspector exception={current} onClose={() => setSelected(null)} />}
    </section>
  );
}

function Inspector({ exception: e, onClose }: { exception: ReconException; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const meta = BUCKETS[e.type];
  const Icon = meta.icon;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const onKey = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [onClose]);

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <aside className={`inspector m-glass tone-${meta.tone}`} role="dialog" aria-modal="true" aria-labelledby="inspector-title">
        <div className="inspector-head">
          <span className="bucket-icon">
            <Icon aria-hidden size={16} />
          </span>
          <div>
            <p className="eyebrow">{e.subtype ? e.subtype.replace(/_/g, ' ') : 'exception'}</p>
            <h2 id="inspector-title">{EXCEPTION_LABELS[e.type]}</h2>
          </div>
          <button ref={close} className="icon-btn press" onClick={onClose} aria-label="Close inspector">
            <X aria-hidden size={16} />
          </button>
        </div>

        <div className="inspector-body">
          <div className="inspector-figure">
            <span className="eyebrow">Variance</span>
            <span className={`kpi-figure small-figure tone-${varTone(e.variance)}`}>{signedNaira(e.variance)}</span>
            <span className={`pill pill-${SEV_TONE[e.severity]}`}>{e.severity} severity</span>
          </div>
          <CompareBars expected={e.expected} actual={e.actual} />
          <p className="inspector-message">{e.message}</p>
          <div data-testid="finding">
            <p className="eyebrow">How to prevent this</p>
            <p className="inspector-message">{e.finding.prevention}</p>
            <p className="muted small">
              {e.finding.scenarios.map((scenario) => (
                <a key={scenario.id} href={scenario.url} className="finding-link">
                  {scenario.id}
                </a>
              ))}
            </p>
          </div>

          <dl className="kv">
            <dt>Reference</dt>
            <dd className="mono copyable">{e.reference ?? '—'}</dd>
            <dt>Date</dt>
            <dd className="mono">{e.date === null ? '—' : formatWat(e.date).replace('T', ' ').slice(0, 16)} WAT</dd>
            <dt>Amount involved</dt>
            <dd className="mono">{formatNaira(e.amount)}</dd>
          </dl>

          <div>
            <p className="eyebrow">Source records</p>
            <ol className="timeline">
              {e.records.map((r) => (
                <li key={`${r.source}:${r.id}`} className={`src-${r.source}`}>
                  <span className="timeline-node" aria-hidden="true" />
                  <span className="timeline-source">{r.source}</span>
                  <span className="mono muted small">
                    line {r.line ?? '?'}
                    {r.reference ? ` · ${r.reference}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="inspector-foot">
          <button
            className="btn btn-quiet btn-sm press"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(JSON.stringify(e, null, 2));
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            <ClipboardCopy aria-hidden size={15} />
            {copied ? 'Copied' : 'Copy as JSON'}
          </button>
          <span className="muted small">
            <kbd>Esc</kbd> to close
          </span>
        </div>
      </aside>
    </>
  );
}

export function ReportSkeleton() {
  return (
    <div className="stack-lg" aria-busy="true" aria-live="polite">
      <span className="visually-hidden">Reconciling the sample files…</span>
      <div className="skeleton-head">
        <span className="skeleton" style={{ width: 220, height: 12 }} />
        <span className="skeleton" style={{ width: 360, height: 34 }} />
      </div>
      <div className="kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`kpi m-solid ${i === 0 ? 'kpi-hero' : ''}`}>
            <span className="skeleton" style={{ width: 90, height: 10 }} />
            <span className="skeleton" style={{ width: i === 0 ? 260 : 120, height: i === 0 ? 44 : 26 }} />
            <span className="skeleton" style={{ width: '70%', height: 10 }} />
          </div>
        ))}
      </div>
      <div className="charts">
        <div className="chart-card m-solid">
          <span className="skeleton" style={{ height: 220 }} />
        </div>
        <div className="chart-card m-solid">
          <span className="skeleton" style={{ height: 220 }} />
        </div>
      </div>
      <div className="buckets">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="bucket-skel m-solid">
            <span className="skeleton" style={{ width: 32, height: 32 }} />
            <span className="skeleton" style={{ width: '60%', height: 12 }} />
            <span className="skeleton" style={{ width: '40%', height: 10 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
