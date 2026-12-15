import type { LayoutImporter } from '../types';

/**
 * Kuda. No public statement CSV specification was found on 2026-12-15.
 * Money In / Money Out is a hypothesis, not a confirmed export.
 */
export const kuda: LayoutImporter = {
  id: 'kuda',
  label: 'Kuda',
  kind: 'bank',
  verified: false,
  source:
    'Unverified hypothesis. No public Kuda statement CSV specification was found on 2026-12-15. ' +
    'Declared columns: Trans Date, Narration, Money In, Money Out, Balance.',
  signature: ['transdate', 'narration', 'moneyin', 'moneyout'],
  expectedColumns: ['Trans Date', 'Narration', 'Money In', 'Money Out', 'Balance'],
};
