import type { LayoutImporter } from '../types';

/** No public FirstBank CSV specification. */
export const firstbank: LayoutImporter = {
  id: 'firstbank',
  label: 'FirstBank',
  kind: 'bank',
  verified: false,
  source:
    'Unverified. No public FirstBank statement CSV specification was found. ' +
    'Declared columns: Trans Date, Reference, Narration, Value Date, Withdrawals, Lodgements, Balance.',
  signature: ['transdate', 'narration', 'withdrawals', 'lodgements'],
  expectedColumns: ['Trans Date', 'Reference', 'Narration', 'Value Date', 'Withdrawals', 'Lodgements', 'Balance'],
};
