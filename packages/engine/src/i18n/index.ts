/**
 * English is the source of truth. The other catalogues are first drafts
 * and must keep `_review` set to "needs native-speaker review".
 * A missing key throws. It does not fall back quietly.
 */
import en from './en.json';
import ha from './ha.json';
import ig from './ig.json';
import pcm from './pcm.json';
import yo from './yo.json';

export const LANGUAGES = ['en', 'pcm', 'yo', 'ha', 'ig'] as const;
export type Language = (typeof LANGUAGES)[number];

export const REVIEW_MARK = 'needs native-speaker review';

const CATALOGUES: Record<Language, Record<string, string>> = { en, pcm, yo, ha, ig };

export function isLanguage(value: string): value is Language {
  return (LANGUAGES as readonly string[]).includes(value);
}

export function translate(language: Language, key: string, vars: Record<string, string> = {}): string {
  const catalogue = CATALOGUES[language];
  const raw = catalogue[key];
  if (raw === undefined || key.startsWith('_')) {
    throw new Error(`Missing translation ${language}:${key}`);
  }
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => (vars[name] === undefined ? match : vars[name]));
}

export function catalogueKeys(language: Language): string[] {
  return Object.keys(CATALOGUES[language]).filter((key) => !key.startsWith('_')).sort();
}

export function reviewMark(language: Language): string | undefined {
  return CATALOGUES[language]['_review'];
}
