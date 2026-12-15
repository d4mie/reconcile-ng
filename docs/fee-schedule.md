# Fee schedule

Fee checks are driven entirely by configuration. Nothing about a processor's pricing is hardcoded in the matching logic.

```
fee = min(cap, round_half_up(amount * percentBps / 10000) + flat)
      where flat is dropped when amount < flatWaivedBelow
```

All money values are kobo and percentages are basis points (150 = 1.5%), so the maths is exact integer arithmetic.

## Rule fields

| Field | Meaning |
| --- | --- |
| `id` | Name shown in exception messages |
| `provider` | `paystack`, `flutterwave`, `monnify`, `squad`, `opay`, `moniepoint` or `generic` |
| `channels` | Channel names as they appear in the export, lower-case, or `["*"]` |
| `scope` | `local`, `international` or `*` |
| `percentBps` | Percentage in basis points |
| `flat` | Flat fee in kobo |
| `flatWaivedBelow` | Flat fee is not charged when the amount is strictly below this (kobo), or `null` |
| `cap` | Maximum fee in kobo, or `null` |
| `source` | Where the numbers came from. Required, and shown in the report |
| `checkedOn` | Optional date you last verified the source |

The most specific rule wins: an explicit channel beats `*`, an explicit scope beats `*`. Transactions with no matching rule are not fee-checked and are listed in the report notes.

`tolerance` (kobo) lets you ignore rounding differences.

## Default

The default schedule has one rule: Paystack Nigeria local transactions at **1.5% + NGN 100, the NGN 100 waived under NGN 2,500, capped at NGN 2,000**, as listed on [paystack.com/pricing](https://paystack.com/pricing). Several third-party pricing summaries published in late 2026 report the same figures. Pricing changes, and sources differ on whether the waiver applies at exactly NGN 2,500, so check the official page and override with your own file:

```bash
npx reconcile-ng ... --fees config/fee-schedule.example.json
```

No defaults are shipped for Flutterwave, Monnify, Squad, OPay, Moniepoint or international cards because those figures were not verified for this project. Add rules for them in your own config.
