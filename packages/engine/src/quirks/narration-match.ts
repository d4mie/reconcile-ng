import { normalizeReference } from '../text';
import { extractNarration } from './narration';

/**
 * True when the narration quotes `ref`, including a reference that was
 * pulled out of a labelled or slash-separated fragment.
 * Short refs (under 6 characters once normalised) are ignored so "NIP" and
 * dates do not count as a match.
 */
export function narrationQuotes(narration: string | null | undefined, ref: string | null | undefined): boolean {
  const want = normalizeReference(ref);
  if (want.length < 6) return false;
  if (normalizeReference(narration).includes(want)) return true;
  return extractNarration(narration).references.some((found) => {
    const got = normalizeReference(found);
    return got === want || (got.length >= 6 && (got.includes(want) || want.includes(got)));
  });
}

/**
 * When the statement's own reference column is an internal NIP id, use a
 * reference extracted from the narration if that reference is one we are
 * already looking for. Dates far apart still match, the way a reference
 * column match does. Returns null when nothing known was quoted.
 */
export function quotedKnownReference(narration: string | null | undefined, known: ReadonlySet<string>): string | null {
  for (const found of extractNarration(narration).references) {
    const got = normalizeReference(found);
    if (got.length >= 6 && known.has(got)) return found;
  }
  return null;
}
