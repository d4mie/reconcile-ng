import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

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

/** Full-page capture that keeps fixed layers (backdrop, frame) whole: grow the viewport instead of stitching. */
async function fullShot(page: Page, name: string) {
  if (!shots) return;
  const size = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height });
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(shots, name) });
  await page.setViewportSize(size);
}

test('one-click sample run flags every exception type', async ({ page }) => {
  await page.goto('/');
  if (shots) {
    await page.waitForTimeout(900);
    await fullShot(page, '1-upload.png');
  }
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
  await expect(report.getByTestId('net-variance')).toHaveText(/₦/);
  if (shots) {
    await page.waitForTimeout(1200);
    await fullShot(page, '2-report.png');
    await page.screenshot({ path: join(shots, '2a-report-overview.png') });
  }

  await report.locator('.bucket', { hasText: 'Stuck or failed transfer' }).click();
  await expect(report.locator('table.exceptions tbody tr')).toHaveCount(expectedCounts.stuck_transfer!);
  if (shots) {
    await page.waitForTimeout(900); // let the rise-in finish
    await fullShot(page, '3-stuck-transfers.png');
  }
  await report.getByRole('button', { name: 'Show all' }).click();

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
  if (shots) {
    await page.waitForTimeout(900);
    await fullShot(page, '4-column-mapping.png');
  }
  await page.getByRole('button', { name: 'Apply mapping and reconcile' }).click();
  await expect(page.getByTestId('report').locator('table.exceptions tbody tr')).toHaveCount(key.exceptions.length);
});

test('nothing is sent anywhere except same-origin static files', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:3123')) external.push(r.url());
  });
  await page.goto('/');
  await expect(page.getByTestId('privacy-note')).toHaveText('Your files never leave this device');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("connect-src 'self'");
  expect(csp).not.toMatch(/https?:/);
  await page.getByTestId('try-sample').click();
  await expect(page.getByTestId('report')).toBeVisible();
  expect(external).toEqual([]);
});

test('dark by default; the light theme toggle persists across reloads', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByTestId('try-sample').click();
  await expect(page.getByTestId('report')).toBeVisible();
  if (shots) {
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(shots, '5-report-light.png') });
  }
});

test('staff spending sample flags every planted issue', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('try-staff-sample').click();
  const report = page.getByTestId('staff-report');
  await expect(report).toBeVisible();
  await expect(report.getByText('Synthetic sample data')).toBeVisible();
  for (const label of ['No receipt', 'Duplicate claim', 'Amount mismatch', 'Claim not in bank', 'Bank debit with no claim', 'Over spending limit']) {
    await expect(report.locator('.bucket', { hasText: label }).locator('.bucket-count'), label).toHaveText('1');
  }
  await expect(report.locator('table.exceptions tbody tr')).toHaveCount(6);
});

test('mobile layout turns the exceptions table into cards', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByTestId('try-sample').click();
  const report = page.getByTestId('report');
  await expect(report.locator('table.exceptions tbody tr')).toHaveCount(key.exceptions.length);
  await expect(report.locator('table.exceptions thead')).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (shots) {
    await page.screenshot({ path: join(shots, '6-mobile-report.png') });
    await report.locator('.buckets').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(shots, '6b-mobile-buckets.png') });
    await report.locator('table.exceptions').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(shots, '6c-mobile-exceptions.png') });
  }
  await context.close();
});
