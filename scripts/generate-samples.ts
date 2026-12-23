/**
 * Generates the SYNTHETIC sample dataset in samples/.
 *
 * Everything here is invented: the business, customers, references and
 * amounts. A seeded PRNG keeps the output byte-for-byte reproducible.
 * Each planted problem is listed in samples/expected-exceptions.json,
 * which the test suite uses as the answer key.
 *
 *   npm run samples
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { computeFee, DEFAULT_FEE_SCHEDULE, formatNaira, koboToDecimalString, toCsv, type FeeRule } from '../packages/engine/src/index';

const OUT = join(import.meta.dirname, '..', 'samples');
mkdirSync(OUT, { recursive: true });

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261107);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const refChars = 'abcdefghijkmnpqrstuvwxyz23456789';
const randomRef = () => 'ojf_' + Array.from({ length: 10 }, () => pick([...refChars])).join('');
const naira = (k: number) => koboToDecimalString(k);
const pad = (n: number) => String(n).padStart(2, '0');
const ts = (d: number, h: number, m: number, s = 0) => `2026-11-${pad(d)} ${pad(h)}:${pad(m)}:${pad(s)}`;
const gtbDate = (d: number) => `${pad(d)}-Nov-2026`;

const PAYSTACK = DEFAULT_FEE_SCHEDULE.rules.find((r) => r.id === 'paystack-ng-local') as FeeRule;
const FIRST_NAMES = ['adaeze', 'tunde', 'chiamaka', 'emeka', 'funmi', 'ibrahim', 'kemi', 'musa', 'ngozi', 'segun', 'temi', 'yusuf', 'zainab', 'obinna', 'halima', 'bayo'];
const CHANNELS = ['card', 'card', 'card', 'bank_transfer', 'ussd', 'bank'];

interface Txn {
  reference: string;
  amount: number;
  fee: number;
  status: string;
  channel: string;
  email: string;
  day: number;
  hour: number;
  minute: number;
  settlement: string;
  settledDay: number | null;
  orderId: string;
}

interface Expected {
  type: string;
  subtype: string | null;
  reference: string;
  note: string;
}
const expected: Expected[] = [];
const plant = (type: string, subtype: string | null, reference: string, note: string) => expected.push({ type, subtype, reference, note });

let orderSeq = 10400;
let customerSeq = 1;
function makeTxn(day: number, overrides: Partial<Txn> = {}): Txn {
  const amount = int(30, 5000) * 5000; // NGN 1,500 to NGN 250,000 in NGN 50 steps
  const t: Txn = {
    reference: randomRef(),
    amount,
    fee: computeFee(PAYSTACK, amount),
    status: 'success',
    channel: pick(CHANNELS),
    email: `${pick(FIRST_NAMES)}.${customerSeq++}@example.com`,
    day,
    hour: int(8, 21),
    minute: int(0, 59),
    settlement: `STL-PSK-202611${pad(day + 1)}-01`,
    settledDay: day + 1,
    orderId: `ORD-${orderSeq++}`,
    ...overrides,
  };
  if (overrides.amount !== undefined && overrides.fee === undefined) t.fee = computeFee(PAYSTACK, t.amount);
  return t;
}

// ---- Processor collections ------------------------------------------------
const txns: Txn[] = [];
for (const day of [2, 3, 4, 5, 6]) for (let i = 0; i < 7; i++) txns.push(makeTxn(day));
txns.sort((a, b) => a.day - b.day || a.hour - b.hour || a.minute - b.minute);

// Day 6 settles on 7 Nov, after the statement ends: reported as "not yet due", not missing.
const byDay = (d: number) => txns.filter((t) => t.day === d && t.status === 'success');

// Fuzzy matches: the ledger stored the order id instead of the Paystack reference.
const fuzzyA = byDay(2)[1]!;
const fuzzyB = byDay(4)[2]!;

// missing_in_ledger: paid on Paystack, never booked.
const notBooked = byDay(3)[4]!;
plant('missing_in_ledger', 'processor_payment_not_booked', notBooked.reference, 'Paystack payment with no ledger journal');

// amount_mismatch: ledger booked NGN 15,000 for a NGN 15,500 payment.
const mismatch = makeTxn(4, { amount: 1_550_000, channel: 'card', hour: 13, minute: 10 });
txns.push(mismatch);
plant('amount_mismatch', 'processor_vs_ledger', mismatch.reference, 'Ledger booked NGN 15,000 instead of NGN 15,500');

// fee_mismatch x2: cap not applied; NGN 100 flat not waived under NGN 2,500.
const capBreach = makeTxn(3, { amount: 18_000_000, channel: 'card', hour: 11, minute: 2 });
capBreach.fee = 280_000;
txns.push(capBreach);
plant('fee_mismatch', 'overcharged', capBreach.reference, 'NGN 2,800 fee on NGN 180,000; schedule caps at NGN 2,000');
const smallFee = makeTxn(5, { amount: 200_000, channel: 'ussd', hour: 9, minute: 41 });
smallFee.fee = 13_000;
txns.push(smallFee);
plant('fee_mismatch', 'overcharged', smallFee.reference, 'NGN 130 fee on NGN 2,000; NGN 100 flat should be waived');

// duplicate (double_ledger_credit): webhook replayed, same idempotency key posted twice.
const replayed = byDay(5)[3]!;
plant('duplicate', 'double_ledger_credit', replayed.reference, 'Same payment booked twice by a replayed webhook');

// missing_in_processor (status failed): ledger booked a payment Paystack reports as failed.
const failedButBooked = makeTxn(4, { status: 'failed', amount: 4_500_000, channel: 'card', hour: 16, minute: 30, settlement: '', settledDay: null });
txns.push(failedButBooked);
plant('missing_in_processor', 'processor_status_failed', failedButBooked.reference, 'Ledger booked a payment that failed on Paystack');

// Abandoned checkouts: present in the export, correctly ignored.
txns.push(makeTxn(3, { status: 'abandoned', hour: 19, minute: 5, settlement: '', settledDay: null }));
txns.push(makeTxn(5, { status: 'abandoned', hour: 20, minute: 48, settlement: '', settledDay: null }));

// missing_in_bank (settlement): a second batch for 3 Nov payments that never landed.
const lostBatch = 'STL-PSK-20261104-02';
for (const t of byDay(3).slice(5, 7)) t.settlement = lostBatch;
plant('missing_in_bank', 'settlement_not_received', lostBatch, 'Settlement batch never credited to the bank');

txns.sort((a, b) => a.day - b.day || a.hour - b.hour || a.minute - b.minute);

// missing_in_processor (no payment at all): a ledger credit for a reference Paystack never saw.
const ghostRef = randomRef();
plant('missing_in_processor', 'ledger_credit_without_payment', ghostRef, 'Ledger credit with no Paystack payment');

writeFileSync(
  join(OUT, 'paystack-transactions.csv'),
  'SYNTHETIC SAMPLE DATA - Paystack-style transactions export for Oja Foods Ltd (fictional). Not real customers or payments.\n' +
    toCsv(
      ['Reference', 'Amount', 'Fees', 'Status', 'Channel', 'Card Origin', 'Customer Email', 'Paid At', 'Settlement', 'Settled At', 'Currency'],
      txns.map((t) => [
        t.reference,
        naira(t.amount),
        t.status === 'success' ? naira(t.fee) : '0.00',
        t.status,
        t.channel,
        'local',
        t.email,
        ts(t.day, t.hour, t.minute, int(0, 59)),
        t.status === 'success' ? t.settlement : '',
        t.status === 'success' && t.settledDay ? ts(t.settledDay, 9, 0) : '',
        'NGN',
      ]),
    ),
);

// ---- Processor transfers ---------------------------------------------------
interface Transfer { reference: string; amount: number; status: string; recipient: string; reason: string; created: string; updated: string }
const transfers: Transfer[] = [
  { reference: 'TRF-OJF-2026-0201', amount: 35_000_000, status: 'success', recipient: 'Ikeja Farm Supplies (fictional)', reason: 'Supplier invoice 0201', created: ts(3, 10, 0), updated: ts(3, 10, 1) },
  { reference: 'TRF-OJF-2026-0202', amount: 12_500_000, status: 'success', recipient: 'Lekki Packaging Co (fictional)', reason: 'Packaging', created: ts(4, 11, 15), updated: ts(4, 11, 16) },
  { reference: 'TRF-OJF-2026-0203', amount: 8_000_000, status: 'failed', recipient: 'Yaba Logistics (fictional)', reason: 'Dispatch riders', created: ts(4, 9, 30), updated: ts(4, 9, 45) },
  { reference: 'TRF-OJF-2026-0204', amount: 22_000_000, status: 'pending', recipient: 'Abeokuta Grains (fictional)', reason: 'Supplier invoice 0204', created: ts(5, 9, 0), updated: ts(5, 9, 0) },
  { reference: 'TRF-OJF-2026-0205', amount: 6_750_000, status: 'failed', recipient: 'Surulere Gas (fictional)', reason: 'Cooking gas refill', created: ts(5, 12, 0), updated: ts(5, 12, 20) },
  { reference: 'TRF-OJF-2026-0206', amount: 4_300_000, status: 'pending', recipient: 'Ojota Market Stall 14 (fictional)', reason: 'Vegetables', created: ts(6, 10, 0), updated: ts(6, 10, 0) },
  { reference: 'TRF-OJF-2026-0207', amount: 9_900_000, status: 'pending', recipient: 'Mushin Cold Room (fictional)', reason: 'Cold storage', created: ts(7, 15, 0), updated: ts(7, 15, 0) },
];
plant('stuck_transfer', 'pending_over_48h', 'TRF-OJF-2026-0204', 'Pending 57h at the as-of time');
plant('stuck_transfer', 'failed_not_reversed_in_ledger', 'TRF-OJF-2026-0205', 'Failed 54h ago; ledger debit never reversed');
plant('stuck_transfer', 'pending_over_24h', 'TRF-OJF-2026-0206', 'Pending 32h at the as-of time');

writeFileSync(
  join(OUT, 'paystack-transfers.csv'),
  'SYNTHETIC SAMPLE DATA - Paystack-style transfers export (fictional recipients).\n' +
    toCsv(
      ['Reference', 'Transfer Code', 'Amount', 'Status', 'Recipient', 'Reason', 'Created At', 'Updated At', 'Currency'],
      transfers.map((t, i) => [t.reference, `TRF_synthetic${String(i + 1).padStart(3, '0')}`, naira(t.amount), t.status, t.recipient, t.reason, t.created, t.updated, 'NGN']),
    ),
);

// ---- Ledger (double-entry journal lines) ------------------------------------
type Line = [string, string, string, string, string, string, string, string];
const ledger: Line[] = [];
let jrn = 1;
const journal = (postedAt: string, reference: string, description: string, idem: string, postings: [string, 'dr' | 'cr', number][]) => {
  const id = `JRN-${String(jrn++).padStart(4, '0')}`;
  for (const [account, dir, amount] of postings)
    ledger.push([id, postedAt, reference, account, dir === 'dr' ? naira(amount) : '', dir === 'cr' ? naira(amount) : '', description, idem]);
  return id;
};
const CLEARING = 'assets:processor_clearing:paystack';

for (const t of txns) {
  const booked = t.status === 'success' || t === failedButBooked;
  if (!booked || t === notBooked) continue;
  const isFuzzy = t === fuzzyA || t === fuzzyB;
  const ledgerRef = isFuzzy ? t.orderId : t.reference;
  const amount = t === mismatch ? 1_500_000 : t.amount;
  const when = ts(t.day, t.hour, Math.min(t.minute + 1, 59), 30);
  const desc = `Order ${t.orderId} paid by ${t.email}`;
  journal(when, ledgerRef, desc, `evt_charge_${t.reference}`, [[CLEARING, 'dr', amount], ['revenue:sales', 'cr', amount]]);
  if (t === replayed) journal(ts(t.day, t.hour, Math.min(t.minute + 6, 59), 2), ledgerRef, desc, `evt_charge_${t.reference}`, [[CLEARING, 'dr', amount], ['revenue:sales', 'cr', amount]]);
}
journal(ts(5, 14, 20), ghostRef, 'Order ORD-10999 marked paid manually by support', 'manual_ORD-10999', [[CLEARING, 'dr', 2_750_000], ['revenue:sales', 'cr', 2_750_000]]);

// Direct bank receipts (customers paying invoices by bank transfer).
const directReceipts = [
  { ref: 'INV-2026-0112', amount: 47_500_000, day: 3, payer: 'CHUKWU ENTERPRISES' },
  { ref: 'INV-2026-0115', amount: 12_000_000, day: 5, payer: 'BELLO CATERING' },
];
for (const r of directReceipts) journal(ts(r.day, 12, 0), r.ref, `Invoice ${r.ref} paid by bank transfer`, `inv_${r.ref}`, [['assets:bank:gtb', 'dr', r.amount], ['revenue:sales', 'cr', r.amount]]);
journal(ts(6, 11, 0), 'INV-2026-0117', 'Invoice INV-2026-0117 marked paid (bank transfer)', 'inv_INV-2026-0117', [['assets:bank:gtb', 'dr', 31_000_000], ['revenue:sales', 'cr', 31_000_000]]);
plant('missing_in_bank', 'ledger_receipt_not_in_bank', 'INV-2026-0117', 'Ledger says paid into GTB; no credit on the statement');

// Payouts through Paystack transfers.
const payoutJournals = new Map<string, string>();
for (const t of transfers.filter((x) => x.reference !== 'TRF-OJF-2026-0207')) {
  payoutJournals.set(t.reference, journal(t.created, t.reference, `Payout to ${t.recipient}`, `payout_${t.reference}`, [['liabilities:supplier_payables', 'dr', t.amount], [CLEARING, 'cr', t.amount]]));
}
// 0203 failed and was correctly reversed; 0205 failed and was not.
journal(ts(4, 10, 5), 'TRF-OJF-2026-0203', 'Reversal: transfer TRF-OJF-2026-0203 failed', 'payout_TRF-OJF-2026-0203:reversal', [[CLEARING, 'dr', 8_000_000], ['liabilities:supplier_payables', 'cr', 8_000_000]]);

ledger.sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
writeFileSync(
  join(OUT, 'ledger-journal.csv'),
  toCsv(['entry_id', 'posted_at', 'reference', 'account', 'debit', 'credit', 'description', 'idempotency_key'], ledger),
);

// ---- Bank statement (GTBank-style layout) -----------------------------------
interface BankRow { day: number; ref: string; debit: number; credit: number; remarks: string }
const bank: BankRow[] = [];
const settlements = new Map<string, { net: number; day: number }>();
for (const t of txns) {
  if (t.status !== 'success' || !t.settlement) continue;
  const s = settlements.get(t.settlement) ?? { net: 0, day: t.settledDay! };
  s.net += t.amount - t.fee;
  settlements.set(t.settlement, s);
}
let nip = 100230;
for (const [id, s] of [...settlements].sort()) {
  if (id === lostBatch || s.day > 6) continue;
  let credit = s.net;
  if (id === 'STL-PSK-20261106-01') {
    credit = s.net - 500_000;
    plant('partial_settlement', null, id, 'Bank received NGN 5,000 less than the batch net');
  }
  bank.push({ day: s.day, ref: `NIP${nip++}`, debit: 0, credit, remarks: `PAYSTACK PAYMENTS LTD/${id}/OJA FOODS LTD` });
  if (id === 'STL-PSK-20261104-01') {
    bank.push({ day: s.day, ref: `NIP${nip++}`, debit: 0, credit, remarks: `PAYSTACK PAYMENTS LTD/${id}/OJA FOODS LTD` });
    plant('duplicate', 'double_settlement', id, 'Same settlement credited twice');
  }
}
for (const r of directReceipts) bank.push({ day: r.day, ref: `NIP${nip++}`, debit: 0, credit: r.amount, remarks: `NIP TRF FROM ${r.payer}/${r.ref}` });
const unbookedRef = `NIP${nip}`;
bank.push({ day: 6, ref: unbookedRef, debit: 0, credit: 8_500_000, remarks: 'NIP TRF FROM ADEBAYO TRADING/INV-2026-0121' });
plant('missing_in_ledger', 'bank_credit_not_booked', unbookedRef, 'Customer transfer for INV-2026-0121 received but never booked');
bank.push({ day: 2, ref: 'SAL-NOV', debit: 120_000_000, credit: 0, remarks: 'SALARY BATCH NOV 2026' });
bank.push({ day: 4, ref: 'RENT-Q4', debit: 75_000_000, credit: 0, remarks: 'TRANSFER TO LANDLORD - SHOP RENT' });
bank.push({ day: 5, ref: 'SMS', debit: 400, credit: 0, remarks: 'SMS ALERT CHARGES' });
bank.push({ day: 6, ref: 'STD', debit: 5_000, credit: 0, remarks: 'ELECTRONIC MONEY TRANSFER LEVY' });
bank.sort((a, b) => a.day - b.day || a.ref.localeCompare(b.ref));

let balance = 250_000_000;
const bankRows = bank.map((b) => {
  balance += b.credit - b.debit;
  const fmt = (k: number) => formatNaira(k, { symbol: false });
  return [gtbDate(b.day), gtbDate(b.day), b.ref, b.debit ? fmt(b.debit) : '', b.credit ? fmt(b.credit) : '', fmt(balance), 'E-CHANNELS', b.remarks];
});
const preamble = [
  'SYNTHETIC SAMPLE DATA - GTBank-style statement layout. Fictional account.',
  'Account Name:,OJA FOODS LTD (FICTIONAL)',
  'Account Number:,0000000000',
  'Period:,02-Nov-2026 to 06-Nov-2026',
  'Opening Balance:,"2,500,000.00"',
  '',
].join('\n');
writeFileSync(
  join(OUT, 'gtb-statement.csv'),
  preamble + toCsv(['Trans. Date', 'Value. Date', 'Reference', 'Debits', 'Credits', 'Balance', 'Originating Branch', 'Remarks'], bankRows),
);

// Same statement in an unfamiliar layout, to demo the column-mapping step.
writeFileSync(
  join(OUT, 'unknown-bank-statement.csv'),
  'SYNTHETIC SAMPLE DATA - unfamiliar bank layout for the column-mapping demo.\n' +
    toCsv(
      ['Txn Day', 'Info', 'Outflow', 'Inflow', 'Running Total'],
      bank.map((b, i) => [`2026-11-${pad(b.day)}`, b.remarks, b.debit ? naira(b.debit) : '', b.credit ? naira(b.credit) : '', bankRows[i]![5]]),
    ),
);

expected.sort((a, b) => a.type.localeCompare(b.type) || a.reference.localeCompare(b.reference));
writeFileSync(
  join(OUT, 'expected-exceptions.json'),
  JSON.stringify({ synthetic: true, asOf: '2026-11-07T18:00:00+01:00', exceptions: expected }, null, 2) + '\n',
);
console.log(`Wrote ${txns.length} transactions, ${transfers.length} transfers, ${bank.length} bank lines, ${jrn - 1} journals, ${expected.length} planted exceptions.`);

// Staff spending sample. Written after the money-in files so the existing
// seeded generator stays byte-for-byte unchanged.
const staffClaims = [
  ['03-Nov-2026', 'Adaeze Nwosu', '15000.00', 'Fuel for delivery van', 'yes', 'EXP-101'],
  ['03-Nov-2026', 'Tunde Bakare', '4500.00', 'Team lunch', 'no', 'EXP-102'],
  ['04-Nov-2026', 'Funmi Adeyemi', '12000.00', 'Packaging supplies', 'yes', 'EXP-103'],
  ['04-Nov-2026', 'Funmi Adeyemi', '12000.00', 'Packaging supplies', 'yes', 'EXP-103'],
  ['04-Nov-2026', 'Chinedu Okoro', '8000.00', 'Airport taxi', 'yes', 'EXP-104'],
  ['05-Nov-2026', 'Adaeze Nwosu', '25000.00', 'Overnight hotel', 'yes', 'EXP-105'],
  ['05-Nov-2026', 'Funmi Adeyemi', '22000.00', 'Shop printer', 'yes', 'EXP-106'],
  ['06-Nov-2026', 'Funmi Adeyemi', '18000.00', 'Market travel', 'yes', 'EXP-107'],
];
writeFileSync(
  join(OUT, 'staff-claims.csv'),
  'SYNTHETIC SAMPLE DATA - staff claims for fictional Oja Foods staff. No real people.\n' +
    toCsv(['Date', 'Staff', 'Amount', 'Description', 'Receipt', 'Reference'], staffClaims),
);

const staffBank = [
  { day: 3, ref: 'NIP3001', debit: 1_500_000, credit: 0, remarks: 'NIP TRF TO ADAEZE NWOSU/EXP-101' },
  { day: 3, ref: 'NIP3002', debit: 450_000, credit: 0, remarks: 'NIP TRF TO TUNDE BAKARE/EXP-102' },
  { day: 4, ref: 'NIP3003', debit: 1_200_000, credit: 0, remarks: 'NIP TRF TO FUNMI ADEYEMI/EXP-103' },
  { day: 4, ref: 'NIP3004', debit: 850_000, credit: 0, remarks: 'NIP TRF TO CHINEDU OKORO/EXP-104' },
  { day: 5, ref: 'NIP3005', debit: 2_200_000, credit: 0, remarks: 'NIP TRF TO FUNMI ADEYEMI/EXP-106' },
  { day: 5, ref: 'NIP3006', debit: 900_000, credit: 0, remarks: 'NIP TRF TO TUNDE BAKARE/EXP-199' },
  { day: 6, ref: 'NIP3007', debit: 1_800_000, credit: 0, remarks: 'NIP TRF TO FUNMI ADEYEMI/EXP-107' },
  { day: 2, ref: 'SAL-NOV', debit: 120_000_000, credit: 0, remarks: 'SALARY BATCH NOV 2026' },
  { day: 4, ref: 'RENT-Q4', debit: 75_000_000, credit: 0, remarks: 'TRANSFER TO LANDLORD - SHOP RENT' },
  { day: 5, ref: 'SMS', debit: 400, credit: 0, remarks: 'SMS ALERT CHARGES' },
  { day: 6, ref: 'STD', debit: 5_000, credit: 0, remarks: 'ELECTRONIC MONEY TRANSFER LEVY' },
  { day: 6, ref: 'NIP3099', debit: 0, credit: 5_000_000, remarks: 'NIP TRF FROM CUSTOMER/INV-STAFF-IGNORE' },
];
staffBank.sort((a, b) => a.day - b.day || a.ref.localeCompare(b.ref));
let staffBalance = 400_000_000;
const staffBankRows = staffBank.map((b) => {
  staffBalance += b.credit - b.debit;
  const fmt = (k: number) => formatNaira(k, { symbol: false });
  return [gtbDate(b.day), gtbDate(b.day), b.ref, b.debit ? fmt(b.debit) : '', b.credit ? fmt(b.credit) : '', fmt(staffBalance), 'E-CHANNELS', b.remarks];
});
writeFileSync(
  join(OUT, 'staff-bank-statement.csv'),
  [
    'SYNTHETIC SAMPLE DATA - GTBank-style statement for the staff spending check. Fictional account.',
    'Account Name:,OJA FOODS LTD (FICTIONAL)',
    'Account Number:,0000000000',
    'Period:,02-Nov-2026 to 06-Nov-2026',
    '',
  ].join('\n') + toCsv(['Trans. Date', 'Value. Date', 'Reference', 'Debits', 'Credits', 'Balance', 'Originating Branch', 'Remarks'], staffBankRows),
);

writeFileSync(
  join(OUT, 'staff-expected-exceptions.json'),
  JSON.stringify(
    {
      synthetic: true,
      spendingLimitNgn: 50000,
      exceptions: [
        { type: 'missing_receipt', reference: 'EXP-102', note: 'Tunde Bakare claimed lunch with no receipt' },
        { type: 'duplicate_claim', reference: 'EXP-103', note: 'Funmi Adeyemi claimed packaging supplies twice' },
        { type: 'amount_mismatch', reference: 'EXP-104', note: 'Claimed NGN 8,000; bank paid NGN 8,500' },
        { type: 'claim_not_in_bank', reference: 'EXP-105', note: 'Hotel claim never left the bank' },
        { type: 'bank_debit_no_claim', reference: 'NIP3006', note: 'Bank paid Tunde Bakare EXP-199 with no claim' },
        { type: 'over_limit', reference: 'Funmi Adeyemi', note: 'Funmi claimed NGN 64,000 against a NGN 50,000 limit' },
      ],
    },
    null,
    2,
  ) + '\n',
);
console.log('Wrote staff spending sample files.');
