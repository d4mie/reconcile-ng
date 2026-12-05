'use client';

import { AlertTriangle, ArrowRight, BookOpenText, Check, CreditCard, GitCompareArrows, Landmark, ScanSearch, Sparkles, TableProperties, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { InputFile } from '@reconcile-ng/engine';
import { readFile, type Inputs } from '../lib/run';
import { HeroFlow } from './HeroFlow';
import { MagneticButton } from './Magnetic';

interface Props {
  inputs: Inputs;
  onChange: (i: Inputs) => void;
  asOf: string;
  onAsOf: (v: string) => void;
  onReconcile: () => void;
  onSample: () => void;
  onSampleMapping: () => void;
  error: string | null;
  onDismissError: () => void;
}

const STEPS = [
  { icon: ScanSearch, title: 'Parse', body: 'Reads Paystack, Flutterwave and Monnify-style exports, Nigerian bank layouts and double-entry journals. Integer kobo, WAT dates.' },
  { icon: GitCompareArrows, title: 'Match', body: 'Exact on reference first, then scored on amount, date window and narration. Every record is used once.' },
  { icon: AlertTriangle, title: 'Flag', body: 'Missing, duplicate, fee, amount, partial-settlement and stuck-transfer exceptions, with the variance in naira.' },
];

export function Uploader({ inputs, onChange, asOf, onAsOf, onReconcile, onSample, onSampleMapping, error, onDismissError }: Props) {
  const ready = inputs.processor.length > 0 && inputs.bank && inputs.ledger;
  return (
    <div className="stack-lg">
      {error && (
        <div className="banner banner-neg reveal" role="alert">
          <AlertTriangle aria-hidden size={18} className="banner-icon" />
          <div className="banner-body">
            <strong>That run didn&rsquo;t go through</strong>
            <span>{error}</span>
          </div>
          <div className="banner-actions">
            <button className="btn btn-quiet btn-sm press" onClick={onSample}>
              Use sample data
            </button>
            <button className="icon-btn press" onClick={onDismissError} aria-label="Dismiss">
              <X aria-hidden size={16} />
            </button>
          </div>
        </div>
      )}

      <section className="hero m-glass m-sheen reveal" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-accent">Back-office reconciliation</span> · Nigeria
          </p>
          <h1 id="hero-title" className="display">
            Find the naira that <span className="grad-text">didn&rsquo;t add up.</span>
          </h1>
          <p className="lede">
            Match processor settlements, the bank statement and your ledger in one pass. Reconcile NG flags what is missing, doubled, short-settled, over-charged or stuck,
            and puts a number on it.
          </p>
          <div className="cta-row">
            <MagneticButton className="btn btn-primary btn-lg press" onClick={onSample} data-testid="try-sample">
              <Sparkles aria-hidden size={18} />
              Try with sample data
            </MagneticButton>
            <button className="btn btn-quiet btn-lg press" onClick={onSampleMapping} data-testid="try-mapping">
              <TableProperties aria-hidden size={18} />
              Sample with an unfamiliar bank layout
            </button>
          </div>
          <p className="fine">A synthetic week for a fictional Lagos business, with every kind of problem planted. Runs in about a second, in this tab.</p>
        </div>
        <HeroFlow />
      </section>

      <ol className="steps" aria-label="How it works">
        {STEPS.map(({ icon: Icon, title, body }, i) => (
          <li key={title} className="step m-solid reveal" style={{ ['--d' as string]: `${120 + i * 70}ms` }}>
            <span className="step-icon">
              <Icon aria-hidden size={18} />
            </span>
            <span className="step-index mono">0{i + 1}</span>
            <strong>{title}</strong>
            <p>{body}</p>
          </li>
        ))}
      </ol>

      <section className="panel m-solid reveal" style={{ ['--d' as string]: '320ms' }} aria-labelledby="own-files">
        <div className="section-head">
          <p className="eyebrow">Your files</p>
          <h2 id="own-files">Bring your own exports</h2>
          <p className="muted small">Nothing is uploaded. Files are read by this page and stay on your machine.</p>
        </div>
        <div className="slots">
          <Slot
            step="01"
            icon={<CreditCard aria-hidden size={18} />}
            title="Processor export"
            hint="Paystack, Flutterwave or Monnify-style CSV. Add the transfers export too."
            files={inputs.processor}
            multiple
            onFiles={(files) => onChange({ ...inputs, processor: files })}
          />
          <Slot
            step="02"
            icon={<Landmark aria-hidden size={18} />}
            title="Bank statement"
            hint="GTBank, Access, Zenith, FirstBank, UBA-style or any CSV. Unknown layouts get a mapping step."
            files={inputs.bank ? [inputs.bank] : []}
            onFiles={(files) => onChange({ ...inputs, bank: files[0] ?? null })}
          />
          <Slot
            step="03"
            icon={<BookOpenText aria-hidden size={18} />}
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
          <button className="btn btn-primary btn-lg press" disabled={!ready} onClick={onReconcile}>
            Reconcile
            <ArrowRight aria-hidden size={18} />
          </button>
        </div>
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
      className={`slot ${files.length ? 'filled' : ''} ${over ? 'over' : ''}`}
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
        <span className="slot-step mono">{step}</span>
      </span>
      <strong className="slot-title">{title}</strong>
      <span className="muted small">{hint}</span>
      {files.length ? (
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.name}>
              <Check aria-hidden size={14} /> <span className="mono">{f.name}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="drop">
          <span className="drop-kbd">Drop CSV</span> or click to choose
        </span>
      )}
      <input className="visually-hidden" type="file" accept=".csv,text/csv" multiple={multiple} onChange={(e) => void handle(e.target.files)} />
    </label>
  );
}
