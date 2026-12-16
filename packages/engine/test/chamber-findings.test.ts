/**
 * The finding ids are the ones webhook-torture-chamber publishes in
 * scenarios.json (main, dd90093898d32749cb10d65f6a1af7cfade4bc92) and docs/findings.md.
 * Every id used there must exist in this repo's map.
 */
import { describe, expect, it } from 'vitest';
import { MAP_FINDING_IDS, TEST_ONLY_FINDING_IDS } from '../src/findings/map';
import { LANGUAGES, catalogueKeys } from '../src/i18n';
import { naira } from '../src/money';
import { reconcile } from '../src/reconcile';
import { at, bankLine, bankReceipt, collection, payout, txn, transfer } from './helpers';

const CHAMBER_FINDING_IDS = [
  'duplicate',
  'amount_mismatch',
  'missing_in_processor',
  'missing_in_ledger',
  'missing_in_bank',
  'fee_mismatch',
  'partial_settlement',
  'stuck_transfer',
  'refund_not_reflected',
  'transfer_reversal_missing',
  'stale_event_accepted',
  'unit_confusion',
  'malformed_accepted',
  'non_financial_posted',
  'status_regressed',
];

const asOf = at('2026-12-20 18:00');

describe('torture-chamber finding ids', () => {
  it('has every finding id that scenarios.json uses', () => {
    for (const id of CHAMBER_FINDING_IDS) expect(MAP_FINDING_IDS, id).toContain(id);
  });

  it('keeps malformed_accepted and non_financial_posted as test-only', () => {
    expect(TEST_ONLY_FINDING_IDS.sort()).toEqual(['malformed_accepted', 'non_financial_posted']);
  });

  it('has a plain sentence and a next step for each adopted finding, in every language', () => {
    const adopted = [
      'refund_not_reflected',
      'transfer_reversal_missing',
      'stale_event_accepted',
      'unit_confusion',
      'malformed_accepted',
      'non_financial_posted',
      'status_regressed',
    ];
    for (const language of LANGUAGES) {
      const keys = catalogueKeys(language);
      for (const id of adopted) {
        expect(keys, `${language} issue.${id}`).toContain(`issue.${id}`);
        expect(keys, `${language} next.${id}`).toContain(`next.${id}`);
      }
    }
  });
});

describe('detectable chamber findings', () => {
  it('flags a refund the ledger still shows as paid', () => {
    const paid = txn({ reference: 'ref_refund', status: 'reversed', amount: naira(5_000), fee: 0, net: naira(5_000) });
    const report = reconcile({ processor: [paid], bank: [], journals: [collection('ref_refund', naira(5_000))] }, { asOf });
    const hit = report.exceptions.find((e) => e.finding.id === 'refund_not_reflected');
    expect(hit?.subtype).toBe('processor_status_reversed');
    expect(hit?.finding.scenarios.map((s) => s.id)).toEqual(['out-of-order', 'refund-after-success']);
  });

  it('flags a reversed transfer the ledger still shows as paid out', () => {
    const sent = transfer({ reference: 'TRF-REV-1', status: 'reversed', amount: naira(8_000), createdAt: at('2026-12-20 12:00') });
    const report = reconcile({ processor: [sent], bank: [], journals: [payout('TRF-REV-1', naira(8_000))] }, { asOf });
    const hit = report.exceptions.find((e) => e.finding.id === 'transfer_reversal_missing');
    expect(hit?.subtype).toBe('transfer_reversal_missing');
    expect(hit?.finding.scenarios.map((s) => s.id)).toEqual(['transfer-reversed']);
  });

  it('flags a bank credit that returns a payout the ledger has not reversed', () => {
    const report = reconcile(
      {
        processor: [],
        bank: [bankLine({ credit: naira(8_000), narration: 'REVERSAL TRF-REV-2 FROM PROCESSOR', date: at('2026-12-18') })],
        journals: [payout('TRF-REV-2', naira(8_000))],
      },
      { asOf },
    );
    expect(report.exceptions.some((e) => e.finding.id === 'transfer_reversal_missing')).toBe(true);
  });

  it('flags an amount that is exactly 100 times the other side as unit confusion and an amount mismatch', () => {
    const paid = txn({ reference: 'ref_kobo', amount: naira(5_000), fee: 0, net: naira(5_000) });
    const report = reconcile({ processor: [paid], bank: [], journals: [collection('ref_kobo', naira(50))] }, { asOf });
    const hit = report.exceptions.find((e) => e.subtype === 'unit_confusion');
    expect(hit?.type).toBe('amount_mismatch');
    expect(hit?.finding.id).toBe('unit_confusion');
    expect(hit?.finding.scenarios.map((s) => s.id)).toEqual(['kobo-naira-confusion', 'amount-mismatch']);
    expect(hit?.message).toMatch(/exactly 100/);
  });

  it('flags a successful order that a later failed row unmarked', () => {
    const success = txn({ reference: 'ref_back', status: 'success', paidAt: at('2026-12-18 10:00'), amount: naira(2_000), fee: 0, net: naira(2_000) });
    const later = txn({ reference: 'ref_back', status: 'failed', paidAt: at('2026-12-18 12:00'), amount: naira(2_000), fee: 0, net: naira(2_000) });
    const report = reconcile({ processor: [success, later], bank: [], journals: [] }, { asOf });
    const hit = report.exceptions.find((e) => e.finding.id === 'status_regressed');
    expect(hit?.subtype).toBe('status_regressed');
    expect(hit?.finding.scenarios.map((s) => s.id)).toEqual(['out-of-order']);
  });

  it('does not call a still-paid order a regression', () => {
    const success = txn({ reference: 'ref_keep', status: 'success', paidAt: at('2026-12-18 10:00'), amount: naira(2_000), fee: 0, net: naira(2_000) });
    const later = txn({ reference: 'ref_keep', status: 'pending', paidAt: at('2026-12-18 12:00'), amount: naira(2_000), fee: 0, net: naira(2_000) });
    const report = reconcile(
      { processor: [success, later], bank: [], journals: [collection('ref_keep', naira(2_000), { postedAt: at('2026-12-18 10:01') })] },
      { asOf },
    );
    expect(report.exceptions.some((e) => e.finding.id === 'status_regressed')).toBe(false);
  });

  it('flags a ledger posting booked at least six hours after the payment', () => {
    const paid = txn({ reference: 'ref_stale', paidAt: at('2026-12-18 08:00'), amount: naira(1_000), fee: 0, net: naira(1_000) });
    const report = reconcile(
      { processor: [paid], bank: [], journals: [collection('ref_stale', naira(1_000), { postedAt: at('2026-12-18 16:00') })] },
      { asOf },
    );
    const hit = report.exceptions.find((e) => e.finding.id === 'stale_event_accepted');
    expect(hit?.subtype).toBe('stale_event_accepted');
    expect(hit?.finding.scenarios.map((s) => s.id)).toEqual(['stale-timestamp', 'late-signed-webhook']);
  });

  it('does not invent malformed_accepted or non_financial_posted from a normal refund file', () => {
    const paid = txn({ reference: 'ref_refund', status: 'reversed', amount: naira(5_000), fee: 0, net: naira(5_000) });
    const report = reconcile({ processor: [paid], bank: [bankLine()], journals: [collection('ref_refund', naira(5_000)), bankReceipt('other', naira(10))] }, { asOf });
    const ids = report.exceptions.map((e) => e.finding.id);
    expect(ids).not.toContain('malformed_accepted');
    expect(ids).not.toContain('non_financial_posted');
  });
});
