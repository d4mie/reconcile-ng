'use client';

import { useState } from 'react';
import type { BankField, ColumnMapping, ReconcileReport } from '@reconcile-ng/engine';
import { BankMapping } from '../components/BankMapping';
import { Report } from '../components/Report';
import { Uploader } from '../components/Uploader';
import { inspectBank, loadSamples, nowLocalInput, run, SAMPLE_AS_OF, type Inputs } from '../lib/run';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

type Step = { kind: 'upload' } | { kind: 'map'; headers: string[]; preview: string[][]; mapping: ColumnMapping<BankField> } | { kind: 'report'; report: ReconcileReport; sample: boolean };

export default function Home() {
  const [inputs, setInputs] = useState<Inputs>({ processor: [], bank: null, ledger: null });
  // Blank means "now"; resolved at click time so the static HTML never embeds a build-time clock.
  const [asOf, setAsOf] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'upload' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reconcileNow(i: Inputs, at: string, mapping?: ColumnMapping<BankField>, sample = false) {
    setError(null);
    if (!i.processor.length || !i.bank || !i.ledger) {
      setError('Add a processor export, a bank statement and a ledger file.');
      return;
    }
    if (!at) {
      setError('Choose an as-of date and time.');
      return;
    }
    const inspected = inspectBank(i.bank, mapping);
    if (!inspected.layout.ok) {
      setStep({ kind: 'map', headers: inspected.headers, preview: inspected.preview, mapping: inspected.layout.mapping });
      return;
    }
    try {
      const report = run({ processor: i.processor, bank: i.bank, ledger: i.ledger }, at, mapping);
      setStep({ kind: 'report', report, sample });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function trySample(variant: 'standard' | 'unknown-bank') {
    setBusy(true);
    try {
      const sample = await loadSamples(basePath, variant);
      setInputs(sample);
      setAsOf(SAMPLE_AS_OF);
      reconcileNow(sample, SAMPLE_AS_OF, undefined, true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <h1>
            Reconcile <span className="accent">NG</span>
          </h1>
          <p className="tagline">Match processor settlements, bank statements and your ledger. Find what is missing, doubled, short or stuck.</p>
        </div>
        <span className="badge local" title="Files are read and reconciled in this browser tab. Nothing is uploaded.">
          Local only · files never leave this browser
        </span>
      </header>

      {step.kind === 'upload' && (
        <Uploader
          inputs={inputs}
          onChange={setInputs}
          asOf={asOf}
          onAsOf={setAsOf}
          onReconcile={() => reconcileNow(inputs, asOf || nowLocalInput())}
          onSample={() => trySample('standard')}
          onSampleMapping={() => trySample('unknown-bank')}
          busy={busy}
          error={error}
        />
      )}

      {step.kind === 'map' && (
        <BankMapping
          fileName={inputs.bank?.name ?? 'bank statement'}
          headers={step.headers}
          preview={step.preview}
          initial={step.mapping}
          onCancel={() => setStep({ kind: 'upload' })}
          onApply={(mapping) => reconcileNow(inputs, asOf || nowLocalInput(), mapping, inputs.bank?.name.startsWith('unknown-bank') ?? false)}
          error={error}
        />
      )}

      {step.kind === 'report' && <Report report={step.report} sample={step.sample} onReset={() => setStep({ kind: 'upload' })} />}

      <footer className="foot">
        Synthetic sample data only. Fee schedule and reversal windows are configurable defaults, not financial or legal advice.
      </footer>
    </main>
  );
}
