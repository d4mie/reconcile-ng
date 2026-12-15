import type { LayoutImporter } from '../types';

/**
 * Paystack names the transaction fields Reference, Amount, Fees, Paid at,
 * Channel and transaction status on the transaction page:
 * https://support.paystack.com/en/articles/2130050
 * The dashboard CSV is not a fixed header row. Columns are chosen at export
 * time: https://support.paystack.com/en/articles/2124802
 * API amounts are integer kobo: https://paystack.com/docs/api/transaction/
 * Dashboard exports are major units unless the header says kobo.
 */
export const paystack: LayoutImporter = {
  id: 'paystack',
  label: 'Paystack',
  kind: 'processor',
  verified: false,
  source:
    'Field names: https://support.paystack.com/en/articles/2130050. ' +
    'The CSV header is customisable (https://support.paystack.com/en/articles/2124802), so this layout is unverified as a fixed export.',
  signature: ['reference', 'paidat', 'fees'],
  expectedColumns: ['Reference', 'Amount', 'Fees', 'Status', 'Channel', 'Customer Email', 'Paid At', 'Settlement', 'Currency'],
};
