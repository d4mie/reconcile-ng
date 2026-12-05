'use client';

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

export function Uploader({ inputs, onChange, asOf, onAsOf, onReconcile, onSample, onSampleMapping, busy, error }: Props) {
  const ready = inputs.processor.length > 0 && inputs.bank && inputs.ledger;
  return (
    <section className="panel">
      <div className="sample-cta">
        <div>
          <h2>See it in 10 seconds</h2>
          <p>Runs a synthetic week of Paystack payments, transfers, a GTBank-style statement and a double-entry ledger with every kind of problem planted.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={onSample} disabled={busy} data-testid="try-sample">
            {busy ? 'Loading…' : 'Try with sample data'}
          </button>
          <button className="btn" onClick={onSampleMapping} disabled={busy} data-testid="try-mapping">
            Sample with an unfamiliar bank layout
          </button>
        </div>
      </div>

      <h2>Or use your own files</h2>
      <div className="slots">
        <Slot
          title="1. Processor export"
          hint="Paystack, Flutterwave or Monnify-style CSV. Add the transfers export too."
          files={inputs.processor}
          multiple
          onFiles={(files) => onChange({ ...inputs, processor: files })}
        />
        <Slot
          title="2. Bank statement"
          hint="GTBank, Access, Zenith, FirstBank, UBA-style or any CSV. Unknown layouts get a mapping step."
          files={inputs.bank ? [inputs.bank] : []}
          onFiles={(files) => onChange({ ...inputs, bank: files[0] ?? null })}
        />
        <Slot
          title="3. Ledger or orders"
          hint="Double-entry journal lines (account, debit, credit) or an orders export."
          files={inputs.ledger ? [inputs.ledger] : []}
          onFiles={(files) => onChange({ ...inputs, ledger: files[0] ?? null })}
        />
      </div>

      <div className="run-row">
        <label className="asof">
          As of (WAT)
          <input type="datetime-local" value={asOf} onChange={(e) => onAsOf(e.target.value)} />
          <small>Used to age pending and failed transfers. Leave blank for now.</small>
        </label>
        <button className="btn primary" disabled={!ready} onClick={onReconcile}>
          Reconcile
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Slot({ title, hint, files, multiple, onFiles }: { title: string; hint: string; files: InputFile[]; multiple?: boolean; onFiles: (f: InputFile[]) => void }) {
  async function handle(list: FileList | null) {
    if (!list?.length) return;
    onFiles(await Promise.all([...list].map(readFile)));
  }
  return (
    <label
      className={`slot ${files.length ? 'filled' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void handle(e.dataTransfer.files);
      }}
    >
      <strong>{title}</strong>
      <span className="hint">{hint}</span>
      {files.length ? (
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.name}>{f.name}</li>
          ))}
        </ul>
      ) : (
        <span className="drop">Drop CSV or click to choose</span>
      )}
      <input type="file" accept=".csv,text/csv" multiple={multiple} onChange={(e) => void handle(e.target.files)} hidden />
    </label>
  );
}
