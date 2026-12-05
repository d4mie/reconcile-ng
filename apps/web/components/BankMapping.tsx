'use client';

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
}

export function BankMapping({ fileName, headers, preview, initial, onApply, onCancel, error }: Props) {
  const [mapping, setMapping] = useState<ColumnMapping<BankField>>(initial);
  const missing = missingBankFields(mapping);

  return (
    <section className="panel">
      <h2>Map your bank columns</h2>
      <p>
        We did not recognise the layout of <strong>{fileName}</strong>. Tell us which column is which. You need a date, a narration and either a credit column or a single
        amount column.
      </p>

      <div className="preview">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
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
        {FIELDS.map(({ field, label, required }) => (
          <label key={field}>
            <span>
              {label}
              {required && <span className="req"> *</span>}
            </span>
            <select
              aria-label={label}
              value={mapping[field] ?? ''}
              onChange={(e) => setMapping({ ...mapping, [field]: e.target.value || undefined })}
            >
              <option value="">(none)</option>
              {headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      {missing.length > 0 && <p className="muted">Still needed: {missing.join(', ')}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="run-row">
        <button className="btn" onClick={onCancel}>
          Back
        </button>
        <button className="btn primary" disabled={missing.length > 0} onClick={() => onApply(mapping)}>
          Apply mapping and reconcile
        </button>
      </div>
    </section>
  );
}
