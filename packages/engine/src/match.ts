/**
 * Two-pass, one-to-one matching used for every pair of sources.
 *
 * Pass 1 (exact): identical normalised reference.
 * Pass 2 (fuzzy): among what is left, score every pair that agrees on
 * amount (within tolerance) and falls inside the date window:
 *   score = 0.4 (amount agrees) + 0.2 * date closeness + 0.4 * text similarity
 * Text similarity is 1 when one side quotes the other's reference or both
 * share an email or long id; otherwise it is the token overlap (Jaccard).
 * Pairs at or above minScore are accepted greedily, best score first, so
 * each record is used at most once and the result is deterministic.
 * Same amount and same day alone scores 0.6, below the 0.65 default, so
 * two unrelated payments of the same size are never paired blindly.
 */
import type { Kobo } from './money';
import { calendarDaysBetween, type EpochMs } from './dates';
import { normalizeReference, sharesStrongToken, tokenSimilarity } from './text';

export interface Matchable {
  id: string;
  reference: string;
  amount: Kobo;
  date: EpochMs;
  /** Free text used for similarity: narration, description, customer email. */
  text: string;
  /** Stable ordering key (source line). */
  order: number;
}

export interface MatchingOptions {
  dateWindowDays: number;
  amountTolerance: Kobo;
  minScore: number;
}

export const DEFAULT_MATCHING: MatchingOptions = { dateWindowDays: 3, amountTolerance: 0, minScore: 0.65 };

export interface Pair<L, R> {
  left: L;
  right: R;
  method: 'reference' | 'fuzzy';
  score: number;
}

export interface MatchOutcome<L, R> {
  pairs: Pair<L, R>[];
  unmatchedLeft: L[];
  unmatchedRight: R[];
}

export function textScore(a: Matchable, b: Matchable): number {
  const ra = normalizeReference(a.reference);
  const rb = normalizeReference(b.reference);
  const ta = normalizeReference(a.text);
  const tb = normalizeReference(b.text);
  // A reference quoted inside the other side's narration is as good as a hit.
  if ((ra.length >= 6 && tb.includes(ra)) || (rb.length >= 6 && ta.includes(rb))) return 1;
  const left = `${a.reference} ${a.text}`;
  const right = `${b.reference} ${b.text}`;
  // So is a shared customer email or long order/account number.
  if (sharesStrongToken(left, right)) return 1;
  return tokenSimilarity(left, right);
}

export function fuzzyScore(a: Matchable, b: Matchable, opts: MatchingOptions): number | null {
  if (Math.abs(a.amount - b.amount) > opts.amountTolerance) return null;
  const days = calendarDaysBetween(a.date, b.date);
  if (days > opts.dateWindowDays) return null;
  const dateCloseness = 1 - days / (opts.dateWindowDays + 1);
  return 0.4 + 0.2 * dateCloseness + 0.4 * textScore(a, b);
}

export function matchRecords<L extends Matchable, R extends Matchable>(
  left: readonly L[],
  right: readonly R[],
  opts: MatchingOptions = DEFAULT_MATCHING,
): MatchOutcome<L, R> {
  const pairs: Pair<L, R>[] = [];
  const usedL = new Set<string>();
  const usedR = new Set<string>();

  // Pass 1: exact reference. First unused right-hand record wins, in source order.
  const rightByRef = new Map<string, R[]>();
  for (const r of [...right].sort((a, b) => a.order - b.order)) {
    const key = normalizeReference(r.reference);
    if (!key) continue;
    rightByRef.set(key, [...(rightByRef.get(key) ?? []), r]);
  }
  for (const l of [...left].sort((a, b) => a.order - b.order)) {
    const key = normalizeReference(l.reference);
    const r = key ? rightByRef.get(key)?.find((c) => !usedR.has(c.id)) : undefined;
    if (r) {
      pairs.push({ left: l, right: r, method: 'reference', score: 1 });
      usedL.add(l.id);
      usedR.add(r.id);
    }
  }

  // Pass 2: fuzzy, greedy by score.
  const candidates: Pair<L, R>[] = [];
  for (const l of left) {
    if (usedL.has(l.id)) continue;
    for (const r of right) {
      if (usedR.has(r.id)) continue;
      const score = fuzzyScore(l, r, opts);
      if (score !== null && score >= opts.minScore) candidates.push({ left: l, right: r, method: 'fuzzy', score: round3(score) });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.left.order - b.left.order || a.right.order - b.right.order);
  for (const c of candidates) {
    if (usedL.has(c.left.id) || usedR.has(c.right.id)) continue;
    pairs.push(c);
    usedL.add(c.left.id);
    usedR.add(c.right.id);
  }

  return {
    pairs,
    unmatchedLeft: left.filter((l) => !usedL.has(l.id)),
    unmatchedRight: right.filter((r) => !usedR.has(r.id)),
  };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
