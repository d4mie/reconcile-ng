/**
 * Money is always an integer number of kobo (1 NGN = 100 kobo).
 * Floats never touch an amount: strings are parsed digit by digit and
 * percentage maths runs on BigInt.
 */
export type Kobo = number;

export class MoneyError extends Error {
  override name = 'MoneyError';
}

export function assertKobo(value: number, label = 'amount'): Kobo {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a safe integer number of kobo, got ${value}`);
  }
  return value;
}

const NAIRA_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse a Naira amount as written in exports: "₦1,234.50", "NGN 1234.5",
 * "(2,000.00)" for negatives, "1,000.00 CR", "-50". Returns kobo.
 * Returns null for blank cells so callers can tell "empty" from "zero".
 */
export function parseNaira(input: string | null | undefined): Kobo | null {
  if (input === null || input === undefined) return null;
  let s = String(input).trim();
  if (s === '' || s === '-' || s === '--') return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/\bDR$/i.test(s)) {
    negative = true;
    s = s.replace(/\bDR$/i, '');
  }
  s = s.replace(/\bCR$/i, '');
  s = s.replace(/₦|NGN|N(?=[\d\s])/gi, '').replace(/[,\s]/g, '');
  if (s.startsWith('+')) s = s.slice(1);

  const m = NAIRA_PATTERN.exec(s);
  if (!m) throw new MoneyError(`Cannot parse Naira amount "${input}"`);
  const [, sign, whole = '0', frac = ''] = m;
  const kobo = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  assertKobo(kobo, `amount "${input}"`);
  return sign || negative ? -kobo : kobo;
}

/** Parse an amount that is already in kobo (e.g. Paystack API exports). */
export function parseKobo(input: string | null | undefined): Kobo | null {
  if (input === null || input === undefined) return null;
  const s = String(input).trim().replace(/[,\s]/g, '');
  if (s === '') return null;
  if (!/^-?\d+$/.test(s)) throw new MoneyError(`Cannot parse kobo amount "${input}"`);
  return assertKobo(Number(s), `amount "${input}"`);
}

export function naira(amount: number): Kobo {
  // Convenience for tests and config: naira(2500) === 250000. Accepts at most 2 dp.
  const k = parseNaira(amount.toFixed(2));
  if (k === null) throw new MoneyError('unreachable');
  return k;
}

/** "₦1,234.50" (or "-₦1,234.50"). */
export function formatNaira(kobo: Kobo, opts: { symbol?: boolean } = {}): string {
  assertKobo(kobo);
  const symbol = opts.symbol === false ? '' : '₦';
  const negative = kobo < 0;
  const abs = Math.abs(kobo);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (abs % 100).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${symbol}${whole}.${frac}`;
}

/** Plain decimal string for CSV export: "1234.50". */
export function koboToDecimalString(kobo: Kobo): string {
  assertKobo(kobo);
  const negative = kobo < 0;
  const abs = Math.abs(kobo);
  return `${negative ? '-' : ''}${Math.floor(abs / 100)}.${(abs % 100).toString().padStart(2, '0')}`;
}

/**
 * amount * basisPoints / 10_000, rounded half away from zero, on BigInt.
 * 150 bps = 1.5%.
 */
export function applyBasisPoints(amount: Kobo, basisPoints: number): Kobo {
  assertKobo(amount);
  if (!Number.isInteger(basisPoints)) throw new MoneyError(`basis points must be an integer, got ${basisPoints}`);
  const product = BigInt(amount) * BigInt(basisPoints);
  const denom = 10_000n;
  const negative = product < 0n;
  const abs = negative ? -product : product;
  const rounded = (abs + denom / 2n) / denom;
  return assertKobo(Number(negative ? -rounded : rounded));
}

export function sumKobo(values: readonly Kobo[]): Kobo {
  let total = 0;
  for (const v of values) total += assertKobo(v);
  return assertKobo(total);
}
