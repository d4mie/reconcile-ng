/**
 * Register every importer here. A new bank is one file in ./banks,
 * one line in this list, and one synthetic fixture.
 */
import { normalizeHeader, type FieldAliases } from '../adapters/table';
import { access } from './banks/access';
import { firstbank } from './banks/firstbank';
import { gtbank } from './banks/gtbank';
import { kuda } from './banks/kuda';
import { moniepointBank } from './banks/moniepoint';
import { uba } from './banks/uba';
import { zenith } from './banks/zenith';
import { flutterwave } from './processors/flutterwave';
import { moniepointProcessor } from './processors/moniepoint';
import { monnify } from './processors/monnify';
import { opay } from './processors/opay';
import { paystack } from './processors/paystack';
import { squad } from './processors/squad';
import type { LayoutImporter } from './types';

export const PROCESSOR_IMPORTERS: readonly LayoutImporter[] = [paystack, flutterwave, monnify, squad, opay, moniepointProcessor];

export const BANK_IMPORTERS: readonly LayoutImporter[] = [gtbank, access, zenith, uba, firstbank, kuda, moniepointBank];

export const LAYOUT_IMPORTERS: readonly LayoutImporter[] = [...PROCESSOR_IMPORTERS, ...BANK_IMPORTERS];

const MIN_SCORE = 0.75;

export function matchImporter(headers: readonly string[], importers: readonly LayoutImporter[]): LayoutImporter | null {
  const norm = new Set(headers.map(normalizeHeader));
  let best: LayoutImporter | null = null;
  let bestScore = 0;
  for (const importer of importers) {
    if (importer.signature.length === 0) continue;
    const hits = importer.signature.filter((s) => norm.has(s)).length;
    const score = hits / importer.signature.length;
    if (score > bestScore && score >= MIN_SCORE) {
      best = importer;
      bestScore = score;
    }
  }
  return best;
}

export function describeExpected(importers: readonly LayoutImporter[]): string {
  return importers.map((i) => `${i.label} (${i.verified ? 'documented' : 'unverified'}): ${i.expectedColumns.join(', ')}`).join('; ');
}

export function importerAliases<F extends string>(importers: readonly { aliases?: Readonly<Partial<Record<string, readonly string[]>>> }[], base: FieldAliases<F>): FieldAliases<F> {
  const merged = { ...base };
  for (const importer of importers) {
    if (!importer.aliases) continue;
    for (const [field, names] of Object.entries(importer.aliases) as [F, readonly string[]][]) {
      if (!names || !merged[field]) continue;
      merged[field] = [...names, ...merged[field]];
    }
  }
  return merged;
}

export function unverifiedLayouts(): LayoutImporter[] {
  return LAYOUT_IMPORTERS.filter((i) => !i.verified);
}
