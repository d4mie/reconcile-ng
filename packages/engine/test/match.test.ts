import { describe, expect, it } from 'vitest';
import { parseDate } from '../src/dates';
import { DEFAULT_MATCHING, fuzzyScore, matchRecords, textScore, type Matchable } from '../src/match';
import { narrationContainsReference, normalizeReference, tokenSimilarity } from '../src/text';

let n = 0;
const m = (o: Partial<Matchable>): Matchable => ({ id: `m${++n}`, reference: '', amount: 1000, date: parseDate('2026-11-03 10:00'), text: '', order: n, ...o });

describe('text helpers', () => {
  it('normalises references', () => {
    expect(normalizeReference(' ojf_ab-12 ')).toBe('OJFAB12');
    expect(normalizeReference(null)).toBe('');
  });
  it('finds a reference inside a narration', () => {
    expect(narrationContainsReference('PAYSTACK/STL-PSK-20261103-01/OJA', 'stl psk 20261103 01')).toBe(true);
    expect(narrationContainsReference('anything', 'ab1')).toBe(false); // too short to trust
  });
  it('scores token overlap, ignoring banking noise words', () => {
    expect(tokenSimilarity('NIP TRF FROM ADA OKAFOR', 'ada okafor')).toBe(1);
    expect(tokenSimilarity('abc', '')).toBe(0);
  });
});

describe('matchRecords', () => {
  it('pass 1 pairs identical references regardless of case and punctuation', () => {
    const r = matchRecords([m({ reference: 'ojf_123abc' })], [m({ reference: 'OJF-123ABC', amount: 999 })]);
    expect(r.pairs).toHaveLength(1);
    expect(r.pairs[0]).toMatchObject({ method: 'reference', score: 1 });
  });

  it('a reference is used once: the second claimant stays unmatched', () => {
    const r = matchRecords([m({ reference: 'dup123' }), m({ reference: 'dup123' })], [m({ reference: 'dup123' })]);
    expect(r.pairs).toHaveLength(1);
    expect(r.unmatchedLeft).toHaveLength(1);
  });

  it('pass 2 matches on amount, date and narration', () => {
    const left = m({ reference: 'ojf_zzzzzz', text: 'ada@example.com', amount: 5000 });
    const right = m({ reference: 'ORD-1', text: 'Order ORD-1 paid by ada@example.com', amount: 5000, date: parseDate('2026-11-04 09:00') });
    const r = matchRecords([left], [right]);
    expect(r.pairs[0]?.method).toBe('fuzzy');
    expect(r.pairs[0]!.score).toBeGreaterThan(0.8);
  });

  it('refuses to pair same-amount same-day records with nothing else in common', () => {
    const r = matchRecords([m({ reference: 'aaa111', text: 'x1' })], [m({ reference: 'bbb222', text: 'y2' })]);
    expect(r.pairs).toHaveLength(0);
    expect(fuzzyScore(m({}), m({}), DEFAULT_MATCHING)).toBeCloseTo(0.6);
  });

  it('respects amount tolerance and the date window', () => {
    const a = m({ text: 'kemi@example.com' });
    expect(fuzzyScore(a, m({ text: 'kemi@example.com', amount: 1001 }), DEFAULT_MATCHING)).toBeNull();
    expect(fuzzyScore(a, m({ text: 'kemi@example.com', amount: 1001 }), { ...DEFAULT_MATCHING, amountTolerance: 1 })).not.toBeNull();
    expect(fuzzyScore(a, m({ text: 'kemi@example.com', date: parseDate('2026-11-07') }), DEFAULT_MATCHING)).toBeNull();
    expect(fuzzyScore(a, m({ text: 'kemi@example.com', date: parseDate('2026-11-06') }), DEFAULT_MATCHING)).not.toBeNull();
  });

  it('greedy assignment gives each record to its best partner', () => {
    const l1 = m({ text: 'funmi@example.com' });
    const l2 = m({ text: 'tunde@example.com' });
    const r1 = m({ text: 'paid by tunde@example.com' });
    const r2 = m({ text: 'paid by funmi@example.com' });
    const r = matchRecords([l1, l2], [r1, r2]);
    const pairs = Object.fromEntries(r.pairs.map((p) => [p.left.id, p.right.id]));
    expect(pairs).toEqual({ [l1.id]: r2.id, [l2.id]: r1.id });
  });

  it('textScore treats a quoted reference as a full hit', () => {
    expect(textScore(m({ reference: 'INV-2026-0112' }), m({ text: 'NIP TRF FROM X/INV-2026-0112' }))).toBe(1);
  });

  it('is deterministic regardless of input order', () => {
    const left = [m({ text: 'a@example.com' }), m({ text: 'b@example.com' })];
    const right = [m({ text: 'b@example.com' }), m({ text: 'a@example.com' })];
    const ids = (x: ReturnType<typeof matchRecords>) => x.pairs.map((p) => `${p.left.id}-${p.right.id}`).sort();
    expect(ids(matchRecords(left, right))).toEqual(ids(matchRecords([...left].reverse(), [...right].reverse())));
  });
});
