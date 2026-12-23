# Reconcile NG

Reconcile Nigerian payment processor settlements, bank statements and ledgers. Also check staff spending against the bank.

**Live demo: https://d4mie.github.io/reconcile-ng/** (click "Try with sample data"; everything runs in your browser). Your files never leave this device. There is no upload and no analytics. Reconcile NG flags missing, duplicate, fee-mismatched, short-settled and stuck transactions.

![Reconcile NG report](docs/screenshots/2a-report-overview.png)
<!-- TODO: replace with a 90-second demo GIF (docs/demo.gif) -->

## The problem

A business that takes payments through Paystack, Flutterwave or Monnify has three versions of the truth:

1. **The processor** says which payments succeeded, what fee it took, and which settlement batch paid them out.
2. **The bank statement** says what actually arrived, usually as one lump credit per settlement batch.
3. **The ledger** says what the business thinks happened, often posted by webhook handlers.

They drift. Webhooks get replayed and book a payment twice. A settlement lands short, twice, or not at all. A fee is charged above the published cap. A transfer sits in `pending` for two days while the ledger already shows the money gone. Finding these by hand in three spreadsheets is slow and error-prone. Reconcile NG does it in one pass and tells you, in Naira, how far off you are.

## What it finds

| Bucket | Example |
| --- | --- |
| Matched | Exact on reference, or fuzzy on amount, date window and narration |
| Missing in ledger / processor / bank | Paid on Paystack but never booked; booked but never paid; settled but never received |
| Duplicate | Same settlement credited twice; same payment booked twice (with the reused idempotency key named) |
| Fee mismatch | Actual fee vs a [config-driven fee schedule](docs/fee-schedule.md) |
| Amount mismatch | Same reference, different amounts |
| Partial settlement | Bank received less than the batch net |
| Stuck or failed transfer | Pending past a 24h review / 48h escalation window, or failed without a ledger reversal |

Every exception carries the expected amount, actual amount, a signed variance (cash minus books, so negative means money is missing), and the source file line numbers. The summary totals each bucket and the net variance in ₦. Exceptions export to CSV and the full report to JSON.

**Staff spending check.** Add a bank statement and a staff claims list. Reconcile NG flags claims with no receipt, the same expense claimed twice, claim amounts that do not match the bank debit, claims with no bank debit, staff-looking bank debits with no claim, and a staff member over an optional spending limit. Salary, rent, bank charges and the ₦50 levy are left out. If you set no limit, that last check is skipped.

## Quickstart

Requires Node 20+.

```bash
git clone https://github.com/d4mie/reconcile-ng && cd reconcile-ng
npm install

# Web app: open http://localhost:3000 and click "Try with sample data"
npm run dev

# CLI
npm run build:cli
npx reconcile-ng \
  --processor samples/paystack-transactions.csv \
  --processor samples/paystack-transfers.csv \
  --bank samples/gtb-statement.csv \
  --ledger samples/ledger-journal.csv \
  --as-of 2026-11-07T18:00:00+01:00 \
  --out report.json

# Staff spending check
npx reconcile-ng --staff-check \
  --claims samples/staff-claims.csv \
  --bank samples/staff-bank-statement.csv \
  --limit 50000 \
  --out staff.json
```

Useful CLI flags: `--out report.csv` (exceptions only), `--fees my-fees.json`, `--bank-map "date=Txn Day,narration=Info,credit=Inflow,debit=Outflow"` for unknown bank layouts, `--review-hours` / `--escalate-hours`, and `--fail-on-exceptions` to use it in a cron job or CI. Run `npx reconcile-ng --help` for the rest.

Other scripts: `npm test`, `npm run lint`, `npm run typecheck`, `npm run samples` (regenerate the synthetic data), `npm run e2e -w @reconcile-ng/web` (browser test, after `npm run build`).

## Architecture

```mermaid
flowchart LR
  subgraph Inputs["CSV files (stay on your machine)"]
    P[Processor export<br/>Paystack / Flutterwave / Monnify / Squad / OPay / Moniepoint]
    B[Bank statement<br/>GTB, Access, Zenith, UBA, FirstBank, Kuda, Moniepoint or mapped]
    L[Ledger<br/>journal lines or orders]
  end
  subgraph Engine["@reconcile-ng/engine (pure TypeScript, no I/O)"]
    A[Adapters<br/>header detection, aliases,<br/>kobo + WAT parsing]
    M[Matcher<br/>exact ref, then scored fuzzy]
    R[Reconcile pipeline<br/>duplicates, fees, settlements,<br/>bank receipts, transfers]
    S[Report<br/>summary, CSV / JSON export]
  end
  P & B & L --> A --> M --> R --> S
  S --> W[Next.js static app<br/>runs in the browser]
  S --> C[CLI<br/>npx reconcile-ng]
```

