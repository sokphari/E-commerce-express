const pool = require("../config/database");
const env = require("../config/env");

const SORT = Object.freeze({ date: "event_at", amount: "amount", status: "status", reference: "payment_reference", method: "payment_method" });
function params(range, filters = {}) {
  const values = [env.businessTimezone, range.from || null, range.to || null, filters.currency || "USD"];
  const where = [];
  if (filters.method) { values.push(filters.method); where.push(`payment_method=$${values.length}`); }
  if (filters.status) { values.push(filters.status); where.push(`transaction_status=$${values.length}`); }
  if (filters.verificationStatus) { values.push(filters.verificationStatus); where.push(`verification_status=$${values.length}`); }
  if (filters.search) { values.push(`%${filters.search}%`); where.push(`(payment_reference ILIKE $${values.length} OR order_number ILIKE $${values.length} OR COALESCE(external_reference,'') ILIKE $${values.length})`); }
  return { values, date: "($2::date IS NULL OR {date} >= ($2::date::timestamp AT TIME ZONE $1)) AND ($3::date IS NULL OR {date} < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1))", where: where.length ? ` AND ${where.join(" AND ")}` : "" };
}
function paged(options = {}) {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = options.export ? 10001 : Math.min(100, Math.max(1, Number(options.pageSize) || 25));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
function result(rows, total, page, pageSize) { return { rows, pagination: { page, pageSize, totalItems: Number(total), totalPages: Math.ceil(Number(total) / pageSize) } }; }

async function summary(range, currency = "USD") {
  const { values, date } = params(range, { currency });
  const r = await pool.query(`
    WITH payment_amounts AS (
      SELECT p.id,p.order_id,p.payment_method,p.transaction_status,p.verification_status,p.amount,p.currency,p.created_at,
        COALESCE(NULLIF(SUM(a.received_amount) FILTER(WHERE a.status='SUCCEEDED'),0),p.amount)::numeric(14,2) AS received,
        COALESCE(p.verified_at,p.paid_at,p.updated_at,p.created_at) AS recognized_at
      FROM payments p LEFT JOIN payment_attempts a ON a.payment_id=p.id
      WHERE p.currency=$4 GROUP BY p.id
    ),
    refunds AS (SELECT currency,COALESCE(SUM(amount) FILTER(WHERE status='SUCCEEDED' AND processed_at IS NOT NULL),0)::numeric(14,2) AS succeeded,
      COUNT(*) FILTER(WHERE status='SUCCEEDED')::int AS succeeded_count,
      COALESCE(SUM(amount) FILTER(WHERE status IN ('REQUESTED','APPROVED','PROCESSING')),0)::numeric(14,2) AS pending,
      COUNT(*) FILTER(WHERE status IN ('REQUESTED','APPROVED','PROCESSING'))::int AS pending_count
      FROM refunds WHERE currency=$4 AND ${date.replaceAll("{date}","COALESCE(processed_at,requested_at)")} GROUP BY currency),
    cod AS (SELECT c.currency,COALESCE(SUM(c.collected_amount) FILTER(WHERE c.status='COLLECTED'),0)::numeric(14,2) collected,
      COALESCE(SUM(c.expected_amount) FILTER(WHERE c.status='NOT_COLLECTED'),0)::numeric(14,2) uncollected,
      COUNT(*) FILTER(WHERE c.status='DISPUTED')::int disputed_count,
      COALESCE(SUM(c.collected_amount) FILTER(WHERE c.status='COLLECTED'),0)::numeric(14,2) collected_amount
      FROM cod_collections c WHERE c.currency=$4 AND ${date.replaceAll("{date}","COALESCE(c.collected_at,c.created_at)")} GROUP BY c.currency),
    remittance AS (SELECT currency,COALESCE(SUM(received_amount) FILTER(WHERE status='SETTLED'),0)::numeric(14,2) settled,
      COALESCE(SUM(expected_amount) FILTER(WHERE status IN ('PENDING_VERIFICATION','DISPUTED')),0)::numeric(14,2) pending
      FROM cod_settlements WHERE currency=$4 AND ${date.replaceAll("{date}","COALESCE(settled_at,created_at)")} GROUP BY currency),
    reconc AS (SELECT currency,COUNT(*) FILTER(WHERE status NOT IN ('COMPLETED'))::int open_count,
      COALESCE(SUM(ABS(actual_amount-expected_amount)) FILTER(WHERE status='DISPUTED'),0)::numeric(14,2) unresolved
      FROM payment_reconciliations WHERE currency=$4 AND ${date.replaceAll("{date}","created_at")} GROUP BY currency),
    obligation AS (SELECT COALESCE(SUM(GREATEST(o.total_amount-paid.amount,0)),0)::numeric(14,2) AS outstanding,
      COUNT(*) FILTER(WHERE paid.amount=0)::int AS unpaid_orders,
      COALESCE(SUM(paid.amount) FILTER(WHERE paid.verifying),0)::numeric(14,2) AS awaiting_verification
      FROM orders o LEFT JOIN LATERAL (SELECT COALESCE(SUM(CASE WHEN p.transaction_status='SUCCEEDED' THEN COALESCE(NULLIF(attempts.received,0),p.amount) ELSE 0 END),0)::numeric(14,2) AS amount,
        BOOL_OR(p.transaction_status='VERIFYING' OR p.verification_status IN ('PENDING','MORE_INFO_REQUIRED')) AS verifying
        FROM payments p LEFT JOIN LATERAL (SELECT SUM(a.received_amount)::numeric(14,2) AS received FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED') attempts ON TRUE
        WHERE p.order_id=o.id AND p.currency=$4) paid ON TRUE WHERE o.order_status <> 'CANCELLED' AND o.created_at <= NOW()),
    payment AS (SELECT COUNT(*) FILTER(WHERE transaction_status='SUCCEEDED')::int AS successful_count,
      COALESCE(SUM(received) FILTER(WHERE transaction_status='SUCCEEDED' AND ${date.replaceAll("{date}","recognized_at")}),0)::numeric(14,2) AS successful_amount,
      COUNT(*) FILTER(WHERE transaction_status IN ('PENDING','VERIFYING'))::int AS pending_count,
      COALESCE(SUM(amount) FILTER(WHERE transaction_status IN ('PENDING','VERIFYING') AND ${date.replaceAll("{date}","created_at")}),0)::numeric(14,2) AS pending_amount,
      (SELECT COUNT(*)::int FROM payment_attempts a JOIN payments p2 ON p2.id=a.payment_id WHERE p2.currency=$4 AND a.status='FAILED' AND ${date.replaceAll("{date}","a.created_at")}) AS failed_attempts
      FROM payment_amounts p WHERE p.currency=$4),
    disc AS (SELECT COUNT(*) FILTER(WHERE match_status IN ('UNMATCHED','DISCREPANCY','DUPLICATE'))::int AS count
      FROM payment_reconciliation_items i JOIN payment_reconciliations r ON r.id=i.reconciliation_id
      WHERE r.currency=$4 AND i.match_status IN ('UNMATCHED','DISCREPANCY','DUPLICATE'))
    SELECT $4::text AS currency,payment.*,COALESCE(refunds.succeeded,0)::numeric(14,2) AS refunded_amount,
      COALESCE(refunds.succeeded_count,0)::int AS refunded_count,COALESCE(refunds.pending,0)::numeric(14,2) AS pending_refund_amount,
      COALESCE(refunds.pending_count,0)::int AS pending_refund_count,
      (payment.successful_amount-COALESCE(refunds.succeeded,0))::numeric(14,2) AS net_customer_payments,
      obligation.outstanding AS outstanding_customer_balance,obligation.unpaid_orders,obligation.awaiting_verification,
      COALESCE(cod.collected,0)::numeric(14,2) AS cod_collected,COALESCE(cod.uncollected,0)::numeric(14,2) AS cod_uncollected,
      COALESCE(cod.disputed_count,0)::int AS cod_disputed_count,COALESCE(remittance.settled,0)::numeric(14,2) AS cod_settled,
      GREATEST(COALESCE(cod.collected,0)-COALESCE(remittance.settled,0),0)::numeric(14,2) AS outstanding_cod_remittance,
      COALESCE(remittance.pending,0)::numeric(14,2) AS pending_settlement_amount,COALESCE(reconc.open_count,0)::int AS open_reconciliations,
      COALESCE(reconc.unresolved,0)::numeric(14,2) AS unresolved_reconciliation_amount,disc.count AS discrepancy_count
    FROM payment CROSS JOIN obligation CROSS JOIN disc LEFT JOIN refunds ON TRUE LEFT JOIN cod ON TRUE LEFT JOIN remittance ON TRUE LEFT JOIN reconc ON TRUE`, values);
  return r.rows[0];
}

async function trends(range, currency = "USD", groupBy = "day") {
  const { values, date } = params(range, { currency });
  const bucket = groupBy === "month" ? "month" : "day";
  const r = await pool.query(`WITH payment AS (
    SELECT date_trunc('${bucket}',COALESCE(p.verified_at,p.paid_at,p.updated_at,p.created_at) AT TIME ZONE $1)::date day,
      SUM(COALESCE(NULLIF(a.amount,0),p.amount))::numeric(14,2) payments
    FROM payments p LEFT JOIN LATERAL (SELECT SUM(pa.received_amount)::numeric(14,2) amount FROM payment_attempts pa WHERE pa.payment_id=p.id AND pa.status='SUCCEEDED') a ON TRUE
    WHERE p.currency=$4 AND p.transaction_status='SUCCEEDED' AND ${date.replaceAll("{date}","COALESCE(p.verified_at,p.paid_at,p.updated_at,p.created_at)")} GROUP BY 1),
    refund AS (SELECT date_trunc('${bucket}',processed_at AT TIME ZONE $1)::date day,SUM(amount)::numeric(14,2) refunds FROM refunds
      WHERE currency=$4 AND status='SUCCEEDED' AND processed_at IS NOT NULL AND ${date.replaceAll("{date}","processed_at")} GROUP BY 1)
    SELECT COALESCE(p.day,r.day)::text AS period,COALESCE(p.payments,0)::numeric(14,2) AS successful_payments,COALESCE(r.refunds,0)::numeric(14,2) AS successful_refunds
    FROM payment p FULL JOIN refund r USING(day) ORDER BY period`, values);
  return r.rows;
}

async function transactions(range, filters = {}, options = {}) {
  const c = params(range, filters); const pg = paged(options);
  const date = c.date.replaceAll("{date}","COALESCE(p.verified_at,p.paid_at,p.created_at)");
  const where = `WHERE p.currency=$4 AND ${date}${c.where.replaceAll("payment_method","p.payment_method").replaceAll("transaction_status","p.transaction_status").replaceAll("verification_status","p.verification_status").replaceAll("payment_reference","p.payment_reference").replaceAll("order_number","o.order_number").replaceAll("external_reference","p.external_reference")}`;
  const query = `WITH refund AS (SELECT payment_id,SUM(amount) FILTER(WHERE status='SUCCEEDED')::numeric(14,2) refunded FROM refunds GROUP BY payment_id),
    received AS (SELECT payment_id,SUM(received_amount)::numeric(14,2) amount FROM payment_attempts WHERE status='SUCCEEDED' GROUP BY payment_id),
    rows AS (SELECT p.payment_reference,o.order_number,o.user_id::text customer_reference,p.payment_method,p.amount::text amount,p.currency,
      p.transaction_status status,p.verification_status,p.external_reference,COALESCE(received.amount,p.amount)::text verified_amount,
      COALESCE(p.verified_at,p.paid_at,p.created_at) event_at,p.paid_at,p.updated_at,
      COALESCE(refund.refunded,0)::text refund_amount,p.id payment_id
      FROM payments p JOIN orders o ON o.id=p.order_id LEFT JOIN refund ON refund.payment_id=p.id LEFT JOIN received ON received.payment_id=p.id ${where})`;
  const total = await pool.query(`${query} SELECT COUNT(*)::int total FROM rows`, c.values);
  const values = [...c.values,pg.pageSize,pg.offset];
  const r = await pool.query(`${query} SELECT * FROM rows ORDER BY event_at DESC,payment_reference LIMIT $${values.length-1} OFFSET $${values.length}`, values);
  return result(r.rows,total.rows[0].total,pg.page,pg.pageSize);
}

async function paymentMethods(range, currency = "USD") {
  const { values, date } = params(range,{currency});
  const r = await pool.query(`WITH attempt AS (SELECT a.method_code,a.status,a.requested_amount,a.received_amount,a.created_at,a.completed_at,a.payment_id
      FROM payment_attempts a JOIN payments p ON p.id=a.payment_id WHERE p.currency=$4 AND ${date.replaceAll("{date}","COALESCE(a.completed_at,a.created_at)")}),
    refund AS (SELECT p.payment_method,SUM(r.amount)::numeric(14,2) refunded FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.currency=$4 AND r.status='SUCCEEDED' AND ${date.replaceAll("{date}","r.processed_at")} GROUP BY p.payment_method),
    agg AS (SELECT method_code,COUNT(*)::int total_attempts,COUNT(*) FILTER(WHERE status='SUCCEEDED')::int successful_count,
      COUNT(*) FILTER(WHERE status='FAILED')::int failed_count,COUNT(*) FILTER(WHERE status IN ('PENDING','VERIFYING'))::int pending_count,
      COALESCE(SUM(received_amount) FILTER(WHERE status='SUCCEEDED'),0)::numeric(14,2) successful_amount
      FROM attempt GROUP BY method_code)
    SELECT a.method_code AS payment_method,a.total_attempts,a.successful_count,a.failed_count,a.pending_count,a.successful_amount::text,
      COALESCE(f.refunded,0)::text refunded_amount,(a.successful_amount-COALESCE(f.refunded,0))::numeric(14,2)::text net_amount,
      CASE WHEN a.total_attempts-a.pending_count=0 THEN NULL ELSE ROUND(a.successful_count::numeric/(a.total_attempts-a.pending_count)*100,2) END success_rate_pct
    FROM agg a LEFT JOIN refund f ON f.payment_method=a.method_code ORDER BY a.successful_amount DESC`,values);
  return r.rows;
}

async function khqr(range, filters = {}, options = {}) {
  const c=params(range,{currency:filters.currency||"USD"}); const pg=paged(options);
  const where=`p.payment_method='KHQR_STATIC' AND p.currency=$4 AND ${c.date.replaceAll("{date}","COALESCE(l.reviewed_at,p.created_at)")}`;
  const query=`WITH latest AS (SELECT DISTINCT ON(payment_id) payment_id,submitted_reference,submitted_amount,currency,status,reviewed_at,reviewed_by,actual_amount,actual_currency,attempt_id,created_at FROM payment_verifications ORDER BY payment_id,created_at DESC),
   base AS (SELECT p.id,p.payment_reference,o.order_number,p.amount expected_amount,p.currency,p.transaction_status,p.verification_status,
      l.submitted_amount reported_amount,l.actual_amount verified_amount,l.submitted_reference external_reference,l.status evidence_status,
      l.reviewed_at verification_at,l.reviewed_by,COALESCE(a.merchant_account_key,'legacy') merchant_account,
      COALESCE(a.completed_at,p.verified_at,p.created_at) event_at,p.created_at
     FROM payments p JOIN orders o ON o.id=p.order_id LEFT JOIN latest l ON l.payment_id=p.id LEFT JOIN payment_attempts a ON a.id=l.attempt_id WHERE ${where})`;
  const total=await pool.query(`${query} SELECT COUNT(*)::int total FROM base`,c.values);
  const vals=[...c.values,pg.pageSize,pg.offset];
  const rows=await pool.query(`${query} SELECT * FROM base ORDER BY event_at DESC,payment_reference LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
  const metrics=await pool.query(`SELECT COUNT(*)::int attempts,COUNT(*) FILTER(WHERE transaction_status='VERIFYING' OR verification_status IN ('PENDING','MORE_INFO_REQUIRED'))::int awaiting_verification,
    COUNT(*) FILTER(WHERE transaction_status='SUCCEEDED')::int verified_successful,COUNT(*) FILTER(WHERE transaction_status='EXPIRED')::int expired,
    COUNT(*) FILTER(WHERE verification_status='REJECTED')::int rejected,COUNT(*) FILTER(WHERE verification_status='LATE_PAYMENT')::int late,
    COALESCE(SUM(CASE WHEN transaction_status='SUCCEEDED' THEN amount ELSE 0 END),0)::text successful_amount,
    COALESCE(SUM(CASE WHEN verification_status='APPROVED' AND verified_amount<expected_amount THEN expected_amount-verified_amount ELSE 0 END),0)::text underpayment_amount,
    COALESCE(SUM(CASE WHEN verification_status='APPROVED' AND verified_amount>expected_amount THEN verified_amount-expected_amount ELSE 0 END),0)::text overpayment_amount
    FROM (${query} SELECT * FROM base) k`,c.values);
  return { ...result(rows.rows,total.rows[0].total,pg.page,pg.pageSize), metrics:metrics.rows[0] };
}

async function cod(range, filters={}, options={}) {
 const c=params(range,{currency:filters.currency||"USD"});const pg=paged(options);
 const date=c.date.replaceAll("{date}","COALESCE(c.collected_at,c.created_at)");
 const base=`WITH settlement AS (SELECT si.cod_collection_id,MAX(s.status) FILTER(WHERE s.status='SETTLED') settlement_status,MAX(s.settled_at) FILTER(WHERE s.status='SETTLED') settled_at FROM cod_settlement_items si JOIN cod_settlements s ON s.id=si.settlement_id GROUP BY si.cod_collection_id), rows AS (
 SELECT c.collection_reference,s.shipment_number,o.order_number,d.driver_reference,d.display_name driver_name,c.expected_amount::text,c.collected_amount::text,c.currency,c.status,
 c.collected_at,COALESCE(st.settlement_status,'PENDING') settlement_status,c.id
 FROM cod_collections c JOIN shipments s ON s.id=c.shipment_id JOIN orders o ON o.id=c.order_id LEFT JOIN delivery_driver_profiles d ON d.id=c.collected_by_driver_id LEFT JOIN settlement st ON st.cod_collection_id=c.id
 WHERE c.currency=$4 AND ${date}${filters.driverId?` AND c.collected_by_driver_id=$5::uuid`:""})`;
 const values=filters.driverId?[...c.values,filters.driverId]:c.values;
 const total=await pool.query(`${base} SELECT COUNT(*)::int total FROM rows`,values);
 const vals=[...values,pg.pageSize,pg.offset];const r=await pool.query(`${base} SELECT * FROM rows ORDER BY collected_at DESC NULLS LAST,order_number LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
 const summary=await pool.query(`SELECT COALESCE(SUM(expected_amount),0)::text expected_amount,COALESCE(SUM(collected_amount) FILTER(WHERE status='COLLECTED'),0)::text collected_amount,COALESCE(SUM(expected_amount-collected_amount) FILTER(WHERE status='NOT_COLLECTED'),0)::text outstanding_customer_cod,COUNT(*) FILTER(WHERE status='COLLECTED')::int collected_count,COUNT(*) FILTER(WHERE status='NOT_COLLECTED')::int uncollected_count,COUNT(*) FILTER(WHERE status='DISPUTED')::int disputed_count FROM cod_collections c WHERE c.currency=$4 AND ${date.replaceAll("c.","")}`,c.values);
 return {...result(r.rows,total.rows[0].total,pg.page,pg.pageSize),summary:summary.rows[0]};
}

async function settlements(range, filters={}, options={}) {
 const c=params(range,{currency:filters.currency||"USD"});const pg=paged(options);const date=c.date.replaceAll("{date}","COALESCE(s.settled_at,s.created_at)");
 const base=`WITH item_count AS (SELECT settlement_id,COUNT(*)::int collections FROM cod_settlement_items GROUP BY settlement_id), rows AS (SELECT s.settlement_reference,COALESCE(d.driver_reference,s.provider_name,'Unassigned') driver_reference,COALESCE(d.display_name,s.provider_name,'Unassigned') driver_name,COALESCE(ic.collections,0)::int collection_count,s.expected_amount::text,s.received_amount::text,s.variance_amount::text,s.currency,s.status,s.settled_at,s.verified_by,s.id FROM cod_settlements s LEFT JOIN delivery_driver_profiles d ON d.id=s.driver_profile_id LEFT JOIN item_count ic ON ic.settlement_id=s.id WHERE s.currency=$4 AND ${date}${filters.status?` AND s.status=$5`:""})`;
 const values=filters.status?[...c.values,filters.status]:c.values;const count=await pool.query(`${base} SELECT COUNT(*)::int total FROM rows`,values);const vals=[...values,pg.pageSize,pg.offset];const r=await pool.query(`${base} SELECT * FROM rows ORDER BY settled_at DESC NULLS LAST,settlement_reference LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
 const s=await pool.query(`SELECT COALESCE(SUM(expected_amount) FILTER(WHERE status='SETTLED'),0)::text expected_verified,COALESCE(SUM(received_amount) FILTER(WHERE status='SETTLED'),0)::text verified_remittances,COALESCE(SUM(expected_amount) FILTER(WHERE status='PENDING_VERIFICATION'),0)::text pending_amount,COALESCE(SUM(ABS(variance_amount)) FILTER(WHERE status='DISPUTED'),0)::text disputed_amount,COUNT(*) FILTER(WHERE status='SETTLED')::int settled_count,COUNT(*)::int settlement_count FROM cod_settlements s WHERE s.currency=$4 AND ${date.replaceAll("s.","")}`,c.values);
 return {...result(r.rows,count.rows[0].total,pg.page,pg.pageSize),summary:s.rows[0]};
}

async function drivers(range, filters={}, options={}) {
 const c=params(range,{currency:filters.currency||"USD"});const pg=paged(options);
 const base=`WITH settled AS (SELECT si.cod_collection_id,SUM(si.expected_amount) FILTER(WHERE s.status='SETTLED')::numeric(14,2) settled_amount,MIN(s.settled_at) FILTER(WHERE s.status='SETTLED') settled_at FROM cod_settlement_items si JOIN cod_settlements s ON s.id=si.settlement_id GROUP BY si.cod_collection_id), rows AS (
 SELECT d.id,d.driver_reference,d.display_name,COUNT(c.id)::int assigned_cod_shipments,COUNT(c.id) FILTER(WHERE c.status='COLLECTED')::int collected_shipments,
 COALESCE(SUM(c.collected_amount) FILTER(WHERE c.status='COLLECTED'),0)::text amount_collected,COALESCE(SUM(st.settled_amount),0)::text amount_remitted,
 GREATEST(COALESCE(SUM(c.collected_amount) FILTER(WHERE c.status='COLLECTED'),0)-COALESCE(SUM(st.settled_amount),0),0)::numeric(14,2)::text outstanding_amount,
 COUNT(c.id) FILTER(WHERE c.status='DISPUTED')::int disputed_count,MIN(c.collected_at) FILTER(WHERE c.status='COLLECTED' AND COALESCE(st.settled_amount,0)<c.collected_amount) oldest_unsettled_at,
 CASE WHEN COUNT(st.settled_at)=0 THEN NULL ELSE ROUND(AVG(EXTRACT(EPOCH FROM(st.settled_at-c.collected_at))/86400)::numeric,2)::text END average_settlement_days
 FROM delivery_driver_profiles d LEFT JOIN cod_collections c ON c.collected_by_driver_id=d.id AND c.currency=$4 AND ${c.date.replaceAll("{date}","COALESCE(c.collected_at,c.created_at)")} LEFT JOIN settled st ON st.cod_collection_id=c.id
 GROUP BY d.id)`;
 const total=await pool.query(`${base} SELECT COUNT(*)::int total FROM rows`,c.values);const vals=[...c.values,pg.pageSize,pg.offset];const r=await pool.query(`${base} SELECT * FROM rows ${filters.outstandingOnly?"WHERE outstanding_amount::numeric>0":""} ORDER BY outstanding_amount::numeric DESC,display_name LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
 return result(r.rows,total.rows[0].total,pg.page,pg.pageSize);
}

async function outstanding(range, filters={}, options={}) {
 const c=params(range,{currency:filters.currency||"USD"});const pg=paged(options);
 const base=`WITH paid AS (SELECT p.order_id,COALESCE(SUM(CASE WHEN p.transaction_status='SUCCEEDED' THEN COALESCE(a.amount,p.amount) ELSE 0 END),0)::numeric(14,2) paid_amount,
 BOOL_OR(p.transaction_status='VERIFYING' OR p.verification_status IN ('PENDING','MORE_INFO_REQUIRED')) awaiting_verification,STRING_AGG(DISTINCT p.payment_method,', ' ORDER BY p.payment_method) payment_method,
 STRING_AGG(DISTINCT p.transaction_status,', ' ORDER BY p.transaction_status) payment_status FROM payments p LEFT JOIN LATERAL(SELECT SUM(pa.received_amount)::numeric(14,2) amount FROM payment_attempts pa WHERE pa.payment_id=p.id AND pa.status='SUCCEEDED') a ON TRUE WHERE p.currency=$4 GROUP BY p.order_id), rows AS (
 SELECT o.order_number,o.user_id::text customer_reference,o.total_amount::text original_total,COALESCE(p.paid_amount,0)::text allocated_successful_payments,
 GREATEST(o.total_amount-COALESCE(p.paid_amount,0),0)::numeric(14,2)::text outstanding_amount,$4::text currency,COALESCE(p.payment_method,'—') payment_method,
 COALESCE(p.payment_status,'UNPAID') payment_status,o.order_status,o.created_at payment_due_date,o.created_at order_date,COALESCE(p.awaiting_verification,FALSE) awaiting_verification
 FROM orders o LEFT JOIN paid p ON p.order_id=o.id WHERE o.order_status<>'CANCELLED' AND GREATEST(o.total_amount-COALESCE(p.paid_amount,0),0)>0 AND ${c.date.replaceAll("{date}","o.created_at")})`;
 const total=await pool.query(`${base} SELECT COUNT(*)::int total FROM rows`,c.values);const vals=[...c.values,pg.pageSize,pg.offset];const r=await pool.query(`${base} SELECT * FROM rows ORDER BY order_date DESC,order_number LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);return result(r.rows,total.rows[0].total,pg.page,pg.pageSize);
}

async function refunds(range, filters={}, options={}) {
 const c=params(range,{currency:filters.currency||"USD"});const pg=paged(options);const date=c.date.replaceAll("{date}","COALESCE(r.processed_at,r.requested_at)");
 const base=`WITH rows AS (SELECT r.refund_reference,p.payment_reference,o.order_number,r.reason_code,r.amount::text,r.currency,r.status,r.requested_at,r.processed_at,r.external_reference,
 COALESCE(p.amount,0)::text original_payment_amount,r.id FROM refunds r JOIN payments p ON p.id=r.payment_id JOIN orders o ON o.id=r.order_id WHERE r.currency=$4 AND ${date}${filters.status?` AND r.status=$5`:""})`;
 const values=filters.status?[...c.values,filters.status]:c.values;const count=await pool.query(`${base} SELECT COUNT(*)::int total FROM rows`,values);const vals=[...values,pg.pageSize,pg.offset];const r=await pool.query(`${base} SELECT * FROM rows ORDER BY COALESCE(processed_at,requested_at) DESC,refund_reference LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
 const s=await pool.query(`SELECT COUNT(*)::int requests,COUNT(*) FILTER(WHERE status='SUCCEEDED')::int succeeded_count,COUNT(*) FILTER(WHERE status IN ('REQUESTED','APPROVED','PROCESSING'))::int pending_count,COUNT(*) FILTER(WHERE status='FAILED')::int failed_count,COALESCE(SUM(amount) FILTER(WHERE status='SUCCEEDED'),0)::text successful_amount,COALESCE(SUM(amount) FILTER(WHERE status IN ('REQUESTED','APPROVED','PROCESSING')),0)::text pending_amount,CASE WHEN COUNT(*) FILTER(WHERE status='SUCCEEDED')=0 THEN NULL ELSE ROUND(AVG(EXTRACT(EPOCH FROM(processed_at-requested_at))/86400) FILTER(WHERE status='SUCCEEDED')::numeric,2)::text END average_processing_days FROM refunds r WHERE currency=$4 AND ${date.replaceAll("r.","")}`,c.values);
 return {...result(r.rows,count.rows[0].total,pg.page,pg.pageSize),summary:s.rows[0]};
}

async function reconciliation(range, filters={}, options={}) {
 const c=params(range,{currency:filters.currency||"USD"});const pg=paged(options);const date=c.date.replaceAll("{date}","r.created_at");
 const base=`WITH item_agg AS (SELECT reconciliation_id,COUNT(*) FILTER(WHERE match_status IN ('UNMATCHED','DISCREPANCY','DUPLICATE'))::int unresolved_items,COUNT(*) FILTER(WHERE match_status='DUPLICATE')::int duplicate_items,COALESCE(SUM(ABS(COALESCE(actual_amount,0)-COALESCE(expected_amount,0))) FILTER(WHERE match_status IN ('UNMATCHED','DISCREPANCY','DUPLICATE')),0)::numeric(14,2) unresolved_amount FROM payment_reconciliation_items GROUP BY reconciliation_id), rows AS (SELECT r.reconciliation_reference,r.source_type,r.account_label,r.currency,r.period_from,r.period_to,r.status,r.expected_amount::text,r.actual_amount::text,r.matched_amount::text,r.created_at,r.completed_at,COALESCE(i.unresolved_items,0)::int unresolved_items,COALESCE(i.duplicate_items,0)::int duplicate_items,COALESCE(i.unresolved_amount,0)::text unresolved_amount,r.id FROM payment_reconciliations r LEFT JOIN item_agg i ON i.reconciliation_id=r.id WHERE r.currency=$4 AND ${date}${filters.status?` AND r.status=$5`:""})`;
 const values=filters.status?[...c.values,filters.status]:c.values;const count=await pool.query(`${base} SELECT COUNT(*)::int total FROM rows`,values);const vals=[...values,pg.pageSize,pg.offset];const r=await pool.query(`${base} SELECT * FROM rows ORDER BY created_at DESC,reconciliation_reference LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
 return result(r.rows,count.rows[0].total,pg.page,pg.pageSize);
}

async function discrepancies(range, currency="USD") {
 const {values,date}=params(range,{currency});
 const r=await pool.query(`WITH latest AS (SELECT DISTINCT ON(payment_id) payment_id,submitted_reference,submitted_amount,actual_amount,status,reviewed_at,created_at FROM payment_verifications ORDER BY payment_id,created_at DESC), khqr AS (
 SELECT 'KHQR_'||CASE WHEN actual_amount<submitted_amount THEN 'UNDERPAYMENT' ELSE 'OVERPAYMENT' END type,p.payment_reference reference,o.order_number related,submitted_amount expected_amount,actual_amount actual_amount,(actual_amount-submitted_amount)::numeric(14,2) difference,p.currency,'CONFIRMED' resolution_status,COALESCE(l.reviewed_at,l.created_at) created_at,COALESCE(l.reviewed_at,l.created_at) updated_at
 FROM latest l JOIN payments p ON p.id=l.payment_id JOIN orders o ON o.id=p.order_id WHERE p.payment_method='KHQR_STATIC' AND l.status='APPROVED' AND l.actual_amount IS NOT NULL AND l.actual_amount<>l.submitted_amount AND p.currency=$4 AND ${date.replaceAll("{date}","COALESCE(l.reviewed_at,l.created_at)")}), reconciliation AS (
 SELECT CASE WHEN i.match_status='DUPLICATE' THEN 'DUPLICATE_EXTERNAL_REFERENCE' ELSE 'UNMATCHED_BANK_TRANSACTION' END type,COALESCE(p.payment_reference,f.refund_reference,r.reconciliation_reference) reference,i.external_reference related,i.expected_amount,i.actual_amount,(COALESCE(i.actual_amount,0)-COALESCE(i.expected_amount,0))::numeric(14,2) difference,i.currency,i.match_status resolution_status,i.created_at,i.resolved_at updated_at
 FROM payment_reconciliation_items i JOIN payment_reconciliations r ON r.id=i.reconciliation_id LEFT JOIN payments p ON p.id=i.payment_id LEFT JOIN refunds f ON f.id=i.refund_id WHERE i.match_status IN ('UNMATCHED','DISCREPANCY','DUPLICATE') AND r.currency=$4 AND ${date.replaceAll("{date}","i.created_at")}), failed_refunds AS (
 SELECT 'FAILED_REFUND' type,r.refund_reference reference,o.order_number related,r.amount expected_amount,0::numeric actual_amount,-r.amount difference,r.currency,r.status resolution_status,r.requested_at created_at,r.updated_at FROM refunds r JOIN orders o ON o.id=r.order_id WHERE r.status='FAILED' AND r.currency=$4 AND ${date.replaceAll("{date}","r.updated_at")}), obligations AS (
 SELECT 'OUTSTANDING_REFUND_OBLIGATION' type,'OBL-'||LEFT(x.id::text,12) reference,o.order_number related,x.amount expected_amount,0::numeric actual_amount,-x.amount difference,'USD'::char(3) currency,x.status resolution_status,x.created_at,x.settled_at updated_at FROM order_refund_obligations x JOIN orders o ON o.id=x.order_id WHERE x.status='PENDING' AND ${date.replaceAll("{date}","x.created_at")}), late AS (
 SELECT 'LATE_PAYMENT' type,p.payment_reference reference,o.order_number related,p.amount expected_amount,COALESCE(a.received,0)::numeric actual_amount,(COALESCE(a.received,0)-p.amount)::numeric difference,p.currency,'REQUIRES_REVIEW' resolution_status,p.verified_at created_at,p.updated_at updated_at FROM payments p JOIN orders o ON o.id=p.order_id LEFT JOIN LATERAL(SELECT SUM(received_amount) received FROM payment_attempts WHERE payment_id=p.id AND status='SUCCEEDED') a ON TRUE WHERE p.verification_status='LATE_PAYMENT' AND p.currency=$4 AND ${date.replaceAll("{date}","COALESCE(p.verified_at,p.updated_at)")})
 SELECT * FROM (SELECT * FROM khqr UNION ALL SELECT * FROM reconciliation UNION ALL SELECT * FROM failed_refunds UNION ALL SELECT * FROM obligations UNION ALL SELECT * FROM late) d ORDER BY created_at DESC NULLS LAST,reference`,values);
 return r.rows;
}

async function cashReceipts(range,currency="USD") {
 const {values,date}=params(range,{currency});
 const r=await pool.query(`WITH direct AS (SELECT COALESCE(SUM(COALESCE(a.received,p.amount)),0)::numeric(14,2) amount FROM payments p LEFT JOIN LATERAL(SELECT SUM(received_amount)::numeric(14,2) received FROM payment_attempts WHERE payment_id=p.id AND status='SUCCEEDED') a ON TRUE WHERE p.currency=$4 AND p.transaction_status='SUCCEEDED' AND p.payment_method<>'CASH_ON_DELIVERY' AND ${date.replaceAll("{date}","COALESCE(p.verified_at,p.paid_at,p.updated_at,p.created_at)")}), cod AS (SELECT COALESCE(SUM(received_amount),0)::numeric(14,2) amount FROM cod_settlements WHERE currency=$4 AND status='SETTLED' AND ${date.replaceAll("{date}","settled_at")}), refund AS (SELECT COALESCE(SUM(amount),0)::numeric(14,2) amount FROM refunds WHERE currency=$4 AND status='SUCCEEDED' AND processed_at IS NOT NULL AND ${date.replaceAll("{date}","processed_at")}), recon AS (SELECT COUNT(*)::int count,COALESCE(SUM(ABS(actual_amount-expected_amount)),0)::numeric(14,2) amount FROM payment_reconciliation_items i JOIN payment_reconciliations r ON r.id=i.reconciliation_id WHERE r.currency=$4 AND i.match_status IN ('UNMATCHED','DISCREPANCY','DUPLICATE')) SELECT direct.amount::text direct_verified_receipts,cod.amount::text verified_cod_remittances,refund.amount::text company_refunds,(direct.amount+cod.amount-refund.amount)::numeric(14,2)::text net_company_cash_receipts,(SELECT COALESCE(SUM(c.collected_amount),0)::numeric(14,2)::text FROM cod_collections c WHERE c.currency=$4 AND c.status='COLLECTED') outstanding_driver_collections,recon.count unresolved_reconciliation_items,recon.amount::text unresolved_reconciliation_amount FROM direct,cod,refund,recon`,values);
 return {...r.rows[0],availability:"PARTIAL",warning:"This is an operational receipt view. Manually received cash and unrecorded adjustments are not represented in a complete cash ledger. COD is recognized here only after a settlement is verified."};
}

module.exports={summary,trends,transactions,paymentMethods,khqr,cod,settlements,drivers,outstanding,refunds,reconciliation,discrepancies,cashReceipts};
