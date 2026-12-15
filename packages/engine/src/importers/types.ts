/**
 * A column layout for one processor export or one bank statement.
 * Adding a bank is a file that exports one of these, plus a synthetic
 * fixture under packages/engine/test/fixtures. Register it in registry.ts.
 *
 * `verified` is true only when a public document specifies this header row.
 * A documented field name is not the same thing as a confirmed CSV export.
 */
export interface LayoutImporter {
  id: string;
  label: string;
  kind: 'processor' | 'bank';
  verified: boolean;
  /** Where the columns came from, or why they are still a hypothesis. */
  source: string;
  /**
   * Headers that identify the file, after normalizeHeader (lowercase, alphanumeric only).
   * A file matches when at least 75% of these are present.
   */
  signature: readonly string[];
  /** The header row this importer declares. Fixtures use this exact row. */
  expectedColumns: readonly string[];
  /** Extra header spellings. Merged ahead of the shared alias list. */
  aliases?: Readonly<Partial<Record<string, readonly string[]>>>;
}
