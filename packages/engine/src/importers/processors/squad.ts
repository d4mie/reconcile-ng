import type { LayoutImporter } from '../types';

/**
 * Squad (GTCO). No CSV specification could be retrieved on 2026-12-15
 * (docs.squadco.com timed out). The declared headers follow field names
 * seen in Squad verify-transaction examples: transaction_ref,
 * transaction_status, transaction_amount, merchant_amount. Hypothesis only.
 */
export const squad: LayoutImporter = {
  id: 'squad',
  label: 'Squad',
  kind: 'processor',
  verified: false,
  source:
    'Unverified hypothesis. Squad verify-transaction examples use transaction_ref, transaction_status, transaction_amount and merchant_amount. ' +
    'No official CSV header was confirmed on 2026-12-15.',
  signature: ['transactionref', 'transactionstatus', 'merchantamount'],
  expectedColumns: ['transaction_ref', 'transaction_status', 'transaction_amount', 'merchant_amount', 'email', 'created_at', 'currency', 'channel'],
  aliases: {
    reference: ['transaction ref'],
    amount: ['transaction amount'],
    net: ['merchant amount'],
    status: ['transaction status'],
  },
};
