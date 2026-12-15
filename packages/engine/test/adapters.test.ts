import { describe, expect, it } from 'vitest';
import { detectBankLayout, parseBankCsv, readBankTable } from '../src/adapters/bank';
import { parseLedgerCsv } from '../src/adapters/ledger';
import { detectProvider, normalizeStatus, parseProcessorCsv } from '../src/adapters/processor';
import { autoMap, readTable } from '../src/adapters/table';
import { parseDate } from '../src/dates';
import type { ProcessorTransaction, ProcessorTransfer } from '../src/types';

describe('table reading', () => {
  it('finds the header row below a bank preamble', () => {
    const t = readBankTable('Account Name:,ACME\nPeriod:,Nov\n\nTrans. Date,Remarks,Credits\n03-Nov-2026,x,100\n');
    expect(t.headers).toEqual(['Trans. Date', 'Remarks', 'Credits']);
    expect(t.headerRowIndex).toBe(2);
    expect(t.rows).toHaveLength(1);
  });
  it('maps aliases case- and punctuation-insensitively, using each header once', () => {
    expect(autoMap(['TX_REF', 'Amount'], { reference: ['tx ref'], amount: ['amount'], other: ['amount'] })).toEqual({ reference: 'TX_REF', amount: 'Amount' });
  });
  it('copes with an empty file', () => {
    expect(readTable('')).toEqual({ headers: [], rows: [], headerRowIndex: 0, omittedShort: 0 });
  });
});

describe('processor adapters', () => {
  it('Paystack-style transactions export (Naira)', () => {
    const csv = [
      'Reference,Amount,Fees,Status,Channel,Customer Email,Paid At,Settlement,Settled At,Currency',
      'ojf_1,"10,000.00",250.00,success,card,a@example.com,2026-11-03 10:00:00,STL-1,2026-11-04 09:00:00,NGN',
      'ojf_2,500.00,0,abandoned,card,b@example.com,2026-11-03 11:00:00,,,NGN',
      'ojf_3,100.00,1.50,success,card,c@example.com,2026-11-03 12:00:00,,,USD',
    ].join('\n');
    const r = parseProcessorCsv(csv, { filename: 'paystack-nov.csv' });
    expect(r.provider).toBe('paystack');
    expect(r.records).toHaveLength(2);
    const t = r.records[0] as ProcessorTransaction;
    expect(t).toMatchObject({ kind: 'collection', reference: 'ojf_1', amount: 1_000_000, fee: 25_000, net: 975_000, status: 'success', settlementId: 'STL-1', line: 2 });
    expect(t.settlementDate).toBe(parseDate('2026-11-04 09:00'));
    expect(r.records[1]).toMatchObject({ status: 'abandoned' });
    expect(r.issues[0]?.message).toMatch(/non-NGN/);
  });

  it('kobo amounts are detected from the header', () => {
    const r = parseProcessorCsv('reference,amount (kobo),fees (kobo),status,paid_at\nx1,150000,2250,success,2026-11-03');
    expect(r.records[0]).toMatchObject({ amount: 150000, fee: 2250 });
  });

  it('Paystack-style transfers export', () => {
    const csv = 'Reference,Transfer Code,Amount,Status,Recipient,Created At,Updated At\nTRF-1,TRF_x,"5,000",pending,Vendor,2026-11-03 09:00,2026-11-03 09:00';
    const t = parseProcessorCsv(csv).records[0] as ProcessorTransfer;
    expect(t).toMatchObject({ kind: 'transfer', reference: 'TRF-1', amount: 500_000, status: 'pending', recipient: 'Vendor' });
  });

  it('Flutterwave-style export', () => {
    const csv = 'tx_ref,flw_ref,amount,app_fee,status,payment_type,created_at,customer_email\nORD-9,FLW-1,"20,000",280,successful,card,2026-11-03T10:00:00Z,z@example.com';
    const r = parseProcessorCsv(csv);
    expect(r.provider).toBe('flutterwave');
    expect(r.records[0]).toMatchObject({ reference: 'ORD-9', amount: 2_000_000, fee: 28_000, status: 'success', channel: 'card' });
  });

  it('Monnify-style export derives the fee from the settlement amount', () => {
    const csv = 'Transaction Reference,Payment Reference,Amount Paid,Amount Payable,Payment Status,Payment Method,Completed On,Settlement Reference\nMNFY|1,PAY-1,"10,000.00","9,840.00",PAID,ACCOUNT_TRANSFER,03/11/2026 10:00,STL-M-1';
    const r = parseProcessorCsv(csv);
    expect(r.provider).toBe('monnify');
    expect(r.records[0]).toMatchObject({ reference: 'MNFY|1', amount: 1_000_000, fee: 16_000, net: 984_000, status: 'success', settlementId: 'STL-M-1' });
  });

  it('reports missing required columns instead of guessing', () => {
    const r = parseProcessorCsv('foo,bar\n1,2');
    expect(r.records).toHaveLength(0);
    expect(r.issues[0]?.message).toMatch(/missing required columns/);
  });

  it('skips bad rows with a line number', () => {
    const r = parseProcessorCsv('reference,amount,status,paid_at\nok,10,success,2026-11-03\nbad,1.234,success,2026-11-03\nbad2,10,success,someday');
    expect(r.records).toHaveLength(1);
    expect(r.issues.map((i) => i.line)).toEqual([3, 4]);
  });

  it('detects providers by filename then headers', () => {
    expect(detectProvider([], 'moniepoint-export.csv')).toBe('moniepoint');
    expect(detectProvider(['Reference', 'Paid At', 'Fees'])).toBe('paystack');
    expect(detectProvider(['a', 'b'])).toBe('generic');
  });

  it('normalises statuses', () => {
    expect(['successful', 'PAID', 'Completed'].map(normalizeStatus)).toEqual(['success', 'success', 'success']);
    expect(['Declined', 'reversed', 'abandoned', 'processing', null].map(normalizeStatus)).toEqual(['failed', 'reversed', 'abandoned', 'pending', 'pending']);
  });
});

