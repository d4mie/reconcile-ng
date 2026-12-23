import {
  detectBankLayout,
  parseDate,
  readBankTable,
  reconcileFiles,
  staffCheckFiles,
  type BankField,
  type BankLayoutDetection,
  type ColumnMapping,
  type InputFile,
  type ReconcileReport,
  type StaffCheckReport,
} from '@reconcile-ng/engine';

export interface Inputs {
  processor: InputFile[];
  bank: InputFile | null;
  ledger: InputFile | null;
}

export interface StaffInputs {
  claims: InputFile | null;
  bank: InputFile | null;
  spendingLimit: string;
}

export const SAMPLE_AS_OF = '2026-11-07T18:00';
export const SAMPLE_STAFF_LIMIT = '50000';
export const SAMPLE_FILES = {
  processor: ['paystack-transactions.csv', 'paystack-transfers.csv'],
  bank: 'gtb-statement.csv',
  ledger: 'ledger-journal.csv',
};
export const SAMPLE_STAFF_FILES = {
  claims: 'staff-claims.csv',
  bank: 'staff-bank-statement.csv',
};

export function readFile(file: File): Promise<InputFile> {
  return file.text().then((text) => ({ name: file.name, text }));
}

export async function loadSamples(basePath = '', variant: 'standard' | 'unknown-bank' = 'standard'): Promise<Inputs> {
  const get = async (name: string): Promise<InputFile> => {
    const res = await fetch(`${basePath}/samples/${name}`);
    if (!res.ok) throw new Error(`Could not load sample ${name}`);
    return { name, text: await res.text() };
  };
  const [processor, bank, ledger] = await Promise.all([Promise.all(SAMPLE_FILES.processor.map(get)), get(variant === 'standard' ? SAMPLE_FILES.bank : 'unknown-bank-statement.csv'), get(SAMPLE_FILES.ledger)]);
  return { processor, bank, ledger };
}

export async function loadStaffSamples(basePath = ''): Promise<StaffInputs> {
  const get = async (name: string): Promise<InputFile> => {
    const res = await fetch(`${basePath}/samples/${name}`);
    if (!res.ok) throw new Error(`Could not load sample ${name}`);
    return { name, text: await res.text() };
  };
  const [claims, bank] = await Promise.all([get(SAMPLE_STAFF_FILES.claims), get(SAMPLE_STAFF_FILES.bank)]);
  return { claims, bank, spendingLimit: SAMPLE_STAFF_LIMIT };
}

export function inspectBank(bank: InputFile, mapping?: ColumnMapping<BankField>, side: 'in' | 'out' = 'in'): { headers: string[]; preview: string[][]; layout: BankLayoutDetection } {
  const table = readBankTable(bank.text);
  return { headers: table.headers, preview: table.rows.slice(0, 3), layout: detectBankLayout(table.headers, mapping, side) };
}

/** datetime-local value (no offset) is interpreted as West Africa Time by the engine. */
export function run(inputs: Required<{ [K in keyof Inputs]: NonNullable<Inputs[K]> }>, asOfLocal: string, bankMapping?: ColumnMapping<BankField>): ReconcileReport {
  return reconcileFiles({ ...inputs, bankMapping }, { asOf: parseDate(asOfLocal) });
}

export function runStaff(inputs: { claims: InputFile; bank: InputFile; spendingLimit: string }, bankMapping?: ColumnMapping<BankField>): StaffCheckReport {
  return staffCheckFiles({ claims: inputs.claims, bank: inputs.bank, bankMapping, spendingLimit: inputs.spendingLimit });
}

export function nowLocalInput(): string {
  // Current time in WAT, formatted for <input type="datetime-local">.
  const d = new Date(Date.now() + 60 * 60_000);
  return d.toISOString().slice(0, 16);
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
