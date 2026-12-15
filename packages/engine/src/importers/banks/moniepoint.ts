import type { LayoutImporter } from '../types';

/**
 * Moniepoint business account statement. No public CSV specification was
 * found on 2026-12-15. Session ID is required so a generic debit/credit
 * file is not labelled Moniepoint.
 */
export const moniepointBank: LayoutImporter = {
  id: 'moniepoint',
  label: 'Moniepoint',
  kind: 'bank',
  verified: false,
  source:
    'Unverified hypothesis. No public Moniepoint statement CSV specification was found on 2026-12-15. ' +
    'Declared columns include Session ID, which a real export may not use.',
  signature: ['transactiondate', 'narration', 'sessionid', 'debit', 'credit'],
  expectedColumns: ['Transaction Date', 'Narration', 'Debit', 'Credit', 'Balance', 'Reference', 'Session ID'],
};
