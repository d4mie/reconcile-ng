'use client';

import { EXCEPTION_LABELS, formatNaira, type ExceptionType, type Kobo } from '@reconcile-ng/engine';
import { compactNaira, signedNaira, varTone } from '../lib/format';

const SHORT: Record<ExceptionType, string> = {
  missing_in_ledger: 'Ledger',
  missing_in_processor: 'Processor',
  missing_in_bank: 'Bank',
  duplicate: 'Dupes',
  fee_mismatch: 'Fees',
  amount_mismatch: 'Amount',
  partial_settlement: 'Partial',
  stuck_transfer: 'Transfers',
};

interface Step {
  type: ExceptionType;
  variance: Kobo;
}

/**
 * Variance waterfall: each bucket moves the running total up (unbooked or
 * surplus cash) or down (money missing), ending at the net variance.
 */
export function Waterfall({ steps, net, active, onSelect }: { steps: Step[]; net: Kobo; active: ExceptionType | 'all'; onSelect: (t: ExceptionType) => void }) {
  const W = 640;
  const H = 250;
  const pad = { top: 22, right: 12, bottom: 34, left: 56 };
  const bars: { key: string; label: string; from: Kobo; to: Kobo; type?: ExceptionType; net?: boolean }[] = [];
  let running = 0;
  for (const s of steps) {
    bars.push({ key: s.type, label: SHORT[s.type], from: running, to: running + s.variance, type: s.type });
    running += s.variance;
  }
  bars.push({ key: 'net', label: 'Net', from: 0, to: net, net: true });

  const values = bars.flatMap((b) => [b.from, b.to]).concat(0);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) max = min + 1;
  const span = max - min;
  min -= span * 0.08;
  max += span * 0.12;
  const y = (v: Kobo) => pad.top + ((max - v) / (max - min)) * (H - pad.top - pad.bottom);
  const slot = (W - pad.left - pad.right) / bars.length;
  const bw = Math.min(44, slot * 0.58);
  const ticks = niceTicks(min, max, 4);
  const summary = `Variance waterfall. ${steps.map((s) => `${EXCEPTION_LABELS[s.type]} ${signedNaira(s.variance)}`).join(', ')}. Net ${signedNaira(net)}.`;

  return (
    <div className="chart-scroll">
      <svg className="waterfall" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        {ticks.map((t) => (
          <g key={t} className="tick">
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} />
            <text x={pad.left - 8} y={y(t) + 4} textAnchor="end">
              {compactNaira(t)}
            </text>
          </g>
        ))}
        <line className="zero-line" x1={pad.left} x2={W - pad.right} y1={y(0)} y2={y(0)} />
        {bars.map((b, i) => {
          const x = pad.left + i * slot + (slot - bw) / 2;
          const top = y(Math.max(b.from, b.to));
          const h = Math.max(2, Math.abs(y(b.from) - y(b.to)));
          const delta = b.to - b.from;
          const tone = b.net ? `net ${varTone(b.to)}` : varTone(delta);
          const next = bars[i + 1];
          const dim = active !== 'all' && b.type !== active && !b.net;
          return (
            <g
              key={b.key}
              className={`bar ${tone} ${dim ? 'dim' : ''} ${b.type ? 'clickable' : ''}`}
              style={{ ['--i' as string]: i }}
              onClick={b.type ? () => onSelect(b.type!) : undefined}
            >
              <title>{`${b.net ? 'Net variance' : EXCEPTION_LABELS[b.type!]}: ${signedNaira(b.net ? b.to : delta)}`}</title>
              <rect x={x} y={top} width={bw} height={h} rx={5} />
              <text className="bar-value" x={x + bw / 2} y={top - 6} textAnchor="middle">
                {compactNaira(b.net ? b.to : delta)}
              </text>
              <text className="bar-label" x={x + bw / 2} y={H - 12} textAnchor="middle">
                {b.label}
              </text>
              {next && !next.net && <line className="connector" x1={x + bw} x2={x + slot} y1={y(b.to)} y2={y(b.to)} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function niceTicks(min: number, max: number, count: number): number[] {
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, Math.abs(raw))));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(Math.round(v));
  return out;
}

export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  tone: string;
}

export function Donut({ segments, center, caption }: { segments: DonutSegment[]; center: string; caption: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const r = 52;
  const c = 2 * Math.PI * r;
  // Each visible segment starts where the previous one ended.
  const arcs = segments
    .filter((s) => s.value > 0)
    .map((s, i, all) => ({ ...s, len: (s.value / total) * c, start: all.slice(0, i).reduce((sum, p) => sum + (p.value / total) * c, 0) }));
  return (
    <div className="donut-wrap">
      <svg className="donut" viewBox="0 0 140 140" role="img" aria-label={`${caption}: ${segments.map((s) => `${s.label} ${s.value}`).join(', ')}`}>
        <circle cx="70" cy="70" r={r} className="donut-track" />
        {arcs.map((s) => (
          <circle
            key={s.key}
            cx="70"
            cy="70"
            r={r}
            className={`donut-seg tone-${s.tone}`}
            strokeDasharray={`${Math.max(0, s.len - 2)} ${c}`}
            strokeDashoffset={-s.start}
            transform="rotate(-90 70 70)"
          />
        ))}
        <text x="70" y="68" textAnchor="middle" className="donut-center">
          {center}
        </text>
        <text x="70" y="86" textAnchor="middle" className="donut-caption">
          {caption}
        </text>
      </svg>
      <ul className="legend">
        {segments.map((s) => (
          <li key={s.key}>
            <span className={`swatch tone-${s.tone}`} aria-hidden="true" />
            <span className="legend-label">{s.label}</span>
            <span className="legend-value mono">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Ring({ value, label }: { value: number; label: string }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const pct = Math.round(value * 100);
  return (
    <svg className="ring" width="56" height="56" viewBox="0 0 56 56" role="img" aria-label={`${pct}% ${label}`}>
      <circle cx="28" cy="28" r={r} className="ring-track" />
      <circle cx="28" cy="28" r={r} className="ring-fill" strokeDasharray={`${c * value} ${c}`} transform="rotate(-90 28 28)" />
      <text x="28" y="32" textAnchor="middle" className="ring-text">
        {pct}%
      </text>
    </svg>
  );
}

export function SeverityBar({ high, medium, low }: { high: number; medium: number; low: number }) {
  const total = high + medium + low || 1;
  return (
    <div className="sevbar" role="img" aria-label={`${high} high, ${medium} medium, ${low} low severity`}>
      <span className="sev-seg tone-neg" style={{ flexGrow: high / total }} />
      <span className="sev-seg tone-warn" style={{ flexGrow: medium / total }} />
      <span className="sev-seg tone-muted" style={{ flexGrow: low / total }} />
    </div>
  );
}

/** Expected vs actual, drawn as two bars on the same scale. */
export function CompareBars({ expected, actual }: { expected: Kobo | null; actual: Kobo | null }) {
  if (expected === null && actual === null) return null;
  const e = Math.abs(expected ?? 0);
  const a = Math.abs(actual ?? 0);
  const max = Math.max(e, a, 1);
  return (
    <div className="compare" aria-hidden="true">
      <div className="compare-row">
        <span className="compare-label">Expected</span>
        <span className="compare-track">
          <span className="compare-bar expected" style={{ width: `${(e / max) * 100}%` }} />
        </span>
        <span className="compare-value mono">{expected === null ? '—' : formatNaira(expected)}</span>
      </div>
      <div className="compare-row">
        <span className="compare-label">Actual</span>
        <span className="compare-track">
          <span className={`compare-bar actual ${a < e ? 'short' : a > e ? 'over' : 'even'}`} style={{ width: `${(a / max) * 100}%` }} />
        </span>
        <span className="compare-value mono">{actual === null ? '—' : formatNaira(actual)}</span>
      </div>
    </div>
  );
}
