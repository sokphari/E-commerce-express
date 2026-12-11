const REPORT_METRICS = Object.freeze({
  grossMerchandiseSubtotal: { source: 'orders.subtotal', formula: 'sum non-cancelled order merchandise subtotals', date: 'orders.created_at', excludes: ['CANCELLED'], currency: 'USD; orders are USD-only at checkout', limitations: 'Excludes delivery/tax; original sale remains in its cohort if a later refund occurs.' },
  netCustomerPayments: { source: 'payments', formula: 'successful collected payments minus successful refunds', date: 'payment/refund event timestamp', limitations: 'COD collection and settlement are operational events, not additional customer payments.' },
  unitsSold: { source: 'order_items.quantity', formula: 'sum quantities for eligible original orders', date: 'orders.created_at', limitations: 'Completed-order cohort; returns are not subtracted without a recognized merchandise-return policy.' },
  inventoryOnHand: { source: 'product_variants.stock_quantity', formula: 'current physical stock snapshot', date: 'current snapshot, ignores report date filter', limitations: 'No reliable historic inventory snapshots or acquisition cost.' },
  grossProfit: { source: null, formula: null, limitations: 'Unavailable: no historical COGS or complete operating expenses.' },
});
module.exports = { REPORT_METRICS };
