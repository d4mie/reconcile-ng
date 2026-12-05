import { formatNaira, type Kobo } from '@reconcile-ng/engine';

/** ₦1.2m / ₦845k / ₦900 for chart labels. Exact figures stay in tables. */
export function compactNaira(kobo: Kobo): string {
  const sign = kobo < 0 ? '-' : '';
  const naira = Math.abs(kobo) / 100;
  if (naira >= 1_000_000) return `${sign}₦${(naira / 1_000_000).toFixed(naira >= 10_000_000 ? 0 : 1)}m`;
  if (naira >= 1_000) return `${sign}₦${(naira / 1_000).toFixed(naira >= 100_000 ? 0 : 1)}k`;
  return `${sign}₦${naira.toFixed(0)}`;
}

export function signedNaira(kobo: Kobo): string {
  return kobo > 0 ? `+${formatNaira(kobo)}` : formatNaira(kobo);
}

export const varTone = (k: Kobo) => (k < 0 ? 'neg' : k > 0 ? 'warn' : 'zero');
