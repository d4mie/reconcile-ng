# Ledger model

Reconcile NG reads the books as a **double-entry journal**. The same shape is meant to be shared with [Webhook Torture Chamber](https://github.com/d4mie/webhook-torture-chamber), which posts journals from processor webhooks. One writes the ledger, the other checks it.

## Shape

```ts
interface Posting { account: string; direction: 'debit' | 'credit'; amount: number /* kobo */ }

interface Journal {
  id: string;                    // unique per journal
  idempotencyKey: string | null; // e.g. the processor event id; unique per business event
  postedAt: number;              // epoch ms
  reference: string;             // the payment / transfer reference the outside world uses
  description: string;
  postings: Posting[];           // must balance: sum(debits) === sum(credits), every amount > 0
}
```

Source: [`packages/engine/src/ledger.ts`](../packages/engine/src/ledger.ts).

Rules:

- Amounts are integer kobo. No floats anywhere.
- A journal is atomic and must balance. Unbalanced journals are reported and excluded from matching.
- Journals are never edited. Mistakes are fixed with a **reversal**: a journal with the same reference whose postings are the exact mirror. `reversalOf()` builds one.
- `idempotencyKey` should be unique. A webhook consumer that inserts with a unique constraint on it cannot double-credit; when an export shows two journals with the same key, the reconciler names it in the `double_ledger_credit` exception.

## Chart of accounts

Accounts are colon paths, so the chart can grow without schema changes. The reconciler only needs three prefixes (configurable via `AccountMap`):

| Prefix | Meaning |
| --- | --- |
| `assets:processor_clearing[:provider]` | Money a processor owes us |
| `assets:bank[:bank]` | Our bank accounts |
| `expenses:processor_fees` | Processor fees |

Everything else (`revenue:sales`, `liabilities:supplier_payables`, `liabilities:customer_wallets`, ...) is free-form.

## How journals are read

`classifyJournals()` works out what each journal means from the accounts it touches:

| Postings | Intent | Reconciled against |
| --- | --- | --- |
| Dr clearing | customer **collection** | processor transactions |
| Dr bank, Cr clearing | processor **settlement** | (not yet matched; see roadmap) |
| Dr bank (anything else) | **bank receipt** | bank credits |
| Cr clearing or Cr bank | **payout** / transfer | processor transfers |
| exact mirror of an earlier journal with the same reference | **reversal** | marks the payout reversed |

## Typical journals

```
Customer pays NGN 10,000 by card
  Dr assets:processor_clearing:paystack   10,000.00
  Cr revenue:sales                         10,000.00

Paystack settles it, net of a NGN 250 fee
  Dr assets:bank:gtb                         9,750.00
  Dr expenses:processor_fees                   250.00
  Cr assets:processor_clearing:paystack     10,000.00

Pay a supplier through a Paystack transfer
  Dr liabilities:supplier_payables          80,000.00
  Cr assets:processor_clearing:paystack     80,000.00

The transfer fails, so it is reversed
  Dr assets:processor_clearing:paystack     80,000.00
  Cr liabilities:supplier_payables          80,000.00
```

## Sharing with Webhook Torture Chamber

The plan is to move `ledger.ts` into a small shared package (for example `@d4mie/ledger`) that both projects depend on, with a Postgres table pair (`journals`, `postings`) and a unique index on `journals.idempotency_key`. Webhook Torture Chamber would then prove the consumer posts each event exactly once under replays and reordering, and Reconcile NG would prove the resulting books agree with the processor and the bank.
