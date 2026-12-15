import type { LayoutImporter } from '../types';

/** No public UBA CSV specification. */
export const uba: LayoutImporter = {
  id: 'uba',
  label: 'UBA',
  kind: 'bank',
  verified: false,
  source:
    'Unverified. No public UBA statement CSV specification was found. ' +
    'Declared columns: Tran Date, Value Date, Narration, Chq No, Debit, Credit, Balance.',
  signature: ['trandate', 'narration', 'chqno', 'debit', 'credit'],
  expectedColumns: ['Tran Date', 'Value Date', 'Narration', 'Chq No', 'Debit', 'Credit', 'Balance'],
};
