import type { LayoutImporter } from '../types';

/**
 * Monnify transaction objects use paymentReference, amountPaid, totalPayable,
 * settlementAmount, paymentStatus, paymentMethod and paidOn. The docs host
 * refused a fetch on 2026-12-15, and the dashboard CSV header was not
 * confirmed, so this mapping is unverified.
 */
export const monnify: LayoutImporter = {
  id: 'monnify',
  label: 'Monnify',
  kind: 'processor',
  verified: false,
  source:
    'Declared from Monnify API field names (payment reference, amount paid, amount payable, payment status, completed on, settlement reference). ' +
    'No official CSV header row was confirmed on 2026-12-15.',
  signature: ['paymentreference', 'amountpayable', 'completedon'],
  expectedColumns: [
    'Transaction Reference',
    'Payment Reference',
    'Amount Paid',
    'Amount Payable',
    'Payment Status',
    'Payment Method',
    'Completed On',
    'Settlement Reference',
    'Currency',
  ],
};
