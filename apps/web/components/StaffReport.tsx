'use client';

import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Copy,
  Download,
  FileJson,
  Landmark,
  Receipt,
  RotateCcw,
  Scale,
  Search,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  formatNaira,
  formatWat,
  LANGUAGES,
  plainStaffReport,
  STAFF_ISSUE_LABELS,
  STAFF_ISSUE_TYPES,
  staffIssuesToCsv,
  staffReportToJson,
  type Language,
  type Severity,
  type StaffCheckReport,
  type StaffIssue,
  type StaffIssueType,
} from '@reconcile-ng/engine';
import { download } from '../lib/run';
import { signedNaira, varTone } from '../lib/format';
import { CompareBars, SeverityBar } from './Charts';

const BUCKETS: Record<StaffIssueType, { icon: LucideIcon; tone: 'neg' | 'warn' | 'plum' | 'info'; blurb: string }> = {
  missing_receipt: { icon: Receipt, tone: 'warn', blurb: 'A claim with no receipt attached.' },
  duplicate_claim: { icon: Copy, tone: 'plum', blurb: 'The same expense claimed more than once.' },
  amount_mismatch: { icon: Scale, tone: 'info', blurb: 'The claim and the bank debit are different amounts.' },
  claim_not_in_bank: { icon: Landmark, tone: 'neg', blurb: 'A claim with no matching bank debit.' },
  bank_debit_no_claim: { icon: AlertTriangle, tone: 'neg', blurb: 'A staff-looking bank debit with no claim.' },
  over_limit: { icon: Wallet, tone: 'warn', blurb: 'A staff member over the spending limit you set.' },
};

const SEV_TONE: Record<Severity, string> = { high: 'neg', medium: 'warn', low: 'muted' };
const delay = (i: number) => ({ ['--d' as string]: `${i * 40}ms` }) as CSSProperties;

