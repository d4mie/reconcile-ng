/**
 * Pull references and names out of Nigerian bank narrations.
 * NIP and POS lines are messy ("NIP/ADA OBI/INV-2026-0112/GTB") and the
 * useful id is often not in the reference column.
 * Patterns are conventions seen on statements, not a bank's published grammar.
 */
import { isLevyNarration } from './levy';

export type NarrationKind = 'nip' | 'pos' | 'levy' | 'transfer' | 'other';

export interface NarrationParts {
  references: string[];
  names: string[];
  kind: NarrationKind;
}

const LABELED_REF = /\b(?:REF|REFERENCE|RRN|STAN|SESSION(?:\s*ID)?|INVOICE|INV|TERMINAL|TID|ORDER)\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{4,})/gi;
const NAME_AFTER = /\b(?:FROM|TO|FRM|BENEFICIARY|PAID BY|PAID TO)\s+([A-Z][A-Z0-9 .'-]{2,40}?)(?=\s*(?:\/|\||\bREF\b|\bINV\b|\bRRN\b|\d{6,}|$))/gi;

function unique(values: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const cleaned = value.replace(/\s+/g, ' ').trim().replace(/[/-]+$/g, '');
    const key = cleaned.toUpperCase();
    if (cleaned.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function extractNarration(text: string | null | undefined): NarrationParts {
  const raw = text ?? '';
  const upper = raw.toUpperCase();
  const kind: NarrationKind = isLevyNarration(raw)
    ? 'levy'
    : /\bPOS\b/.test(upper)
      ? 'pos'
      : /\bNIP\b/.test(upper)
        ? 'nip'
        : /\b(TRF|TRANSFER|NFT)\b/.test(upper)
          ? 'transfer'
          : 'other';

  const references: string[] = [];
  for (const match of upper.matchAll(LABELED_REF)) references.push(match[1] ?? '');
  for (const part of upper.split(/[/|]/)) {
    const token = part.trim();
    if (token.length < 6 || !/\d/.test(token)) continue;
    if (/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(token)) continue;
    references.push(token);
  }

  const names: string[] = [];
  for (const match of upper.matchAll(NAME_AFTER)) names.push(match[1] ?? '');

  return { references: unique(references), names: unique(names), kind };
}