describe('bank adapters', () => {
  it('GTBank-style layout with preamble and footer', () => {
    const csv = [
      'Account Name:,FICTIONAL LTD',
      'Opening Balance:,"1,000.00"',
      'Trans. Date,Value. Date,Reference,Debits,Credits,Balance,Originating Branch,Remarks',
      '03-Nov-2026,03-Nov-2026,NIP1,,"9,750.00","10,750.00",E-CHANNELS,PAYSTACK/STL-1',
      '04-Nov-2026,04-Nov-2026,SMS,4.00,,"10,746.00",E-CHANNELS,SMS ALERT CHARGES',
      'Closing Balance,,,,,"10,746.00",,',
    ].join('\n');
    const r = parseBankCsv(csv);
    expect(r.layout.preset?.id).toBe('gtbank');
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0]).toMatchObject({ credit: 975_000, debit: 0, reference: 'NIP1', narration: 'PAYSTACK/STL-1', balance: 1_075_000 });
    expect(r.lines[1]).toMatchObject({ debit: 400, credit: 0 });
  });

  it('FirstBank-style Withdrawals/Lodgements', () => {
    const r = parseBankCsv('Trans Date,Reference,Narration,Value Date,Withdrawals,Lodgements,Balance\n03/11/2026,R1,TRF FROM ADA,03/11/2026,,500.00,500.00');
    expect(r.layout.preset?.id).toBe('firstbank');
    expect(r.lines[0]).toMatchObject({ credit: 50_000 });
  });

  it('single signed amount column with DR/CR', () => {
    const r = parseBankCsv('Date,Description,Amount,Type\n2026-11-03,In,100.00,CR\n2026-11-03,Out,40.00,DR\n2026-11-03,Out2,-10.00,');
    expect(r.lines.map((l) => [l.credit, l.debit])).toEqual([[10_000, 0], [0, 4_000], [0, 1_000]]);
  });

  it('asks for a mapping when the layout is unknown, then honours it', () => {
    const csv = 'Txn Day,Info,Outflow,Inflow\n2026-11-03,PAYSTACK STL-9,,"1,000.00"';
    const detected = detectBankLayout(readBankTable(csv).headers);
    expect(detected.ok).toBe(false);
    expect(detected.missing).toEqual(['date', 'narration', 'credit (or amount)']);
    const r = parseBankCsv(csv, { mapping: { date: 'Txn Day', narration: 'Info', credit: 'Inflow', debit: 'Outflow' } });
    expect(r.layout.ok).toBe(true);
    expect(r.lines[0]).toMatchObject({ credit: 100_000, narration: 'PAYSTACK STL-9' });
  });
});

describe('ledger adapters', () => {
  it('groups journal lines into balanced journals', () => {
    const csv = [
      'entry_id,posted_at,reference,account,debit,credit,description,idempotency_key',
      'J1,2026-11-03 10:00,ojf_1,Assets:Processor_Clearing:Paystack,100.00,,Order 1,evt_1',
      'J1,2026-11-03 10:00,ojf_1,revenue:sales,,100.00,Order 1,evt_1',
      'J2,2026-11-03 11:00,ojf_2,assets:processor_clearing:paystack,50.00,,Bad,evt_2',
      'J2,2026-11-03 11:00,ojf_2,revenue:sales,,40.00,Bad,evt_2',
      'J3,2026-11-03 12:00,ojf_3,revenue:sales,10.00,10.00,Both sides,evt_3',
    ].join('\n');
    const r = parseLedgerCsv(csv);
    expect(r.format).toBe('journal');
    expect(r.journals).toHaveLength(1);
    expect(r.journals[0]).toMatchObject({ id: 'J1', idempotencyKey: 'evt_1', reference: 'ojf_1' });
    expect(r.journals[0]!.postings[0]).toEqual({ account: 'assets:processor_clearing:paystack', direction: 'debit', amount: 10_000 });
    expect(r.issues.map((i) => i.message).join(' ')).toMatch(/exactly one of debit or credit[\s\S]*J2 does not balance/);
  });

  it('turns an orders export into collection journals, skipping unpaid orders', () => {
    const csv = 'order_id,reference,amount,status,created_at,provider\nORD-1,ojf_1,"2,500.00",paid,2026-11-03,Paystack\nORD-2,ojf_2,100,pending,2026-11-03,paystack';
    const r = parseLedgerCsv(csv);
    expect(r.format).toBe('orders');
    expect(r.journals).toHaveLength(1);
    expect(r.journals[0]!.postings).toEqual([
      { account: 'assets:processor_clearing:paystack', direction: 'debit', amount: 250_000 },
      { account: 'revenue:sales', direction: 'credit', amount: 250_000 },
    ]);
  });

  it('rejects unrecognised files', () => {
    expect(parseLedgerCsv('x,y\n1,2').format).toBe('unknown');
  });
});
