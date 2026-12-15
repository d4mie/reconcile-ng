import type { LayoutImporter } from '../types';

/**
 * Flutterwave's transaction API uses tx_ref, flw_ref, amount, app_fee,
 * status, payment_type and created_at. The old verify-transaction docs URL
 * returned 404 on 2026-12-15, and no official dashboard CSV header row was
 * found, so this mapping is unverified.
 */
export const flutterwave: LayoutImporter = {
  id: 'flutterwave',
  label: 'Flutterwave',
  kind: 'processor',
  verified: false,
  source:
    'Declared from Flutterwave API field names (tx_ref, flw_ref, amount, app_fee, status, payment_type, created_at). ' +
    'No official CSV header row was confirmed on 2026-12-15 (developer.flutterwave.com/reference/verify-transaction returned 404).',
  signature: ['txref', 'flwref', 'appfee'],
  expectedColumns: ['tx_ref', 'flw_ref', 'amount', 'app_fee', 'status', 'payment_type', 'created_at', 'currency', 'customer_email'],
};
