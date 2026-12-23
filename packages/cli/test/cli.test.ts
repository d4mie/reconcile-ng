import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main, parseBankMap, type Io } from '../src/cli';

const samples = join(import.meta.dirname, '..', '..', '..', 'samples');
const s = (f: string) => join(samples, f);
const base = ['--processor', s('paystack-transactions.csv'), '--processor', s('paystack-transfers.csv'), '--bank', s('gtb-statement.csv'), '--ledger', s('ledger-journal.csv'), '--as-of', '2026-11-07T18:00:00+01:00'];

function capture(): Io & { out: string; err: string } {
  const io = { out: '', err: '', now: () => 0, stdout: (x: string) => void (io.out += x), stderr: (x: string) => void (io.err += x) };
  return io;
}

describe('cli', () => {
  it('reconciles the samples, prints a summary and writes JSON + CSV', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rng-'));
    const io = capture();
    const code = await main([...base, '--out', join(dir, 'report.json'), '--exceptions-csv', join(dir, 'ex.csv')], io);
    expect(code).toBe(0);
    expect(io.out).toMatch(/Partial settlement\s+1/);
    expect(io.out).toMatch(/Stuck or failed transfer\s+3/);
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
    expect(report.summary.exceptionCount).toBe(15);
    expect(readFileSync(join(dir, 'ex.csv'), 'utf8').trim().split('\n')).toHaveLength(16);
  });

  it('--fail-on-exceptions exits 1 when exceptions exist', async () => {
    expect(await main([...base, '--quiet', '--fail-on-exceptions'], capture())).toBe(1);
  });

  it('accepts a bank column mapping for unfamiliar layouts', async () => {
    const io = capture();
    const args = base.map((a) => (a.endsWith('gtb-statement.csv') ? s('unknown-bank-statement.csv') : a));
    expect(await main(args, io)).toBe(2);
    expect(io.err).toMatch(/Map these columns/);
    expect(await main([...args, '--bank-map', 'date=Txn Day,narration=Info,credit=Inflow,debit=Outflow', '--quiet'], capture())).toBe(0);
  });

  it('loads a custom fee schedule', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rng-'));
    const fees = join(dir, 'fees.json');
    writeFileSync(fees, JSON.stringify({ name: 'none', tolerance: 0, rules: [] }));
    const io = capture();
    await main([...base, '--fees', fees], io);
    expect(io.out).toMatch(/Fee mismatch\s+0/);
    expect(io.out).toMatch(/No fee rule for paystack/);
  });

  it('reports usage errors with exit code 2', async () => {
    const io = capture();
    expect(await main(['--bank', 'x.csv'], io)).toBe(2);
    expect(io.err).toMatch(/required/);
    expect(await main(['--nope'], capture())).toBe(2);
    const missing = capture();
    expect(await main(['--processor', 'nope.csv', '--bank', 'b', '--ledger', 'l'], missing)).toBe(2);
    expect(missing.err).toMatch(/File not found/);
  });

  it('prints help and version', async () => {
    const io = capture();
    expect(await main(['--help'], io)).toBe(0);
    expect(io.out).toMatch(/Usage/);
    expect(await main(['-v'], capture())).toBe(0);
  });

  it('parses --bank-map', () => {
    expect(parseBankMap('date=Txn Day, credit=In=flow')).toEqual({ date: 'Txn Day', credit: 'In=flow' });
    expect(() => parseBankMap('date')).toThrow();
  });

  it('runs the staff spending check on the sample files', async () => {
    const io = capture();
    const code = await main(
      ['--staff-check', '--claims', s('staff-claims.csv'), '--bank', s('staff-bank-statement.csv'), '--limit', '50000', '--fail-on-exceptions'],
      io,
    );
    expect(code).toBe(1);
    expect(io.out).toMatch(/No receipt\s+1/);
    expect(io.out).toMatch(/Over spending limit\s+1/);
    expect(await main(['--staff-check', '--bank', s('staff-bank-statement.csv')], capture())).toBe(2);
  });

  it('prints a Pidgin WhatsApp summary when asked', async () => {
    const io = capture();
    expect(await main([...base, '--plain', '--lang', 'pcm'], io)).toBe(0);
    expect(io.out).toMatch(/You fit don lose/);
    expect(io.out).toMatch(/Your file dem stay for dis phone/);
    expect(await main([...base, '--lang', 'nope'], capture())).toBe(2);
  });
});