export function StaffReport({ report, sample, onReset }: { report: StaffCheckReport; sample: boolean; onReset: () => void }) {
  const [type, setType] = useState<StaffIssueType | 'all'>('all');
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [lang, setLang] = useState<Language>('en');
  const search = useRef<HTMLInputElement>(null);
  const s = report.summary;
  const plain = useMemo(() => plainStaffReport(report, lang), [report, lang]);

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
    return report.issues.filter(
      (issue) =>
        (type === 'all' || issue.type === type) &&
        (severity === 'all' || issue.severity === severity) &&
        (!q || `${issue.reference ?? ''} ${issue.staff ?? ''} ${issue.message}`.toLowerCase().includes(q)),
    );
  }, [report, type, severity, query]);

  const high = report.issues.filter((e) => e.severity === 'high').length;
  const medium = report.issues.filter((e) => e.severity === 'medium').length;
  const low = report.issues.length - high - medium;
  const maxAmount = Math.max(1, ...STAFF_ISSUE_TYPES.map((t) => s.issues[t].amount));
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const filtered = type !== 'all' || severity !== 'all' || query.trim() !== '';
  const current = report.issues.find((e) => e.id === selected) ?? null;

  return (
    <section className="report stack-lg" data-testid="staff-report" aria-labelledby="staff-report-title">
      <div className="report-head reveal">
        <div className="report-title-block">
          <p className="eyebrow">
            <span className="eyebrow-accent">Staff spending check</span>
          </p>
          <h1 id="staff-report-title" className="display display-sm">
            Staff spending report
          </h1>
          <p className="meta">
            <span className="mono">{report.inputs.claims}</span> claims
            <span className="sep" aria-hidden="true" />
            <span className="mono">{report.inputs.bankDebits}</span> bank debits
            <span className="sep" aria-hidden="true" />
            {report.spendingLimit === null ? 'No spending limit' : <>Limit <span className="mono">{formatNaira(report.spendingLimit)}</span> per person</>}
            {sample && <span className="pill pill-warn">Synthetic sample data</span>}
          </p>
        </div>
        <div className="actions">
          <button className="btn btn-quiet btn-sm press" onClick={() => download(`reconcile-ng-staff-${stamp}.csv`, staffIssuesToCsv(report), 'text/csv')}>
            <Download aria-hidden size={15} />
            Export CSV
          </button>
          <button className="btn btn-quiet btn-sm press" onClick={() => download(`reconcile-ng-staff-${stamp}.json`, staffReportToJson(report), 'application/json')}>
            <FileJson aria-hidden size={15} />
            Export JSON
          </button>
          <button className="btn btn-ghost btn-sm press" onClick={onReset}>
            <RotateCcw aria-hidden size={15} />
            New run
          </button>
        </div>
      </div>

      <section className="plain m-solid" data-testid="staff-plain-report">
        <div className="plain-toolbar">
          <h2 className="plain-headline" data-testid="staff-plain-headline">
            {plain.headline}
          </h2>
          <label className="lang">
            <span className="sr">Language</span>
            <select data-testid="staff-lang" value={lang} onChange={(e) => setLang(e.target.value as Language)}>
              {LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {code === 'en' ? 'English' : code === 'pcm' ? 'Nigerian Pidgin' : code === 'yo' ? 'Yorùbá' : code === 'ha' ? 'Hausa' : 'Igbo'}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-quiet btn-sm press"
            data-testid="staff-copy-whatsapp"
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
          <p className={`kpi-figure tone-${varTone(s.netVariance)}`} data-testid="staff-net-variance">
            {formatNaira(s.netVariance)}
          </p>
          <p className="muted small">Bank minus claims. Negative means claims are higher than what left the bank.</p>
        </div>
        <div className="kpi m-solid reveal" style={delay(2)}>
          <p className="eyebrow">Matched</p>
          <p className="kpi-value mono">{s.matched}</p>
          <p className="muted small">{s.matched - s.fuzzy} exact · {s.fuzzy} fuzzy</p>
        </div>
        <div className="kpi m-solid reveal" style={delay(3)}>
          <p className="eyebrow">Issues</p>
          <p className="kpi-value mono">{s.issueCount}</p>
          <SeverityBar high={high} medium={medium} low={low} />
        </div>
        <div className="kpi m-solid reveal" style={delay(4)}>
          <p className="eyebrow">Claims total</p>
          <p className="kpi-value mono">{formatNaira(s.totals.claims)}</p>
          <p className="muted small">
            matched bank debits <span className="mono">{formatNaira(s.totals.staffDebits)}</span>
          </p>
        </div>
      </div>

      {s.issueCount === 0 ? (
        <div className="balanced m-glass m-sheen reveal">
          <CheckCircle2 aria-hidden size={28} />
          <div>
            <h2>Staff spending adds up</h2>
            <p className="muted">Every claim has a receipt, matches the bank, and sits inside the limit.</p>
          </div>
        </div>
      ) : null}

      <div>
        <div className="section-head row">
          <div>
            <p className="eyebrow">Issue buckets</p>
            <h2>Where staff spending doesn&rsquo;t add up</h2>
          </div>
          {type !== 'all' && (
            <button className="btn btn-ghost btn-sm press" onClick={() => setType('all')}>
              Show all
            </button>
          )}
        </div>
        <div className="buckets buckets-staff">
          {STAFF_ISSUE_TYPES.map((t, i) => {
            const b = s.issues[t];
            const meta = BUCKETS[t];
            const Icon = meta.icon;
            return (
              <button
                key={t}
                className={`bucket tone-${meta.tone} press reveal ${type === t ? 'active' : ''} ${b.count ? 'has' : 'none'}`}
                style={delay(i + 5)}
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
                <span className="bucket-label">{STAFF_ISSUE_LABELS[t]}</span>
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

      <div className="table-card m-solid reveal">
        <div className="filters">
          <label className="search">
            <Search aria-hidden size={15} />
            <input ref={search} aria-label="Search" placeholder="Search staff, reference or message" value={query} onChange={(e) => setQuery(e.target.value)} />
            <kbd aria-hidden="true">/</kbd>
          </label>
          <select className="input" aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value as StaffIssueType | 'all')}>
            <option value="all">All types</option>
            {STAFF_ISSUE_TYPES.map((t) => (
              <option key={t} value={t}>
                {STAFF_ISSUE_LABELS[t]}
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
            {rows.length} of {report.issues.length}
          </span>
        </div>

        <div className="table-wrap">
          <table className="exceptions">
            <caption className="visually-hidden">Staff spending issues. Select a row to inspect it.</caption>
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Type</th>
                <th scope="col">Staff</th>
                <th scope="col">Reference</th>
                <th scope="col">Date</th>
                <th scope="col" className="num">Expected</th>
                <th scope="col" className="num">Actual</th>
                <th scope="col" className="num">Variance</th>
                <th scope="col">What happened</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((issue) => (
                <tr key={issue.id} className={`tone-${BUCKETS[issue.type].tone} ${selected === issue.id ? 'selected' : ''}`} onClick={() => setSelected(issue.id)}>
                  <td data-label="Severity">
                    <span className={`pill pill-${SEV_TONE[issue.severity]}`}>{issue.severity}</span>
                  </td>
                  <td data-label="Type">
                    <span className="type-name">{STAFF_ISSUE_LABELS[issue.type]}</span>
                  </td>
                  <td data-label="Staff">{issue.staff ?? '—'}</td>
                  <td data-label="Reference" className="mono">
                    <button
                      className="row-link"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelected(issue.id);
                      }}
                      aria-label={`Inspect ${issue.reference ?? STAFF_ISSUE_LABELS[issue.type]}`}
                    >
                      {issue.reference ?? '—'}
                    </button>
                  </td>
                  <td data-label="Date" className="mono">
                    {issue.date === null ? '—' : formatWat(issue.date).slice(0, 10)}
                  </td>
                  <td data-label="Expected" className="num mono">
                    {issue.expected === null ? '—' : formatNaira(issue.expected)}
                  </td>
                  <td data-label="Actual" className="num mono">
                    {issue.actual === null ? '—' : formatNaira(issue.actual)}
                  </td>
                  <td data-label="Variance" className={`num mono tone-${varTone(issue.variance)}`}>
                    {signedNaira(issue.variance)}
                  </td>
                  <td data-label="What happened" className="msg">
                    {issue.message}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr className="empty-row">
                  <td colSpan={9}>
                    <div className="empty">
                      <span className="empty-icon">
                        <Search aria-hidden size={20} />
                      </span>
                      <strong>No issues match</strong>
                      <span className="muted small">{filtered ? 'Try a different bucket, severity or search.' : 'This run produced no issues.'}</span>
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

      {current && <StaffInspector issue={current} onClose={() => setSelected(null)} />}
    </section>
  );
}

function StaffInspector({ issue, onClose }: { issue: StaffIssue; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const meta = BUCKETS[issue.type];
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
      <aside className={`inspector m-glass tone-${meta.tone}`} role="dialog" aria-modal="true" aria-labelledby="staff-inspector-title">
        <div className="inspector-head">
          <span className="bucket-icon">
            <Icon aria-hidden size={16} />
          </span>
          <div>
            <p className="eyebrow">{issue.staff ?? 'staff spending'}</p>
            <h2 id="staff-inspector-title">{STAFF_ISSUE_LABELS[issue.type]}</h2>
          </div>
          <button ref={close} className="icon-btn press" onClick={onClose} aria-label="Close inspector">
            <X aria-hidden size={16} />
          </button>
        </div>
        <div className="inspector-body">
          <div className="inspector-figure">
            <span className="eyebrow">Variance</span>
            <span className={`kpi-figure small-figure tone-${varTone(issue.variance)}`}>{signedNaira(issue.variance)}</span>
            <span className={`pill pill-${SEV_TONE[issue.severity]}`}>{issue.severity} severity</span>
          </div>
          <CompareBars expected={issue.expected} actual={issue.actual} />
          <p className="inspector-message">{issue.message}</p>
          <dl className="kv">
            <dt>Staff</dt>
            <dd>{issue.staff ?? '—'}</dd>
            <dt>Reference</dt>
            <dd className="mono copyable">{issue.reference ?? '—'}</dd>
            <dt>Date</dt>
            <dd className="mono">{issue.date === null ? '—' : formatWat(issue.date).replace('T', ' ').slice(0, 16)} WAT</dd>
            <dt>Amount involved</dt>
            <dd className="mono">{formatNaira(issue.amount)}</dd>
          </dl>
          <div>
            <p className="eyebrow">Source records</p>
            <ol className="timeline">
              {issue.records.map((r) => (
                <li key={`${r.source}:${r.id}`} className={`src-${r.source === 'claim' ? 'ledger' : 'bank'}`}>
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
      </aside>
    </>
  );
}
