import type { LayoutImporter } from '../types';

/**
 * Moniepoint business / POS transaction export. No public CSV specification
 * was found on 2026-12-15. Terminal ID plus Settlement Status is the
 * hypothesis that keeps this from grabbing a generic "reference, amount" file.
 */
export const moniepointProcessor: LayoutImporter = {
  id: 'moniepoint',
  label: 'Moniepoint',
  kind: 'processor',
  verified: false,
  source:
    'Unverified hypothesis. No public Moniepoint transaction CSV specification was found on 2026-12-15. ' +
    'Declared columns include Terminal ID and Settlement Status so a generic export is not labelled Moniepoint.',
  signature: ['terminalid', 'settlementstatus', 'transactionreference'],
  expectedColumns: ['Transaction Reference', 'Amount', 'Fee', 'Status', 'Transaction Date', 'Settlement Status', 'Terminal ID', 'Currency', 'Channel'],
  aliases: {
    reference: ['transaction reference'],
    date: ['transaction date'],
  },
};
