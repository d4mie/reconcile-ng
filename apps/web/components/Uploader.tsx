'use client';

import { ArrowRight, BookOpenText, Check, CircleCheck, CreditCard, Landmark, Sparkles, TableProperties } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { InputFile } from '@reconcile-ng/engine';
import { readFile, type Inputs } from '../lib/run';

interface Props {
  inputs: Inputs;
  onChange: (i: Inputs) => void;
  asOf: string;
  onAsOf: (v: string) => void;
  onReconcile: () => void;
  onSample: () => void;
  onSampleMapping: () => void;
  busy: boolean;
  error: string | null;
}

const BUCKET_PREVIEW = ['Missing', 'Duplicates', 'Fee mismatch', 'Short settlements', 'Stuck transfers'];

export function Uploader({ inputs, onChange, asOf, onAsOf, onReconcile, onSample, onSampleMapping, busy, error }: Props) {
  const ready = inputs.processor.length > 0 && inputs.bank && inputs.ledger;
  return (
    <div className="stack">
      <section className="hero glass glass-sheen rise" aria-labelledby="hero-title">
        <HeroArt />
        <div className="hero-copy">
        <p className="eyebrow">Back-office reconciliation</p>
        <h1 id="hero-title" className="display">
          Find the naira that <span className="grad-text">didn&rsquo;t add up.</span>
        </h1>
        <p className="lede">
          Match your processor settlements, bank statement and ledger in one pass. Reconcile NG flags what is missing, doubled, short-settled, over-charged or stuck, and tells
          you the net variance in ₦.
        </p>
        <ul className="chip-row" aria-label="What it checks">
          {BUCKET_PREVIEW.map((b) => (
            <li key={b} className="chip">
              {b}
            </li>
          ))}
        </ul>
        <div className="cta-row">
          <button className="btn btn-primary press" onClick={onSample} disabled={busy} data-testid="try-sample">
            <Sparkles aria-hidden size={18} />
            {busy ? 'Loading…' : 'Try with sample data'}
          </button>
          <button className="btn btn-glass press" onClick={onSampleMapping} disabled={busy} data-testid="try-mapping">
            <TableProperties aria-hidden size={18} />
            Sample with an unfamiliar bank layout
          </button>
        </div>
        <p className="fine">A synthetic week for a fictional Lagos business, with every kind of problem planted. Runs in about a second.</p>
        </div>
      </section>

      <section className="panel glass rise" style={{ ['--d' as string]: '80ms' }} aria-labelledby="own-files">
        <div className="section-head">
          <p className="eyebrow">Your files</p>
          <h2 id="own-files">Bring your own exports</h2>
        </div>
        <div className="slots">
          <Slot
            step="01"
            icon={<CreditCard aria-hidden size={20} />}
            title="Processor export"
            hint="Paystack, Flutterwave or Monnify-style CSV. Add the transfers export too."
            files={inputs.processor}
            multiple
            onFiles={(files) => onChange({ ...inputs, processor: files })}
          />
          <Slot
            step="02"
            icon={<Landmark aria-hidden size={20} />}
            title="Bank statement"
            hint="GTBank, Access, Zenith, FirstBank, UBA-style or any CSV. Unknown layouts get a mapping step."
            files={inputs.bank ? [inputs.bank] : []}
            onFiles={(files) => onChange({ ...inputs, bank: files[0] ?? null })}
          />
          <Slot
            step="03"
            icon={<BookOpenText aria-hidden size={20} />}
            title="Ledger or orders"
            hint="Double-entry journal lines (account, debit, credit) or an orders export."
            files={inputs.ledger ? [inputs.ledger] : []}
            onFiles={(files) => onChange({ ...inputs, ledger: files[0] ?? null })}
          />
        </div>

        <div className="run-row">
          <label className="field">
            <span className="field-label">As of (WAT)</span>
            <input className="input" type="datetime-local" value={asOf} onChange={(e) => onAsOf(e.target.value)} />
            <small className="muted">Used to age pending and failed transfers. Leave blank for now.</small>
          </label>
          <button className="btn btn-primary press" disabled={!ready} onClick={onReconcile}>
            Reconcile
            <ArrowRight aria-hidden size={18} />
          </button>
        </div>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}

function Slot({
  step,
  icon,
  title,
  hint,
  files,
  multiple,
  onFiles,
}: {
  step: string;
  icon: ReactNode;
  title: string;
  hint: string;
  files: InputFile[];
  multiple?: boolean;
  onFiles: (f: InputFile[]) => void;
}) {
  const [over, setOver] = useState(false);
  async function handle(list: FileList | null) {
    if (!list?.length) return;
    onFiles(await Promise.all([...list].map(readFile)));
  }
  return (
    <label
      className={`slot press-soft ${files.length ? 'filled' : ''} ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void handle(e.dataTransfer.files);
      }}
    >
      <span className="slot-top">
        <span className="slot-icon">{icon}</span>
        <span className="slot-step">{step}</span>
      </span>
      <strong className="slot-title">{title}</strong>
      <span className="muted small">{hint}</span>
      {files.length ? (
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.name}>
              <Check aria-hidden size={14} /> {f.name}
            </li>
          ))}
        </ul>
      ) : (
        <span className="drop">Drop CSV or click to choose</span>
      )}
      <input className="visually-hidden" type="file" accept=".csv,text/csv" multiple={multiple} onChange={(e) => void handle(e.target.files)} />
    </label>
  );
}

/** Decorative: the three sources converging on one answer. Labels only, no figures. */
function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      <svg className="hero-lines" viewBox="0 0 360 360" preserveAspectRatio="none">
        <path d="M70 70 C 150 90, 160 160, 180 180" />
        <path d="M300 120 C 240 140, 210 160, 180 180" />
        <path d="M90 300 C 140 260, 160 210, 180 180" />
      </svg>
      <div className="art-card glass art-1">
        <CreditCard size={16} />
        <span>
          <b>Processor</b>
          <i>settlement batch</i>
        </span>
      </div>
      <div className="art-card glass art-2">
        <Landmark size={16} />
        <span>
          <b>Bank</b>
          <i>NIP credit</i>
        </span>
      </div>
      <div className="art-card glass art-3">
        <BookOpenText size={16} />
        <span>
          <b>Ledger</b>
          <i>Dr clearing · Cr revenue</i>
        </span>
      </div>
      <div className="art-core glass-strong">
        <CircleCheck size={22} />
        <span>Reconciled</span>
      </div>
    </div>
  );
}
