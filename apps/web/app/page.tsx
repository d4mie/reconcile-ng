'use client';

import { useEffect, useRef, useState } from 'react';
import type { BankField, ColumnMapping, ReconcileReport } from '@reconcile-ng/engine';
import { BankMapping } from '../components/BankMapping';
import { Logo } from '../components/Logo';
import { Report, ReportSkeleton } from '../components/Report';
import { ThemeToggle } from '../components/ThemeToggle';
import { Uploader } from '../components/Uploader';
import { inspectBank, loadSamples, nowLocalInput, run, SAMPLE_AS_OF, type Inputs } from '../lib/run';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

type Step =
  | { kind: 'upload' }
  | { kind: 'loading' }
  | { kind: 'map'; headers: string[]; preview: string[][]; mapping: ColumnMapping<BankField> }
  | { kind: 'report'; report: ReconcileReport; sample: boolean };

export default function Home() {
  const [inputs, setInputs] = useState<Inputs>({ processor: [], bank: null, ledger: null });
  // Blank means "now"; resolved at click time so the static HTML never embeds a build-time clock.
  const [asOf, setAsOf] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'upload' });
  const [error, setError] = useState<string | null>(null);
  const header = useRef<HTMLElement>(null);

  // Scroll-revealed hairline under the sticky header.
  useEffect(() => {
    const onScroll = () => header.current?.toggleAttribute('data-scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  function reconcileNow(i: Inputs, at: string, mapping?: ColumnMapping<BankField>, sample = false) {
    setError(null);
    if (!i.processor.length || !i.bank || !i.ledger) {
      setError('Add a processor export, a bank statement and a ledger file.');
      setStep({ kind: 'upload' });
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
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError((e as Error).message);
      setStep({ kind: 'upload' });
    }
  }

  async function trySample(variant: 'standard' | 'unknown-bank') {
    setError(null);
    setStep({ kind: 'loading' });
    try {
      const sample = await loadSamples(basePath, variant);
      setInputs(sample);
      setAsOf(SAMPLE_AS_OF);
      reconcileNow(sample, SAMPLE_AS_OF, undefined, true);
    } catch (e) {
      setError(`Could not load the sample files. ${(e as Error).message}`);
      setStep({ kind: 'upload' });
    }
  }

  return (
    <>
      <header className="topbar" ref={header}>
        <div className="topbar-inner">
          <button className="brand" onClick={() => setStep({ kind: 'upload' })} aria-label="Reconcile NG home">
            <Logo />
            <span className="wordmark">
              Reconcile<span className="wordmark-ng">NG</span>
            </span>
          </button>
          <div className="topbar-actions">
            <span className="status-chip" title="Files are read and reconciled in this browser tab. Nothing is uploaded.">
              <span className="live-dot" aria-hidden="true" />
              <span>
                Local only<span className="hide-sm"> · files never leave this browser</span>
              </span>
            </span>
            <a className="icon-btn press" href="https://github.com/d4mie/reconcile-ng" aria-label="Source on GitHub" title="Source on GitHub">
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="currentColor">
                <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.3-1.69-1.3-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.78 1.2 1.78 1.2 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.7 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" />
              </svg>
            </a>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="shell" id="main">
        {step.kind === 'upload' && (
          <Uploader
            inputs={inputs}
            onChange={setInputs}
            asOf={asOf}
            onAsOf={setAsOf}
            onReconcile={() => reconcileNow(inputs, asOf || nowLocalInput())}
            onSample={() => trySample('standard')}
            onSampleMapping={() => trySample('unknown-bank')}
            error={error}
            onDismissError={() => setError(null)}
          />
        )}

        {step.kind === 'loading' && <ReportSkeleton />}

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
      </main>

      <footer className="foot">
        <span>Synthetic sample data only. Fee schedule and reversal windows are configurable defaults, not financial or legal advice.</span>
        <span className="foot-family">Part of the naira-ledger family, with Webhook Torture Chamber.</span>
      </footer>
    </>
  );
}