- `packages/engine` is framework-free and has no Node, DOM or clock access (lint rules enforce this). The same code runs in the CLI and the browser. Given the same files and `asOf`, the output is identical.
- `apps/web` is a Next.js app built as a **static export**. There is no server to upload to. A browser test checks that the sample run makes no requests beyond the page's own static files.
- `packages/cli` bundles the engine into a single dependency-free file.
- Money is **integer kobo** end to end. Amount strings are parsed digit by digit, and percentages use BigInt with half-up rounding. Floats never touch money.
- Times without an offset are read as West Africa Time (UTC+01:00).

## How matching works

Matching runs in stages, each one-to-one:

1. **Clean up.** Every file is parsed into typed records: amounts in kobo, dates in WAT, references normalised (upper-case, punctuation removed). Bank preambles and footers are skipped by finding the most header-like row.
2. **Duplicates first.** Two successful processor rows with the same reference, or two ledger collections for one payment, are flagged before matching, so a duplicate can't steal another record's match.
3. **Processor ↔ ledger, per payment.**
   - *Exact pass:* same normalised reference.
   - *Fuzzy pass:* for what's left, score every pair whose amounts agree and whose dates are within 3 days:
     `score = 0.4 (amount agrees) + 0.2 × date closeness + 0.4 × text similarity`.
     Text similarity is 1 if one side quotes the other's reference, or both share a customer email or long id. Otherwise it is the word overlap. Pairs scoring at least 0.65 are accepted, best first. Same amount and same day alone scores 0.6, so two unrelated ₦5,000 payments are never paired blindly.
   - Exact matches with different amounts become **amount mismatches**. Leftovers become **missing in ledger** or **missing in processor**.
4. **Fees.** Each successful payment's fee is recomputed from the fee schedule and compared.
5. **Settlements ↔ bank.** Processor payments are grouped by settlement batch, and the expected net is summed. A bank credit is linked by the batch id in its narration, or failing that by exact amount within a −1 to +2 day window. Short means **partial settlement**, a second credit for the same batch means **double settlement**, and no credit after the window means **missing in bank**. Batches still inside the window are noted as "not yet due" rather than flagged.
6. **Bank ↔ ledger.** Remaining bank credits are matched, with the same two passes, to ledger entries that debit a bank account directly (e.g. invoices paid by transfer).
7. **Transfers.** Processor transfers are aged against `asOf`. Pending past 24h is flagged for review, past 48h it is escalated, and a failed transfer whose ledger debit was never reversed is flagged. Successful transfers must have a ledger payout, and vice versa.

