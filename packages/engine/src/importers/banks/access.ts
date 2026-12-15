import type { LayoutImporter } from '../types';

/** No public Access Bank CSV specification. */
export const access: LayoutImporter = {
  id: 'access',
  label: 'Access',
  kind: 'bank',
  verified: false,
  source:
    'Unverified. No public Access Bank statement CSV specification was found. ' +
    'Declared columns: Posted Date, Value Date, Description, Debit, Credit, Balance.',
  signature: ['posteddate', 'valuedate', 'description', 'debit', 'credit'],
  expectedColumns: ['Posted Date', 'Value Date', 'Description', 'Debit', 'Credit', 'Balance'],
};
