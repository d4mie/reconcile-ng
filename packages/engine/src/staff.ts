/**
 * Staff spending check. Pure: the same claims, bank lines and limit always
 * produce the same report. Looks at money going OUT, not settlements coming in.
 *
 *   1. Claims with no receipt
 *   2. Duplicate claims
 *   3. Claims matched to bank debits (amount, missing either side)
 *   4. Optional per-staff spending limit
 */
import { formatNaira, type Kobo } from './money';
import { DEFAULT_MATCHING, matchRecords, type Matchable, type MatchingOptions } from './match';
import { isLevyNarration } from './quirks/levy';
import { narrationQuotes, quotedKnownReference } from './quirks/narration-match';
import { normalizeReference } from './text';
import type { StaffClaim } from './adapters/claims';
import type { BankLine, Severity } from './types';
import type { DroppedRows } from './reconcile';
import { EMPTY_DROPPED } from './reconcile';

export type StaffIssueType =
  | 'missing_receipt'
  | 'duplicate_claim'
  | 'amount_mismatch'
  | 'claim_not_in_bank'
  | 'bank_debit_no_claim'
  | 'over_limit';

export const STAFF_ISSUE_TYPES: readonly StaffIssueType[] = [
  'missing_receipt',
  'duplicate_claim',
  'amount_mismatch',
  'claim_not_in_bank',
  'bank_debit_no_claim',
  'over_limit',
];

export const STAFF_ISSUE_LABELS: Record<StaffIssueType, string> = {
  missing_receipt: 'No receipt',
  duplicate_claim: 'Duplicate claim',
  amount_mismatch: 'Amount mismatch',
  claim_not_in_bank: 'Claim not in bank',
  bank_debit_no_claim: 'Bank debit with no claim',
  over_limit: 'Over spending limit',
};

export interface StaffRecordRef {
  source: 'claim' | 'bank';
  id: string;
  reference: string | null;
  line: number | null;
}

export interface StaffIssue {
  id: string;
  type: StaffIssueType;
  severity: Severity;
  staff: string | null;
  reference: string | null;
  date: number | null;
  amount: Kobo;
  expected: Kobo | null;
  actual: Kobo | null;
  /** Bank minus claim. Negative means the claim is higher than what left the bank. */
  variance: Kobo;
  message: string;
  records: StaffRecordRef[];
}

export interface StaffMatch {
  id: string;
  method: 'reference' | 'fuzzy';
  score: number;
  reference: string | null;
  amount: Kobo;
  records: StaffRecordRef[];
}

export interface StaffBucket {
  count: number;
  amount: Kobo;
  variance: Kobo;
}

export interface StaffSummary {
  matched: number;
  fuzzy: number;
  issues: Record<StaffIssueType, StaffBucket>;
  issueCount: number;
  netVariance: Kobo;
  totals: { claims: Kobo; bankDebits: Kobo; staffDebits: Kobo };
}

export interface StaffCheckOptions {
  /** Per-staff spending limit in kobo. Null or omitted skips the limit check. */
  spendingLimit?: Kobo | null;
  matching?: Partial<MatchingOptions>;
}

export interface StaffCheckInput {
  claims: readonly StaffClaim[];
  bank: readonly BankLine[];
  hasReceiptColumn?: boolean;
}

export interface StaffCheckReport {
  kind: 'staff_spending';
  spendingLimit: Kobo | null;
  inputs: { claims: number; bankLines: number; bankDebits: number };
  summary: StaffSummary;
  matches: StaffMatch[];
  issues: StaffIssue[];
  warnings: string[];
  dropped: DroppedRows;
}

const STAFF_WORDS = /\b(EXPENSE|CLAIM|REIMBURSE(?:MENT)?|PETTY\s*CASH|STAFF)\b/i;