The ledger side is a double-entry journal. See [docs/ledger-model.md](docs/ledger-model.md). Each finding names the [Webhook Torture Chamber](https://github.com/d4mie/webhook-torture-chamber) scenario that would have caught it before launch. The shared map is [packages/engine/src/findings/scenario-map.json](packages/engine/src/findings/scenario-map.json). It uses the finding ids from [webhook-torture-chamber `scenarios.json`](https://github.com/d4mie/webhook-torture-chamber/blob/main/scenarios.json).

These seven are detected from the processor export, the bank statement, or the ledger:

| Finding | What the books show |
| --- | --- |
| `refund_not_reflected` | The processor refunded the charge and the order is still marked paid. |
| `transfer_reversal_missing` | A payout was reversed, or the bank credited it back, and the ledger still shows the money gone. |
| `stale_event_accepted` | The same payment was booked again at least six hours later, or the ledger posted it at least six hours after it was paid. |
| `unit_confusion` | The two amounts for one payment differ by exactly 100. This is also an amount mismatch. |
| `status_regressed` | A successful payment has a later pending or failed row, and the order is no longer marked paid. |

`malformed_accepted` and `non_financial_posted` stay in the map as test-only. A CSV export does not contain the raw webhook body, and it does not contain event types that are not payments, so those two cannot be detected here without inventing a signal. The scenarios that cover them are `malformed-body` and `unknown-event`.

The web demo and `reconcile-ng --plain --lang pcm` also print a shop-owner summary in English, Nigerian Pidgin, Yoruba, Hausa or Igbo. English is the source of truth. The other four are first drafts and need a native speaker. A copy button puts a short WhatsApp text on the clipboard.

## Fees, timelines and other careful wording

- **Fees.** The default rule is Paystack Nigeria local pricing as listed on [paystack.com/pricing](https://paystack.com/pricing): 1.5% + ₦100, ₦100 waived under ₦2,500, capped at ₦2,000. Verify the current figures before relying on them, and override with `--fees`. No Flutterwave or Monnify defaults ship, because their pricing was not verified for this project. See [docs/fee-schedule.md](docs/fee-schedule.md).
- **Transfer windows.** The 24h and 48h thresholds are a nod to the Central Bank of Nigeria's expectations that failed electronic transfers and disputes are resolved promptly. They are configurable review thresholds chosen for this tool, not a statement of what any regulation requires. Check the current CBN circulars for your case.
- **Bank layouts.** Nigerian banks do not publish a CSV schema. Each bank is one file in `packages/engine/src/importers/banks` plus a synthetic fixture. Auto-detection is by header names. If a file does not match, the error names the columns that were found and the columns each bank file expects. Every bank layout in this repo is **unverified** until someone checks it against a real statement. See the list below.

## Supported files

All of these are **unverified** as fixed CSV layouts. Where a public page names fields, the importer comment cites it. Where it does not, the columns are a declared hypothesis and the error you get on a real file will say so.

| Kind | Names | Status |
| --- | --- | --- |
| Processor | Paystack, Flutterwave, Monnify, Squad, OPay, Moniepoint | unverified header row. Paystack's own help names Reference, Amount, Fees, Paid at, Channel and status, and says the CSV columns are chosen at export time. |
| Bank | GTBank, Access, Zenith, UBA, FirstBank, Kuda, Moniepoint | unverified. Kuda and Moniepoint use a declared hypothesis (Money In/Money Out, and Session ID) so a generic statement is not mislabelled. |

The same pass handles kobo and naira, ₦ and thousands separators, West Africa Time, day-first dates, references and names pulled out of transfer narrations, 7.5% VAT on a fee, the ₦50 electronic money transfer levy (still often narrated as stamp duty), a settlement batch that arrives as one credit on T+1 with fees taken off, and a POS batch. A row that cannot be read is counted and written in plain words. It is not dropped quietly.

## Sample data

All sample files are **synthetic**: a fictional business, `@example.com` customers, and generated references. They plant at least one case of every exception type, and `samples/expected-exceptions.json` is the answer key that the unit tests, the CLI check in CI, and the browser test all verify against. See [samples/README.md](samples/README.md).

## Screenshots

Dark-first glass UI with a light mode. Captured by the browser test (`SCREENSHOTS_DIR=... npm run e2e -w @reconcile-ng/web`) on synthetic data.

| Upload | Report overview |
| --- | --- |
| ![Upload](docs/screenshots/1-upload.png) | ![Report overview](docs/screenshots/2a-report-overview.png) |
| **Full report** | **Light mode** |
| ![Full report](docs/screenshots/2-report.png) | ![Light mode](docs/screenshots/5-report-light.png) |
| **Stuck transfers filter** | **Column mapping** |
| ![Stuck transfers](docs/screenshots/3-stuck-transfers.png) | ![Column mapping](docs/screenshots/4-column-mapping.png) |

Mobile: [report](docs/screenshots/6-mobile-report.png) · [buckets](docs/screenshots/6b-mobile-buckets.png) · [exceptions as cards](docs/screenshots/6c-mobile-exceptions.png)

### Design notes

Reconcile NG shares the **naira-ledger family** look with its sibling, Webhook Torture Chamber. Both use the same token sheet ([apps/web/app/tokens.css](apps/web/app/tokens.css)); each app sets only its accent. Here that is emerald, for "settled".

- **Materials by meaning:** solid surfaces for data, inset wells for previews, glass only for things that float (header, hero, inspector). The glass is a translucent fill with `saturate(180%) blur(22px)`, an inset top highlight and hairline ring, and a solid fallback when blur is unsupported.
- **Type:** Geist for text and Geist Mono for every ₦ figure, with tabular numbers so columns line up. Both are self-hosted, so the page makes no third-party requests.
- **Data visuals:** a variance waterfall (click a bar to filter), an outcome donut, a match-rate ring, a severity bar, and per-bucket meters. All are plain SVG with screen-reader summaries.
- **Interaction:** an exception inspector drawer (a bottom sheet on mobile) with expected-vs-actual bars and the source records as a timeline. Press `/` to search and `Esc` to close.
- **States:** synced shimmer skeletons while sample files load, an empty state with one action, a recovery banner on errors, and a "books balance" state when nothing is wrong.
- **Motion:** one easing curve, staggered blur-and-rise reveals, bars that grow in, and a magnetic primary button on fine pointers. All of it is off under `prefers-reduced-motion`.
- **Theme:** dark by default. The light/dark choice persists and is applied before first paint.
- **Assets:** the OG card and app icons are rendered from code by `apps/web/scripts/render-og.mjs`.

The patterns were adapted from earlier projects (glass surfaces, token structure, theming, motion, skeletons and run-history ideas) and re-tinted; no brand colours, fonts or logos were copied.

## Project layout

```
packages/engine   pure reconciliation engine + unit tests
packages/cli      `reconcile-ng` command
apps/web          Next.js static app (upload, mapping, report)
samples/          synthetic data + answer key
scripts/          sample generator
docs/             ledger model, fee schedule, screenshots
```

## Roadmap

- Match ledger settlement journals (Dr bank / Cr clearing) to bank credits.
- Real Flutterwave and Monnify sample exports once layouts are confirmed against live dashboards.
- Shared `naira-ledger` package and Postgres schema with Webhook Torture Chamber.
- Optional saved runs (local IndexedDB first; a database only if multi-user is needed).

## Licence

MIT. See [LICENSE](LICENSE).
