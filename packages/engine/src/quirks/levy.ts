/**
 * Electronic Money Transfer Levy.
 * The Finance Act 2020 (Nigeria) replaced the ₦50 stamp duty on electronic
 * transfers with an Electronic Money Transfer Levy of ₦50 on electronic
 * transfers of ₦10,000 and above. Banks still narrate the debit as
 * "STAMP DUTY", "EMTL" or "ELECTRONIC MONEY TRANSFER LEVY".
 */
import type { Kobo } from '../money';

/** ₦50 in kobo. */
export const EMTL_KOBO: Kobo = 5_000;
/** ₦10,000 in kobo. Transfers at or above this attract the levy. */
export const EMTL_THRESHOLD_KOBO: Kobo = 1_000_000;

const LEVY = /\b(EMTL|E\.M\.T\.L|STAMP\s*DUTY|ELECTRONIC\s+MONEY\s+TRANSFER(?:\s+LEVY)?|FGN\s+ELECTRONIC\s+MONEY)\b/i;

export function isLevyNarration(text: string | null | undefined): boolean {
  return LEVY.test(text ?? '');
}

export function isExpectedLevy(amount: Kobo): boolean {
  return amount === EMTL_KOBO;
}
