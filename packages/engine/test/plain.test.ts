import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDate } from '../src/dates';
import { reconcileFiles } from '../src/files';
import { LANGUAGES, REVIEW_MARK, catalogueKeys, reviewMark, translate } from '../src/i18n';
import { WHATSAPP_LIMIT, plainReport } from '../src/plain';

const dir = join(import.meta.dirname, '..', '..', '..', 'samples');
const file = (name: string) => ({ name, text: readFileSync(join(dir, name), 'utf8') });

describe('plain report and translations', () => {
  const report = reconcileFiles(
    {
      processor: [file('paystack-transactions.csv'), file('paystack-transfers.csv')],
      bank: file('gtb-statement.csv'),
      ledger: file('ledger-journal.csv'),
    },
    { asOf: parseDate('2026-11-07T18:00:00+01:00') },
  );

  it('leads with the money that looks missing, in English', () => {
    const plain = plainReport(report, 'en');
    expect(plain.lost).toBeGreaterThan(0);
    expect(plain.headline).toMatch(/^You may have lost ₦/);
    expect(plain.headline).toMatch(/Here's where\.$/);
    expect(plain.issues).toHaveLength(report.exceptions.length);
    expect(plain.issues[0]?.next.length).toBeGreaterThan(10);
  });

  it('keeps the WhatsApp text inside one message', () => {
    for (const language of LANGUAGES) {
      const plain = plainReport(report, language);
      expect(plain.whatsapp.length).toBeLessThanOrEqual(WHATSAPP_LIMIT);
      expect(plain.whatsapp).toContain(plain.headline);
    }
  });

  it('gives every non-English catalogue the same lines as English, marked for review', () => {
    const english = catalogueKeys('en');
    expect(reviewMark('en')).toBeUndefined();
    for (const language of LANGUAGES) {
      if (language === 'en') continue;
      expect(catalogueKeys(language)).toEqual(english);
      expect(reviewMark(language)).toBe(REVIEW_MARK);
    }
  });

  it('throws when a translation line is missing', () => {
    expect(() => translate('en', 'issue.not_a_finding')).toThrow(/Missing translation en:issue.not_a_finding/);
  });
});
