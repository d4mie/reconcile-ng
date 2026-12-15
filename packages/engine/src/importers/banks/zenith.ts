import type { LayoutImporter } from '../types';

/** No public Zenith Bank CSV specification. */
export const zenith: LayoutImporter = {
  id: 'zenith',
  label: 'Zenith',
  kind: 'bank',
  verified: false,
  source:
    'Unverified. No public Zenith Bank statement CSV specification was found. ' +
    'Declared columns: Date Posted, Description, Debit, Credit, Value Date, Balance.',
  signature: ['dateposted', 'description', 'debit', 'credit', 'balance'],
  expectedColumns: ['Date Posted', 'Description', 'Debit', 'Credit', 'Value Date', 'Balance'],
};
