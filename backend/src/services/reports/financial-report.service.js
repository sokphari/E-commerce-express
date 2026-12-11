const repository = require("../../repositories/financial-report.repository");
const pool = require("../../config/database");
const { previousPeriod, compareAmount } = require("../../utils/report-period");

async function overview(range, currency) {
  const current = await repository.summary(range,currency);
  const priorRange = previousPeriod(range);
  let comparison = null;
  if (priorRange) {
    const prior = await repository.summary(priorRange,currency);
    comparison = {
      range: priorRange,
      successfulPayments: compareAmount(current.successful_amount,prior.successful_amount),
      successfulRefunds: compareAmount(current.refunded_amount,prior.refunded_amount),
      codCollected: compareAmount(current.cod_collected,prior.cod_collected),
      codSettled: compareAmount(current.cod_settled,prior.cod_settled),
      unresolvedDiscrepancies: { current: current.discrepancy_count, previous: prior.discrepancy_count, absoluteChange: Number(current.discrepancy_count)-Number(prior.discrepancy_count) },
    };
  }
  return { ...current, comparison, availability: {
    customerBalance: "ESTIMATE", companyCashReceipts: "PARTIAL",
    notes: ["Outstanding customer balance is an order-level current obligation estimate; historical payment allocations and payment due dates are incomplete.","Company cash receipts are partial because a complete cash receipt and adjustment ledger is not recorded."],
  }};
}
function list(name,range,filters,options) { return repository[name](range,filters,options); }
function cleanCell(value) { let text=value==null?"":String(value);if(/^[=+@\-\t\r]/.test(text))text="'"+text;return `"${text.replaceAll('"','""')}"`; }
const EXPORTS = {
  transactions: ["Payment reference","Order number","Customer reference","Payment method","Amount","Currency","Payment status","Verification status","External reference","Verified amount","Recognized at","Successful refunds",r=>r.payment_reference,r=>r.order_number,r=>r.customer_reference,r=>r.payment_method,r=>r.amount,r=>r.currency,r=>r.status,r=>r.verification_status,r=>r.external_reference,r=>r.verified_amount,r=>r.event_at,r=>r.refund_amount],
  khqr: ["Payment reference","Order number","Expected amount","Currency","Reported amount","Verified amount","External reference","Verification status","Verified at","Merchant account",r=>r.payment_reference,r=>r.order_number,r=>r.expected_amount,r=>r.currency,r=>r.reported_amount,r=>r.verified_amount,r=>r.external_reference,r=>r.verification_status,r=>r.verification_at,r=>r.merchant_account],
  cod: ["Collection reference","Shipment","Order","Driver reference","Driver","Expected","Collected","Currency","Status","Collected at","Settlement status",r=>r.collection_reference,r=>r.shipment_number,r=>r.order_number,r=>r.driver_reference,r=>r.driver_name,r=>r.expected_amount,r=>r.collected_amount,r=>r.currency,r=>r.status,r=>r.collected_at,r=>r.settlement_status],
  settlements: ["Settlement reference","Driver reference","Driver","Collections","Expected","Received","Difference","Currency","Status","Settled at",r=>r.settlement_reference,r=>r.driver_reference,r=>r.driver_name,r=>r.collection_count,r=>r.expected_amount,r=>r.received_amount,r=>r.variance_amount,r=>r.currency,r=>r.status,r=>r.settled_at],
  refunds: ["Refund reference","Payment reference","Order","Reason code","Original payment","Refund amount","Currency","Status","Requested at","Succeeded at","External reference",r=>r.refund_reference,r=>r.payment_reference,r=>r.order_number,r=>r.reason_code,r=>r.original_payment_amount,r=>r.amount,r=>r.currency,r=>r.status,r=>r.requested_at,r=>r.processed_at,r=>r.external_reference],
  outstanding: ["Order","Customer reference","Original total","Successful payments","Outstanding","Currency","Payment methods","Payment status","Order status","Order date","Awaiting verification",r=>r.order_number,r=>r.customer_reference,r=>r.original_total,r=>r.allocated_successful_payments,r=>r.outstanding_amount,r=>r.currency,r=>r.payment_method,r=>r.payment_status,r=>r.order_status,r=>r.order_date,r=>r.awaiting_verification],
};
async function exportCsv(report,range,filters,actorId) {
  if (!EXPORTS[report]) throw Object.assign(new Error("Unsupported financial export"),{statusCode:422});
  const data=await repository[report](range,filters,{page:1,pageSize:100,export:true});
  const rows=data.rows||[];
  if (Number(data.pagination?.totalItems||0)>10000) throw Object.assign(new Error("This export exceeds 10,000 rows. Narrow the date range or filters."),{statusCode:422});
  const [headers,...selectors]=EXPORTS[report];
  const content=[headers,...rows.map(row=>selectors.map(selector=>typeof selector==="function"?selector(row):""))].map(row=>row.map(cleanCell).join(",")).join("\r\n");
  await pool.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'FINANCIAL_REPORT_EXPORTED',$2::jsonb)",[actorId,JSON.stringify({format:"CSV",report,rows:rows.length,currency:filters.currency||"USD",from:range.from||null,to:range.to||null,filters})]);
  return {filename:`phonehub-financial-${report}-${range.from||"all"}-${range.to||"all"}.csv`,mimeType:"text/csv; charset=utf-8",content:"\uFEFF"+content};
}
module.exports={overview,list,exportCsv};
