/**
 * Reconciliation stays on the machine. The CSP is the browser guard.
 * The fetch spy is the engine guard: a call during reconcile fails the test.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY } from '../../../apps/web/lib/csp';
import { PRIVACY_NOTE } from '../../../apps/web/lib/privacy';
import { parseDate } from '../src/dates';
import { reconcileFiles } from '../src/files';

const root = join(import.meta.dirname, '..', '..', '..');
const file = (name: string) => ({ name, text: readFileSync(join(root, 'samples', name), 'utf8') });

describe('privacy', () => {
  it('tells the person their files stay on this device', () => {
    expect(PRIVACY_NOTE).toBe('Your files never leave this device');
    const page = readFileSync(join(root, 'apps/web/app/page.tsx'), 'utf8');
    const layout = readFileSync(join(root, 'apps/web/app/layout.tsx'), 'utf8');
    expect(page).toContain('PRIVACY_NOTE');
    expect(layout).toContain('CONTENT_SECURITY_POLICY');
  });

  it('blocks third-party network calls in the content security policy', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:/);
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/\*/);
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/google|analytics|cdn|unpkg|jsdelivr/i);
  });

  it('does not call fetch while reconciling', () => {
    const calls: string[] = [];
    const previous = globalThis.fetch;
    globalThis.fetch = ((input: unknown) => {
      calls.push(String(input));
      throw new Error('network');
    }) as typeof fetch;
    try {
      const report = reconcileFiles(
        {
          processor: [file('paystack-transactions.csv'), file('paystack-transfers.csv')],
          bank: file('gtb-statement.csv'),
          ledger: file('ledger-journal.csv'),
        },
        { asOf: parseDate('2026-11-07T18:00:00+01:00') },
      );
      expect(report.exceptions.length).toBeGreaterThan(0);
      expect(calls).toEqual([]);
    } finally {
      globalThis.fetch = previous;
    }
  });
});
