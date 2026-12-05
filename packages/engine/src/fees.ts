/**
 * Config-driven processor fee schedule.
 *
 * fee = min(cap, round(amount * percentBps / 10_000) + flat)
 * where flat is dropped when amount < flatWaivedBelow.
 * All values are kobo or basis points, so the maths is exact.
 */
import { applyBasisPoints, assertKobo, type Kobo } from './money';
import type { CardScope, ProcessorTransaction, Provider } from './types';

export interface FeeRule {
  id: string;
  provider: Provider;
  /** Channel names as they appear in exports (lower-cased), or "*". */
  channels: string[];
  scope: CardScope | '*';
  percentBps: number;
  flat: Kobo;
  /** Flat fee is not charged when amount is strictly below this. */
  flatWaivedBelow: Kobo | null;
  cap: Kobo | null;
  /** Where the numbers came from. Shown in reports so nobody mistakes config for fact. */
  source: string;
  checkedOn?: string | null;
}

export interface FeeSchedule {
  name: string;
  /** Differences up to this many kobo are treated as rounding, not mismatches. */
  tolerance: Kobo;
  rules: FeeRule[];
}

export function computeFee(rule: FeeRule, amount: Kobo): Kobo {
  assertKobo(amount);
  if (amount <= 0) return 0;
  let fee = applyBasisPoints(amount, rule.percentBps);
  const waived = rule.flatWaivedBelow !== null && amount < rule.flatWaivedBelow;
  if (!waived) fee += rule.flat;
  if (rule.cap !== null) fee = Math.min(fee, rule.cap);
  return fee;
}

export function findFeeRule(schedule: FeeSchedule, txn: Pick<ProcessorTransaction, 'provider' | 'channel' | 'scope'>): FeeRule | null {
  const channel = txn.channel.toLowerCase();
  const candidates = schedule.rules.filter(
    (r) =>
      r.provider === txn.provider &&
      (r.scope === '*' || r.scope === txn.scope) &&
      (r.channels.includes('*') || r.channels.includes(channel)),
  );
  // Most specific rule wins: explicit channel beats wildcard, explicit scope beats wildcard.
  candidates.sort((a, b) => specificity(b, channel) - specificity(a, channel));
  return candidates[0] ?? null;
}

function specificity(r: FeeRule, channel: string): number {
  return (r.channels.includes(channel) ? 2 : 0) + (r.scope === '*' ? 0 : 1);
}

export function validateFeeSchedule(input: unknown): FeeSchedule {
  const s = input as FeeSchedule;
  if (!s || typeof s !== 'object' || !Array.isArray(s.rules)) throw new Error('Fee schedule must have a rules array');
  assertKobo(s.tolerance ?? 0, 'tolerance');
  for (const r of s.rules) {
    if (!r.id || !r.provider || !Array.isArray(r.channels)) throw new Error(`Fee rule ${JSON.stringify(r)} needs id, provider and channels`);
    if (!Number.isInteger(r.percentBps) || r.percentBps < 0) throw new Error(`Fee rule ${r.id}: percentBps must be a non-negative integer`);
    assertKobo(r.flat, `${r.id}.flat`);
    if (r.cap !== null) assertKobo(r.cap, `${r.id}.cap`);
    if (r.flatWaivedBelow !== null) assertKobo(r.flatWaivedBelow, `${r.id}.flatWaivedBelow`);
    if (!r.source) throw new Error(`Fee rule ${r.id} must cite a source`);
  }
  return { name: s.name ?? 'custom', tolerance: s.tolerance ?? 0, rules: s.rules };
}

/**
 * Default schedule. Paystack Nigeria local pricing as publicly listed
 * (1.5% + NGN 100, NGN 100 waived under NGN 2,500, capped at NGN 2,000).
 * Re-check paystack.com/pricing before relying on it; override with --fees.
 * No defaults are shipped for Flutterwave or Monnify because their
 * pricing was not verified; add rules in your own config.
 */
export const DEFAULT_FEE_SCHEDULE: FeeSchedule = {
  name: 'default',
  tolerance: 0,
  rules: [
    {
      id: 'paystack-ng-local',
      provider: 'paystack',
      channels: ['*'],
      scope: 'local',
      percentBps: 150,
      flat: 10_000,
      flatWaivedBelow: 250_000,
      cap: 200_000,
      source: 'https://paystack.com/pricing (Nigeria, local transactions). Verify before use.',
      checkedOn: null,
    },
  ],
};
