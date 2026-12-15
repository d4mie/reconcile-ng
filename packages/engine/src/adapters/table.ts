/**
 * Turns raw CSV text into a header + rows table, finding the header row
 * even when a bank puts account details above it, and maps logical
 * fields to columns through alias lists.
 */
import { parseCsv } from '../csv';

export interface Table {
  headers: string[];
  rows: string[][];
  /** 0-based index of the header row within the file. */
  headerRowIndex: number;
  /** Rows under the header that had too few cells to be a record. */
  omittedShort: number;
}

/** field name -> accepted header spellings */
export type FieldAliases<F extends string> = Record<F, readonly string[]>;
/** field name -> chosen header (exact header text) */
export type ColumnMapping<F extends string = string> = Partial<Record<F, string>>;

export interface ParseIssue {
  line: number | null;
  message: string;
}

export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function readTable(text: string, aliases?: FieldAliases<string>): Table {
  const all = parseCsv(text);
  if (all.length === 0) return { headers: [], rows: [], headerRowIndex: 0, omittedShort: 0 };

  let headerRowIndex = 0;
  if (aliases) {
    const known = new Set(Object.values(aliases).flat().map(normalizeHeader));
    let best = -1;
    for (let i = 0; i < Math.min(all.length, 40); i++) {
      // Known header names dominate; the count of non-empty cells breaks ties so a
      // one-cell title line never beats a real header row.
      const cells = all[i]!;
      const score = cells.filter((c) => known.has(normalizeHeader(c))).length * 100 + cells.filter((c) => c.trim() !== '').length;
      if (score > best) {
        best = score;
        headerRowIndex = i;
      }
    }
  }

  const headers = all[headerRowIndex]!.map((h) => h.trim());
  const body = all.slice(headerRowIndex + 1).filter((r) => r.some((c) => c.trim() !== ''));
  const minCells = Math.min(2, headers.length);
  const rows = body.filter((r) => r.filter((c) => c.trim() !== '').length >= minCells);
  const omittedShort = body.length - rows.length;
  return { headers, rows, headerRowIndex, omittedShort };
}

export function autoMap<F extends string>(headers: readonly string[], aliases: FieldAliases<F>): ColumnMapping<F> {
  const mapping: ColumnMapping<F> = {};
  const used = new Set<string>();
  for (const field of Object.keys(aliases) as F[]) {
    for (const alias of aliases[field]) {
      const hit = headers.find((h) => !used.has(h) && normalizeHeader(h) === normalizeHeader(alias));
      if (hit) {
        mapping[field] = hit;
        used.add(hit);
        break;
      }
    }
  }
  return mapping;
}

/** Accessor that reads a mapped field from a row, trimming whitespace. */
export function rowReader<F extends string>(headers: readonly string[], mapping: ColumnMapping<F>) {
  const index = new Map<F, number>();
  for (const [field, header] of Object.entries(mapping) as [F, string | undefined][]) {
    if (header === undefined) continue;
    const i = headers.indexOf(header);
    if (i >= 0) index.set(field, i);
  }
  return {
    has: (field: F) => index.has(field),
    get: (row: readonly string[], field: F): string | null => {
      const i = index.get(field);
      if (i === undefined) return null;
      const v = row[i];
      return v === undefined || v.trim() === '' ? null : v.trim();
    },
  };
}

/** Line number in the original file for a data row index (1-based, header counted). */
export function lineOf(table: Table, rowIndex: number): number {
  return table.headerRowIndex + rowIndex + 2;
}
