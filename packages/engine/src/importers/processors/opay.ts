import type { LayoutImporter } from '../types';

/**
 * OPay merchant exports. No public CSV specification was found on 2026-12-15.
 * These headers are a hypothesis so a real file can be confirmed or rejected.
 * The importer does not claim this is an OPay export unless every signature
 * header is present.
 */
export const opay: LayoutImporter = {
  id: 'opay',
  label: 'OPay',
  kind: 'processor',
  verified: false,
  source:
    'Unverified hypothesis. No public OPay merchant CSV specification was found on 2026-12-15. ' +
    'Declared columns: Order No, Order Status, Order Amount, Fee, Currency, Pay Method, Create Time.',
  signature: ['orderno', 'orderstatus', 'orderamount'],
  expectedColumns: ['Order No', 'Order Status', 'Order Amount', 'Fee', 'Currency', 'Pay Method', 'Create Time', 'User Email'],
  aliases: {
    reference: ['order no'],
    status: ['order status'],
    amount: ['order amount'],
    channel: ['pay method'],
    date: ['create time'],
    customer: ['user email'],
  },
};
