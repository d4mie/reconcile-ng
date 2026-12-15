/**
 * Nigeria VAT on processor fees.
 * The Finance Act 2019 raised VAT from 5% to 7.5% from 1 February 2020.
 * Paystack's published local fee (https://paystack.com/pricing) is the
 * processing fee. A separate Value Added Tax column, when present, is
 * checked at 7.5% of that fee. A single Fees column that lands on
 * fee + 7.5% is treated as VAT-inclusive rather than an overcharge.
 * Whether a given processor's Fees column already includes VAT is not
 * assumed unless one of those two shapes matches.
 */
import { applyBasisPoints, type Kobo } from '../money';

/** 7.5% in basis points. */
export const NG_VAT_BPS = 750;

export function vatOn(amount: Kobo): Kobo {
  return applyBasisPoints(amount, NG_VAT_BPS);
}

export type FeeVerdict =
  | { kind: 'ok' }
  | { kind: 'vat_inclusive' }
  | { kind: 'vat_wrong'; expectedVat: Kobo }
  | { kind: 'mismatch' };

export function judgeFee(actual: Kobo, expected: Kobo, vatColumn: Kobo | null, tolerance: Kobo): FeeVerdict {
  if (vatColumn !== null) {
    const expectedVat = vatOn(actual);
    if (Math.abs(vatColumn - expectedVat) > Math.max(tolerance, 1)) return { kind: 'vat_wrong', expectedVat };
  }
  if (Math.abs(actual - expected) <= tolerance) return { kind: 'ok' };
  if (vatColumn === null && Math.abs(actual - (expected + vatOn(expected))) <= tolerance) return { kind: 'vat_inclusive' };
  return { kind: 'mismatch' };
}
