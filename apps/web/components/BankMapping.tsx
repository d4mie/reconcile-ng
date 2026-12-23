'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { missingBankFields, type BankField, type ColumnMapping } from '@reconcile-ng/engine';

const FIELDS: { field: BankField; label: string; required?: boolean }[] = [
  { field: 'date', label: 'Transaction date', required: true },
  { field: 'narration', label: 'Narration / remarks', required: true },
  { field: 'credit', label: 'Credit (money in)' },
  { field: 'debit', label: 'Debit (money out)' },
  { field: 'amount', label: 'Single amount column (if no credit/debit)' },
  { field: 'drcr', label: 'DR/CR indicator' },
  { field: 'reference', label: 'Bank reference' },
  { field: 'valueDate', label: 'Value date' },
  { field: 'balance', label: 'Balance' },
];

interface Props {
  fileName: string;
  headers: string[];
  preview: string[][];
  initial: ColumnMapping<BankField>;
  onApply: (m: ColumnMapping<BankField>) => void;
  onCancel: () => void;
  error: string | null;
  side?: 'in' | 'out';
}

export function BankMapping({ fileName, headers, preview, initial, onApply, onCancel, error, side = 'in' }: Props) {
  const [mapping, setMapping] = useState<ColumnMapping<BankField>>(initial);
  const missing = missingBankFields(mapping, side);

  return (
    <section className="panel m-glass m-sheen reveal" aria-labelledby="map-title">
      <div className="section-head">
        <p className="eyebrow">Step 2 of 3 · Column mapping</p>
        <h2 id="map-title">Map your bank columns</h2>
        <p className="muted">
          We did not recognise the layout of <strong className="text">{fileName}</strong>. Tell us which column is which. You need a date, a narration and either a{' '}
          {side === 'out' ? 'debit (money out)' : 'credit'} column or a single amount column.
        </p>
      </div>

      <div className="preview m-inset">
        <table>
          <caption className="visually-hidden">First rows of {fileName}</caption>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.map((row, i) => (
              <tr key={i}>
                {headers.map((h, j) => (
                  <td key={h}>{row[j]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mapping-grid">
        {FIELDS.map(({ field, label, required }) => {
          const set = Boolean(mapping[field]);
          return (
            <label key={field} className={`field map-field ${set ? 'is-set' : ''}`}>
              <span className="field-label">
                {label}
                {required && <span className="req"> *</span>}
              </span>
              <select className="input" aria-label={label} value={mapping[field] ?? ''} onChange={(e) => setMapping({ ...mapping, [field]: e.target.value || undefined })}>
                <option value="">(none)</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>

      <p className="muted small" aria-live="polite">
        {missing.length > 0 ? `Still needed: ${missing.join(', ')}` : 'All required columns mapped.'}
      </p>
      {error && (
        <p className="banner banner-neg" role="alert">
          {error}
        </p>
      )}
      <div className="run-row">
        <button className="btn btn-quiet btn-lg press" onClick={onCancel}>
          <ArrowLeft aria-hidden size={18} />
          Back
        </button>
        <button className="btn btn-primary btn-lg press" disabled={missing.length > 0} onClick={() => onApply(mapping)}>
          {side === 'out' ? 'Apply mapping and check spending' : 'Apply mapping and reconcile'}
          <ArrowRight aria-hidden size={18} />
        </button>
      </div>
    </section>
  );
}