export function checkStaffSpending(input: StaffCheckInput, options: StaffCheckOptions = {}): StaffCheckReport {
  const matching: MatchingOptions = { ...DEFAULT_MATCHING, ...options.matching };
  const limit = options.spendingLimit ?? null;
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0)) {
    throw new Error('Spending limit must be a whole number of kobo, zero or more.');
  }

  const issues: StaffIssue[] = [];
  const matches: StaffMatch[] = [];
  const warnings: string[] = [];
  const raise = (issue: Omit<StaffIssue, 'id'>) => {
    const id = [issue.type, ...issue.records.map((r) => `${r.source}:${r.id}`), issue.staff ?? ''].join('|');
    issues.push({ ...issue, id });
  };

  const hasReceiptColumn = input.hasReceiptColumn ?? input.claims.some((c) => c.receipt !== null);
  if (!hasReceiptColumn) {
    warnings.push('This claims file has no receipt column, so claims with no receipt were not checked. Add a Receipt column (yes or no) to run that check.');
  } else {
    for (const claim of input.claims) {
      if (claim.receipt === false) {
        raise({
          type: 'missing_receipt',
          severity: 'medium',
          staff: claim.staff,
          reference: claim.reference,
          date: claim.date,
          amount: claim.amount,
          expected: claim.amount,
          actual: claim.amount,
          variance: 0,
          message: `${claim.staff} claimed ${formatNaira(claim.amount)}${claim.reference ? ` for ${claim.reference}` : ''} with no receipt.`,
          records: [claimRef(claim)],
        });
      }
    }
  }

  const uniqueClaims = dedupeClaims(input.claims, raise);

  const debits = input.bank.filter((line) => line.debit > 0 && line.narrationKind !== 'levy' && !isLevyNarration(line.narration));
  const levyCount = input.bank.filter((line) => line.debit > 0 && (line.narrationKind === 'levy' || isLevyNarration(line.narration))).length;
  if (levyCount) {
    warnings.push(`${levyCount} transfer levy debit(s) were left out of the staff spending check.`);
  }

  const knownRefs = new Set(uniqueClaims.map((c) => normalizeReference(c.reference)).filter((r) => r.length >= 6));
  const staffNames = [...new Set(uniqueClaims.map((c) => c.staff))];

  const outcome = matchRecords(
    uniqueClaims.map((claim) => ({
      ...asMatchable(claim.id, claim.reference ?? '', claim.amount, claim.date, `${claim.staff} ${claim.description}`, claim.line),
      claim,
    })),
    debits.map((line) => {
      const quoted = quotedKnownReference(line.narration, knownRefs);
      const sameAmount = quoted
        ? uniqueClaims.some((c) => normalizeReference(c.reference) === normalizeReference(quoted) && c.amount === line.debit)
        : false;
      const reference = sameAmount && quoted ? quoted : quoted || line.reference || '';
      return {
        ...asMatchable(line.id, reference, line.debit, line.date, `${line.narration} ${line.counterparty ?? ''}`, line.line),
        line,
      };
    }),
    matching,
  );

  const usedDebits = new Set<string>();
  for (const pair of outcome.pairs) {
    const claim = pair.left.claim;
    const line = pair.right.line;
    usedDebits.add(line.id);
    matches.push({
      id: `claim_bank|${claim.id}|${line.id}`,
      method: pair.method,
      score: pair.score,
      reference: claim.reference ?? line.reference,
      amount: claim.amount,
      records: [claimRef(claim), bankRef(line)],
    });
    if (claim.amount !== line.debit) {
      raise({
        type: 'amount_mismatch',
        severity: 'medium',
        staff: claim.staff,
        reference: claim.reference ?? line.reference,
        date: line.date,
        amount: Math.abs(line.debit - claim.amount),
        expected: claim.amount,
        actual: line.debit,
        variance: line.debit - claim.amount,
        message: `${claim.staff} claimed ${formatNaira(claim.amount)}${claim.reference ? ` for ${claim.reference}` : ''}, but ${formatNaira(line.debit)} left the bank.`,
        records: [claimRef(claim), bankRef(line)],
      });
    }
  }

  for (const { claim } of outcome.unmatchedLeft) {
    raise({
      type: 'claim_not_in_bank',
      severity: 'high',
      staff: claim.staff,
      reference: claim.reference,
      date: claim.date,
      amount: claim.amount,
      expected: claim.amount,
      actual: 0,
      variance: -claim.amount,
      message: `${claim.staff} claimed ${formatNaira(claim.amount)}${claim.reference ? ` for ${claim.reference}` : ''}, but no matching debit is on the bank statement.`,
      records: [claimRef(claim)],
    });
  }

  let otherDebits = 0;
  for (const { line } of outcome.unmatchedRight) {
    if (looksLikeStaffDebit(line, staffNames, knownRefs)) {
      raise({
        type: 'bank_debit_no_claim',
        severity: 'high',
        staff: staffNameIn(line, staffNames),
        reference: line.reference,
        date: line.date,
        amount: line.debit,
        expected: 0,
        actual: line.debit,
        variance: line.debit,
        message: `Bank debit of ${formatNaira(line.debit)} ("${line.narration}") looks like staff spending, but no claim matches it.`,
        records: [bankRef(line)],
      });
    } else {
      otherDebits += 1;
    }
  }
  if (otherDebits) {
    warnings.push(
      `${otherDebits} other bank debit${otherDebits === 1 ? '' : 's'} ${otherDebits === 1 ? 'was' : 'were'} not treated as staff spending (for example salary, rent or bank charges).`,
    );
  }

  if (limit === null) {
    warnings.push('No spending limit was set, so the over-limit check was skipped.');
  } else {
    const totals = new Map<string, { staff: string; amount: Kobo; claims: StaffClaim[] }>();
    for (const claim of input.claims) {
      const key = claim.staff.trim().toLowerCase();
      const row = totals.get(key) ?? { staff: claim.staff, amount: 0, claims: [] };
      row.amount += claim.amount;
      row.claims.push(claim);
      totals.set(key, row);
    }
    for (const row of [...totals.values()].sort((a, b) => a.staff.localeCompare(b.staff))) {
      if (row.amount <= limit) continue;
      const over = row.amount - limit;
      raise({
        type: 'over_limit',
        severity: 'high',
        staff: row.staff,
        reference: row.staff,
        date: row.claims.reduce((latest, c) => (c.date > latest ? c.date : latest), row.claims[0]!.date),
        amount: over,
        expected: limit,
        actual: row.amount,
        variance: -over,
        message: `${row.staff} claimed ${formatNaira(row.amount)}, which is ${formatNaira(over)} over the ${formatNaira(limit)} spending limit.`,
        records: row.claims.map(claimRef),
      });
    }
  }

  const ordered = sortIssues(issues);
  return {
    kind: 'staff_spending',
    spendingLimit: limit,
    inputs: { claims: input.claims.length, bankLines: input.bank.length, bankDebits: debits.length },
    summary: summarizeStaff(ordered, matches, input.claims, input.bank, usedDebits),
    matches,
    issues: ordered,
    warnings,
    dropped: EMPTY_DROPPED,
  };
}

