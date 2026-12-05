import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const key = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'samples', 'expected-exceptions.json'), 'utf8')) as {
  exceptions: { type: string }[];
};
const LABELS: Record<string, string> = {
  missing_in_ledger: 'Missing in ledger',
  missing_in_processor: 'Missing in processor',
  missing_in_bank: 'Missing in bank',
  duplicate: 'Duplicate',
  fee_mismatch: 'Fee mismatch',
  amount_mismatch: 'Amount mismatch',
  partial_settlement: 'Partial settlement',
  stuck_transfer: 'Stuck or failed transfer',
};
const expectedCounts = Object.fromEntries(Object.keys(LABELS).map((t) => [t, key.exceptions.filter((e) => e.type === t).length]));
const shots = process.env.SCREENSHOTS_DIR;

test('one-click sample run flags every exception type', async ({ page }) => {
  await page.goto('/');
  if (shots) await page.screenshot({ path: join(shots, '1-upload.png') });
  await page.getByTestId('try-sample').click();
  const report = page.getByTestId('report');
  await expect(report).toBeVisible();
  await expect(report.getByText('Synthetic sample data')).toBeVisible();

  for (const [type, label] of Object.entries(LABELS)) {
    const bucket = report.locator('.bucket', { hasText: label });
    await expect(bucket.locator('.bucket-count'), label).toHaveText(String(expectedCounts[type]));
    expect(expectedCounts[type], `${type} is planted in the sample data`).toBeGreaterThan(0);
  }
  await expect(report.locator('table.exceptions tbody tr')).toHaveCount(key.exceptions.length);
  if (shots) await page.screenshot({ path: join(shots, '2-report.png'), fullPage: true });

  await report.locator('.bucket', { hasText: 'Stuck or failed transfer' }).click();
  await expect(report.locator('table.exceptions tbody tr')).toHaveCount(expectedCounts.stuck_transfer!);
  if (shots) await page.locator('.report').screenshot({ path: join(shots, '3-stuck-transfers.png') });

  const download = page.waitForEvent('download');
  await report.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^reconcile-ng-exceptions-.*\.csv$/);
});

test('unfamiliar bank layout goes through the column-mapping step', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('try-mapping').click();
  await expect(page.getByRole('heading', { name: 'Map your bank columns' })).toBeVisible();
  await page.getByLabel('Transaction date').selectOption('Txn Day');
  await page.getByLabel('Narration / remarks').selectOption('Info');
  await page.getByLabel('Credit (money in)').selectOption('Inflow');
  await page.getByLabel('Debit (money out)').selectOption('Outflow');
  if (shots) await page.screenshot({ path: join(shots, '4-column-mapping.png'), fullPage: true });
  await page.getByRole('button', { name: 'Apply mapping and reconcile' }).click();
  await expect(page.getByTestId('report').locator('table.exceptions tbody tr')).toHaveCount(key.exceptions.length);
});

test('nothing is sent anywhere except same-origin static files', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:3123')) external.push(r.url());
  });
  await page.goto('/');
  await page.getByTestId('try-sample').click();
  await expect(page.getByTestId('report')).toBeVisible();
  expect(external).toEqual([]);
});
