// Copies the synthetic sample CSVs into public/ so the "Try with sample data"
// button can load them as static files. No network calls beyond this origin.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const from = join(import.meta.dirname, '..', '..', '..', 'samples');
const to = join(import.meta.dirname, '..', 'public', 'samples');
mkdirSync(to, { recursive: true });
for (const f of readdirSync(from)) if (f.endsWith('.csv') || f.endsWith('.json')) cpSync(join(from, f), join(to, f));