export function looksLikeStaffDebit(line: BankLine, staffNames: readonly string[], claimRefs: ReadonlySet<string>): boolean {
  const text = `${line.narration} ${line.reference ?? ''} ${line.counterparty ?? ''}`;
  if (STAFF_WORDS.test(text)) return true;
  if (staffNameIn(line, staffNames)) return true;
  for (const ref of claimRefs) {
    if (ref.length >= 6 && (normalizeReference(text).includes(ref) || narrationQuotes(line.narration, ref))) return true;
  }
  return false;
}

function staffNameIn(line: BankLine, staffNames: readonly string[]): string | null {
  const hay = `${line.narration} ${line.counterparty ?? ''}`.toUpperCase();
  for (const name of staffNames) {
    const parts = name
      .toUpperCase()
      .split(/[^A-Z]+/)
      .filter((p) => p.length >= 3);
    if (parts.length === 0) continue;
    if (parts.every((part) => hay.includes(part))) return name;
  }
  return null;
}

function dedupeClaims(claims: readonly StaffClaim[], raise: (issue: Omit<StaffIssue, 'id'>) => void): StaffClaim[] {
  const byRef = new Map<string, StaffClaim>();
  const bySame = new Map<string, StaffClaim>();
  const unique: StaffClaim[] = [];
  for (const claim of claims) {
    const ref = normalizeReference(claim.reference);
    const same = sameExpenseKey(claim);
    const first = (ref ? byRef.get(ref) : undefined) ?? bySame.get(same);
    if (first) {
      raise({
        type: 'duplicate_claim',
        severity: 'high',
        staff: claim.staff,
        reference: claim.reference ?? first.reference,
        date: claim.date,
        amount: claim.amount,
        expected: first.amount,
        actual: first.amount + claim.amount,
        variance: -claim.amount,
        message: `${claim.staff} claimed the same expense more than once (lines ${first.line} and ${claim.line}, ${formatNaira(claim.amount)}). Only the first claim is matched to the bank.`,
        records: [claimRef(first), claimRef(claim)],
      });
    } else {
      if (ref) byRef.set(ref, claim);
      bySame.set(same, claim);
      unique.push(claim);
    }
  }
  return unique;
}

function sameExpenseKey(claim: StaffClaim): string {
  const day = Math.floor(claim.date / 86_400_000);
  return `${claim.staff.trim().toLowerCase()}|${claim.amount}|${day}|${claim.description.trim().toLowerCase()}`;
}

function summarizeStaff(
  issues: readonly StaffIssue[],
  matches: readonly StaffMatch[],
  claims: readonly StaffClaim[],
  bank: readonly BankLine[],
  usedDebits: ReadonlySet<string>,
): StaffSummary {
  const buckets = Object.fromEntries(STAFF_ISSUE_TYPES.map((t) => [t, { count: 0, amount: 0, variance: 0 }])) as Record<StaffIssueType, StaffBucket>;
  let netVariance = 0;
  for (const issue of issues) {
    const bucket = buckets[issue.type];
    bucket.count += 1;
    bucket.amount += issue.amount;
    bucket.variance += issue.variance;
    netVariance += issue.variance;
  }
  return {
    matched: matches.length,
    fuzzy: matches.filter((m) => m.method === 'fuzzy').length,
    issues: buckets,
    issueCount: issues.length,
    netVariance,
    totals: {
      claims: claims.reduce((sum, c) => sum + c.amount, 0),
      bankDebits: bank.reduce((sum, line) => sum + line.debit, 0),
      staffDebits: bank.filter((line) => usedDebits.has(line.id)).reduce((sum, line) => sum + line.debit, 0),
    },
  };
}

function asMatchable(id: string, reference: string, amount: Kobo, date: number, text: string, order: number): Matchable {
  return { id, reference, amount, date, text, order };
}

function claimRef(claim: StaffClaim): StaffRecordRef {
  return { source: 'claim', id: claim.id, reference: claim.reference, line: claim.line };
}

function bankRef(line: BankLine): StaffRecordRef {
  return { source: 'bank', id: line.id, reference: line.reference, line: line.line };
}

const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

function sortIssues(list: StaffIssue[]): StaffIssue[] {
  return [...list].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      STAFF_ISSUE_TYPES.indexOf(a.type) - STAFF_ISSUE_TYPES.indexOf(b.type) ||
      (a.date ?? 0) - (b.date ?? 0) ||
      a.id.localeCompare(b.id),
  );
}
