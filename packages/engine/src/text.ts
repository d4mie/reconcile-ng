/** Reference and narration normalisation plus a small similarity score. */

export function normalizeReference(ref: string | null | undefined): string {
  if (!ref) return '';
  return ref.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const STOPWORDS = new Set([
  'THE', 'AND', 'FOR', 'FROM', 'TO', 'OF', 'NIP', 'TRF', 'TRANSFER', 'PAYMENT', 'PMT', 'REF', 'VIA', 'WEB', 'MOB', 'CR', 'DR', 'NGN',
]);

export function tokens(text: string | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!text) return out;
  for (const raw of text.toUpperCase().split(/[^A-Z0-9@._-]+/)) {
    const t = raw.replace(/^[._-]+|[._-]+$/g, '');
    if (t.length >= 3 && !STOPWORDS.has(t)) out.add(t);
  }
  return out;
}

/**
 * Tokens that identify a customer or payment on their own: emails, and
 * long tokens that contain a digit (order ids, account numbers).
 */
export function isStrongToken(t: string): boolean {
  return t.includes('@') || (t.length >= 8 && /\d/.test(t));
}

export function sharesStrongToken(a: string | null | undefined, b: string | null | undefined): boolean {
  const tb = tokens(b);
  for (const t of tokens(a)) if (isStrongToken(t) && tb.has(t)) return true;
  return false;
}

/** Jaccard similarity of token sets, 0..1. */
export function tokenSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

/** True when the normalised reference appears inside the normalised narration. */
export function narrationContainsReference(narration: string | null | undefined, ref: string | null | undefined): boolean {
  const r = normalizeReference(ref);
  if (r.length < 6) return false;
  return normalizeReference(narration).includes(r);
}
