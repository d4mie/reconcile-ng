import type { LayoutImporter } from '../types';

/** No public GTBank CSV specification. Headers already recognised by this project. */
export const gtbank: LayoutImporter = {
  id: 'gtbank',
  label: 'GTBank',
  kind: 'bank',
  verified: false,
  source:
    'Unverified. No public GTBank statement CSV specification was found. ' +
    'Declared columns: Trans. Date, Value. Date, Reference, Debits, Credits, Balance, Remarks.',
  signature: ['transdate', 'valuedate', 'debits', 'credits', 'remarks'],
  expectedColumns: ['Trans. Date', 'Value. Date', 'Reference', 'Debits', 'Credits', 'Balance', 'Remarks'],
};
