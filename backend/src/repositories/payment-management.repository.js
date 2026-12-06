const crypto = require("node:crypto");
const { randomUUID } = require("node:crypto");
const pool = require("../config/database");

function fail(message, statusCode = 409) { throw Object.assign(new Error(message), { statusCode }); }
function cents(value) { const match=String(value).match(/^(\d+)(?:\.(\d{1,2}))?$/); if(!match)fail("Money amount must use at most two decimal places",400); return BigInt(match[1])*100n+BigInt((match[2]||"").padEnd(2,"0")); }
function fingerprint(value) { return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function merchantScope(provider, merchant) {
  if (!provider && !merchant) return "legacy";
  return crypto.createHash("sha256").update(`${String(provider || "").trim().toLowerCase()}\0${String(merchant || "").trim().toLowerCase()}`).digest("hex");
}
function ref(prefix) { return `${prefix}-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomUUID().slice(0, 8).toUpperCase()}`; }
async function tx(work) {
  const client = await pool.connect();
  try { await client.query("BEGIN"); const value = await work(client); await client.query("COMMIT"); return value; }
  catch (error) { await client.query("ROLLBACK"); if(error.code==="23505")fail("A duplicate financial reference or operation already exists",409); throw error; }
  finally { client.release(); }
}
async function idempotent(client, actorId, operation, key, payload, work) {
  if (!key || !/^[0-9a-f-]{36}$/i.test(key)) fail("A UUID Idempotency-Key header is required", 400);
  const hash = fingerprint(payload);
  const insert = await client.query(`INSERT INTO payment_idempotency_keys(actor_user_id,operation,idempotency_key,request_fingerprint)
    VALUES($1,$2,$3,$4) ON CONFLICT(actor_user_id,operation,idempotency_key) DO NOTHING RETURNING id`, [actorId, operation, key, hash]);
  if (!insert.rowCount) {
    const old = await client.query(`SELECT request_fingerprint,result_json FROM payment_idempotency_keys WHERE actor_user_id=$1 AND operation=$2 AND idempotency_key=$3 FOR UPDATE`, [actorId, operation, key]);
    if (old.rows[0].request_fingerprint !== hash) fail("Idempotency key was used with a different request", 409);
    if (!old.rows[0].result_json) fail("The operation is still processing", 409);
    return { ...old.rows[0].result_json, replayed: true };
  }
  const result = await work();
  await client.query(`UPDATE payment_idempotency_keys SET result_json=$4::jsonb WHERE actor_user_id=$1 AND operation=$2 AND idempotency_key=$3`, [actorId, operation, key, JSON.stringify(result)]);
  return { ...result, replayed: false };
}
function remember(client, paymentId, eventType, fromStatus, toStatus, amount, currency, actorId, reason, reference, key = null, metadata = {}) {
  return client.query(`INSERT INTO payment_events(payment_id,event_type,from_status,to_status,amount,currency,actor_user_id,reason,transaction_reference,idempotency_key,metadata)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`, [paymentId,eventType,fromStatus,toStatus,amount,currency,actorId,reason,reference,key,JSON.stringify(metadata)]);
}

async function stats({ currency = "USD", fromDate, toDate }) {
  const vals = [currency]; const date = [];
  if (fromDate) { vals.push(fromDate); date.push(`p.created_at >= $${vals.length}::date`); }
  if (toDate) { vals.push(toDate); date.push(`p.created_at < ($${vals.length}::date + INTERVAL '1 day')`); }
  const where = date.length ? `AND ${date.join(" AND ")}` : "";
  const summary = await pool.query(`SELECT COUNT(*)::int AS transaction_count,
      COUNT(*) FILTER(WHERE p.transaction_status='SUCCEEDED')::int AS successful_count,
      COALESCE(SUM(CASE WHEN p.payment_method='KHQR_STATIC' THEN COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0) ELSE p.amount END) FILTER(WHERE p.transaction_status='SUCCEEDED'),0)::numeric(14,2)::text AS successful_amount,
      COALESCE(SUM(p.amount) FILTER(WHERE p.transaction_status IN ('PENDING','VERIFYING')),0)::numeric(14,2)::text AS pending_amount,
      COUNT(*) FILTER(WHERE p.verification_status='PENDING')::int AS awaiting_verification,
      COUNT(*) FILTER(WHERE p.transaction_status='FAILED')::int AS failed_count,
      COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.currency=$1 AND r.status='SUCCEEDED' AND r.created_at >= COALESCE($2::date,'-infinity'::date) AND r.created_at < COALESCE($3::date + 1,'infinity'::date)),0)::numeric(14,2)::text AS refunded_amount,
      (COALESCE(SUM(CASE WHEN p.payment_method='KHQR_STATIC' THEN COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0) ELSE p.amount END) FILTER(WHERE p.transaction_status='SUCCEEDED'),0)-COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.currency=$1 AND r.status='SUCCEEDED' AND r.created_at >= COALESCE($2::date,'-infinity'::date) AND r.created_at < COALESCE($3::date + 1,'infinity'::date)),0))::numeric(14,2)::text AS net_customer_payments
    FROM payments p WHERE p.currency=$1 ${where}`, [currency, fromDate || null, toDate || null]);
  const cod = await pool.query(`SELECT
      COALESCE((SELECT SUM(c.collected_amount) FROM cod_collections c WHERE c.currency=$1 AND c.status='COLLECTED'
        AND NOT EXISTS(SELECT 1 FROM cod_settlement_items si JOIN cod_settlements s ON s.id=si.settlement_id WHERE si.cod_collection_id=c.id AND s.status='SETTLED')),0)::numeric(14,2)::text AS outstanding_cod,
      COALESCE((SELECT SUM(s.variance_amount) FROM cod_settlements s WHERE s.currency=$1 AND s.status='DISPUTED'),0)::numeric(14,2)::text AS cod_discrepancy`, [currency]);
  const trends = await pool.query(`SELECT date_trunc('day',created_at)::date::text AS day,
      COALESCE(SUM(CASE WHEN p.payment_method='KHQR_STATIC' THEN COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0) ELSE p.amount END) FILTER(WHERE transaction_status='SUCCEEDED'),0)::numeric(14,2)::text AS succeeded,
      COALESCE(SUM(amount) FILTER(WHERE transaction_status='FAILED'),0)::numeric(14,2)::text AS failed
    FROM payments p WHERE currency=$1 ${date.length ? `AND ${date.join(" AND ")}` : ""}
    GROUP BY 1 ORDER BY 1 DESC LIMIT 30`, vals);
  const methods = await pool.query(`SELECT payment_method AS method,COUNT(*)::int AS count,
      COALESCE(SUM(CASE WHEN p.payment_method='KHQR_STATIC' THEN COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0) ELSE p.amount END) FILTER(WHERE transaction_status='SUCCEEDED'),0)::numeric(14,2)::text AS succeeded_amount
    FROM payments p WHERE currency=$1 ${date.length ? `AND ${date.join(" AND ")}` : ""} GROUP BY payment_method ORDER BY count DESC`, vals);
  const monthly = await pool.query(`SELECT date_trunc('month',created_at)::date::text AS month,
      COALESCE(SUM(CASE WHEN p.payment_method='KHQR_STATIC' THEN COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0) ELSE p.amount END) FILTER(WHERE transaction_status='SUCCEEDED'),0)::numeric(14,2)::text AS succeeded,
      COALESCE(SUM(amount) FILTER(WHERE transaction_status='FAILED'),0)::numeric(14,2)::text AS failed
    FROM payments p WHERE currency=$1 ${date.length ? `AND ${date.join(" AND ")}` : ""}
    GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, vals);
  const attempts = await pool.query(`SELECT a.status,COUNT(*)::int AS count FROM payment_attempts a JOIN payments p ON p.id=a.payment_id
    WHERE p.currency=$1 ${date.length ? `AND ${date.join(" AND ")}` : ""} GROUP BY a.status ORDER BY a.status`, vals);
  const unresolved = await pool.query(`SELECT COUNT(*)::int AS count,
      COALESCE(SUM(ABS(COALESCE(i.expected_amount,0)-COALESCE(i.actual_amount,0))),0)::numeric(14,2)::text AS amount
    FROM payment_reconciliation_items i JOIN payment_reconciliations r ON r.id=i.reconciliation_id
    WHERE r.currency=$1 AND i.match_status IN ('UNMATCHED','DISCREPANCY','DUPLICATE')`, [currency]);
  return { currency, ...summary.rows[0], ...cod.rows[0], ...unresolved.rows[0], trends: trends.rows.reverse(), monthly: monthly.rows.reverse(), attempts: attempts.rows, methods: methods.rows };
}

async function listTransactions(query) {
  const { status, paymentMethod, currency, search, fromDate, toDate, sort = "newest", page = 1, limit = 25 } = query;
  const vals = []; const where = [];
  if (status) { vals.push(status); where.push(`p.transaction_status=$${vals.length}`); }
  if (paymentMethod) { vals.push(paymentMethod); where.push(`p.payment_method=$${vals.length}`); }
  if (currency) { vals.push(currency); where.push(`p.currency=$${vals.length}`); }
  if (search) { vals.push(`%${search}%`); where.push(`(p.payment_reference ILIKE $${vals.length} OR p.transaction_reference ILIKE $${vals.length} OR p.external_reference ILIKE $${vals.length} OR o.order_number ILIKE $${vals.length} OR u.email ILIKE $${vals.length} OR (u.first_name||' '||u.last_name) ILIKE $${vals.length})`); }
  if (fromDate) { vals.push(fromDate); where.push(`p.created_at >= $${vals.length}::date`); }
  if (toDate) { vals.push(toDate); where.push(`p.created_at < ($${vals.length}::date + INTERVAL '1 day')`); }
  const orderBy = ({ newest: "p.created_at DESC", oldest: "p.created_at ASC", amount_asc: "p.amount ASC", amount_desc: "p.amount DESC" })[sort] || "p.created_at DESC";
  vals.push(limit, (page - 1) * limit);
  const result = await pool.query(`SELECT p.id,p.payment_reference,p.order_id,p.payment_method,p.transaction_reference,p.external_reference,p.amount::text,p.currency,p.status,p.transaction_status,p.verification_status,p.paid_at,p.created_at,p.updated_at,o.order_number,u.first_name,u.last_name,u.email,
    COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id AND r.status='SUCCEEDED'),0)::numeric(12,2)::text AS refunded_amount,
    COUNT(*) OVER()::int AS total_count FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=o.user_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY ${orderBy},p.id LIMIT $${vals.length-1} OFFSET $${vals.length}`, vals);
  return { rows: result.rows, total: result.rows[0]?.total_count || 0 };
}

async function findPayment(id) {
  const result = await pool.query(`SELECT p.*,p.amount::text AS amount_text,o.order_number,o.total_amount::text AS order_total,o.payment_status AS order_payment_status,o.lifecycle_status,o.fulfillment_status,
    u.first_name,u.last_name,u.email,u.phone,
    COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id AND r.status='SUCCEEDED'),0)::numeric(12,2)::text AS refunded_amount,
    (COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id AND r.status IN ('REQUESTED','APPROVED','PROCESSING')),0)+COALESCE((SELECT SUM(o.amount) FROM order_refund_obligations o WHERE o.payment_id=p.id AND o.status='PENDING' AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.order_refund_obligation_id=o.id)),0))::numeric(12,2)::text AS refund_reserved_amount,
    (SELECT jsonb_build_object('status',c.status,'expectedAmount',c.expected_amount::text,'collectedAmount',c.collected_amount::text,'reference',c.collection_reference,'collectedAt',c.collected_at,'settlementStatus',s.status,'settlementReference',s.settlement_reference,'receivedAmount',s.received_amount::text,'varianceAmount',s.variance_amount::text)
      FROM cod_collections c LEFT JOIN cod_settlement_items si ON si.cod_collection_id=c.id LEFT JOIN cod_settlements s ON s.id=si.settlement_id WHERE c.payment_id=p.id) AS cod_summary
    FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=o.user_id WHERE p.id=$1`, [id]);
  if (!result.rows[0]) return null;
  const [events, attempts, verifications, refunds] = await Promise.all([
    pool.query("SELECT e.*,CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name FROM payment_events e LEFT JOIN users u ON u.id=e.actor_user_id WHERE e.payment_id=$1 ORDER BY e.created_at,e.id", [id]),
    pool.query("SELECT * FROM payment_attempts WHERE payment_id=$1 ORDER BY attempt_number", [id]),
    pool.query("SELECT * FROM payment_verifications WHERE payment_id=$1 ORDER BY created_at DESC", [id]),
    pool.query("SELECT * FROM refunds WHERE payment_id=$1 ORDER BY created_at DESC", [id]),
  ]);
  return { ...result.rows[0], events: events.rows, attempts: attempts.rows, verifications: verifications.rows, refunds: refunds.rows };
}

async function verificationQueue({ status = "PENDING", paymentMethod, search, fromDate, toDate, sort="oldest", page = 1, limit = 25 }) {
  const vals = []; const where = [];
  if (status) { vals.push(status); where.push(`v.status=$${vals.length}`); }
  if (paymentMethod) { vals.push(paymentMethod); where.push(`p.payment_method=$${vals.length}`); }
  if (search) { vals.push(`%${search}%`); where.push(`(v.submitted_reference ILIKE $${vals.length} OR p.payment_reference ILIKE $${vals.length} OR o.order_number ILIKE $${vals.length} OR u.email ILIKE $${vals.length})`); }
  if (fromDate) { vals.push(fromDate); where.push(`v.created_at >= $${vals.length}::date`); }
  if (toDate) { vals.push(toDate); where.push(`v.created_at < ($${vals.length}::date + INTERVAL '1 day')`); }
  vals.push(limit, (page - 1) * limit);
  const result = await pool.query(`SELECT v.*,p.payment_reference,o.total_amount::text AS expected_amount,p.currency AS payment_currency,p.transaction_status,p.payment_method,o.order_number,u.first_name,u.last_name,u.email,COUNT(*) OVER()::int AS total_count
    FROM payment_verifications v JOIN payments p ON p.id=v.payment_id JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=o.user_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY v.created_at ${sort==="newest"?"DESC":"ASC"},v.id LIMIT $${vals.length-1} OFFSET $${vals.length}`, vals);
  return { rows: result.rows, total: result.rows[0]?.total_count || 0 };
}

async function submitVerification({ paymentId,userId,reference,amount,currency,evidenceReference,paidAt,notes,idempotencyKey }) {
 return tx(async client=>idempotent(client,userId,"verification-submit",idempotencyKey,{paymentId,reference,amount,currency,evidenceReference:evidenceReference||null,paidAt:paidAt||null,notes:notes||null},async()=>{
  const q=await client.query(`SELECT o.id,o.total_amount,o.order_status,o.lifecycle_status,p.id AS payment_id,p.status,p.payment_method,p.amount,p.currency AS payment_currency,p.transaction_status
    FROM orders o JOIN payments p ON p.order_id=o.id WHERE p.id=$1 AND o.user_id=$2 FOR UPDATE OF o,p`,[paymentId,userId]);
  const p=q.rows[0];if(!p)fail("Payment not found",404);
  if(!["BANK_TRANSFER","KHQR_STATIC"].includes(p.payment_method))fail("This payment method does not accept manual transfer evidence",409);
  const lateOrder=p.lifecycle_status==="CANCELLED"||["CANCELLED","REFUNDED"].includes(p.order_status)||p.status==="CANCELLED";
  const lateKhqr=p.payment_method==="KHQR_STATIC"&&lateOrder;
  if((p.status!=="PENDING"&&!lateKhqr)||!["PENDING","VERIFYING","EXPIRED","CANCELLED"].includes(p.transaction_status))fail("This payment is not pending",409);
  if(lateOrder&&!lateKhqr)fail("Payment submission is closed for this cancelled order",409);
  const method=await client.query("SELECT * FROM payment_methods WHERE code=$1 AND is_supported",[p.payment_method]);
  if(!method.rowCount)fail("This payment method is no longer supported",409);
  if(lateKhqr){
    const history=await client.query("SELECT destination_snapshot FROM payment_attempts WHERE payment_id=$1 ORDER BY attempt_number DESC LIMIT 1",[paymentId]);
    if(!history.rows[0]?.destination_snapshot?.qrImageKey)fail("This cancelled order has no recorded KHQR payment destination",409);
  }
  if(currency!==p.payment_currency||cents(amount)<=0n)fail("Enter a positive amount in the order currency",400);
  if(p.payment_method!=="KHQR_STATIC"&&cents(amount)!==cents(p.amount))fail("Submitted amount and currency must match the order payment",400);
  const pending=await client.query("SELECT id FROM payment_verifications WHERE payment_id=$1 AND status='PENDING' FOR UPDATE",[paymentId]);if(pending.rowCount)fail("A verification request is already pending",409);
  const previous=await client.query("SELECT * FROM payment_attempts WHERE payment_id=$1 ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE",[paymentId]);
  const previousAttempt=previous.rows[0];
  const methodConfig=method.rows[0];
  const accountKey=previousAttempt?.merchant_account_key||merchantScope(methodConfig.provider_name,methodConfig.merchant_account_name);
  const duplicate=await client.query(`SELECT 1 FROM payment_attempts WHERE method_code=$1 AND merchant_account_key=$2 AND LOWER(external_reference)=LOWER($3) AND status='SUCCEEDED'
    UNION ALL SELECT 1 FROM payment_verifications WHERE merchant_account_key=$2 AND LOWER(submitted_reference)=LOWER($3) AND status='PENDING' LIMIT 1`,[p.payment_method,accountKey,reference]);if(duplicate.rowCount)fail("This bank transaction reference is already in use",409);
  let attempt=previousAttempt?.status==="PENDING"?{rows:[previousAttempt],rowCount:1}:{rows:[],rowCount:0};
  if(!attempt.rowCount){
   const last=await client.query("SELECT COALESCE(MAX(attempt_number),0)::int AS n FROM payment_attempts WHERE payment_id=$1",[paymentId]);
   const paid=await client.query("SELECT COALESCE(SUM(received_amount),0)::numeric(12,2)::text AS paid FROM payment_attempts WHERE payment_id=$1 AND status='SUCCEEDED'",[paymentId]);
   const remaining=(cents(p.total_amount)-cents(paid.rows[0].paid));if(remaining<=0n)fail("This order is already fully paid",409);
   attempt=await client.query(`INSERT INTO payment_attempts(payment_id,attempt_number,method_code,status,requested_amount,currency,idempotency_key,destination_snapshot,submission_deadline,merchant_account_key)
    SELECT $1,$2,$3::varchar,'PENDING',$4,$5,$6,COALESCE(pm_snapshot.snapshot,'{}'::jsonb),NOW()+make_interval(mins=>COALESCE(pm.submission_window_minutes,30)),$7
    FROM payment_methods pm LEFT JOIN LATERAL(SELECT destination_snapshot AS snapshot FROM payment_attempts WHERE payment_id=$1 ORDER BY attempt_number DESC LIMIT 1) pm_snapshot ON TRUE WHERE pm.code=$3::varchar RETURNING *`,[paymentId,Number(last.rows[0].n)+1,p.payment_method,`${remaining/100n}.${String(remaining%100n).padStart(2,"0")}`,currency,randomUUID(),accountKey]);
  }
  const a=attempt.rows[0];if(!lateKhqr&&a.submission_deadline&&new Date(a.submission_deadline).getTime()<Date.now())fail("The payment submission window has expired",409);
  const deadline=new Date(Date.now()+Number(methodConfig?.verification_window_minutes||120)*60_000);
  await client.query("UPDATE payment_attempts SET status='VERIFYING',external_reference=$2,verification_deadline=$3 WHERE id=$1",[a.id,reference,deadline]);
  if(!lateKhqr)await client.query("UPDATE inventory_reservations SET expires_at=GREATEST(COALESCE(expires_at,NOW()),$2) WHERE order_id=$1 AND status='ACTIVE'",[p.id,deadline]);
  const result=await client.query(`INSERT INTO payment_verifications(payment_id,attempt_id,submitted_reference,submitted_amount,currency,evidence_reference,requested_by,submitted_paid_at,customer_notes,merchant_account_key)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[paymentId,a.id,reference,amount,currency,evidenceReference||null,userId,paidAt||null,notes||null,accountKey]);
  await client.query("UPDATE payments SET transaction_status='VERIFYING',verification_status=CASE WHEN $2 THEN 'LATE_PAYMENT' ELSE 'PENDING' END,updated_at=NOW() WHERE id=$1",[paymentId,lateKhqr]);
  await remember(client,paymentId,lateKhqr?"LATE_PAYMENT_REPORTED":"VERIFICATION_SUBMITTED",p.transaction_status,"VERIFYING",amount,currency,userId,lateKhqr?"Customer reported a KHQR payment after order cancellation; manual ledger verification required":"Customer submitted bank transaction details for manual verification",reference,null,{late:lateKhqr});
  return result.rows[0];
 }));
}

async function reviewVerification({id,actorId,reason,approved,actualAmount,actualCurrency,recipientConfirmed,referenceConfirmed,idempotencyKey}) {
 return tx(async client=>idempotent(client,actorId,approved?"verification-approve":"verification-reject",idempotencyKey,{id,reason,actualAmount:actualAmount||null,actualCurrency:actualCurrency||null,recipientConfirmed:!!recipientConfirmed,referenceConfirmed:!!referenceConfirmed},async()=>{
  const q=await client.query(`SELECT v.*,p.order_id,p.amount AS payment_amount,p.currency AS payment_currency,p.status AS payment_legacy_status,p.payment_method,p.transaction_status,o.order_status,o.lifecycle_status,o.total_amount
   FROM payment_verifications v JOIN payments p ON p.id=v.payment_id JOIN orders o ON o.id=p.order_id WHERE v.id=$1 FOR UPDATE OF o,p,v`,[id]);
  const v=q.rows[0];if(!v)fail("Verification request not found",404);if(v.status!=="PENDING")fail("Verification request is no longer pending",409);
  if(!approved){
   await client.query("UPDATE payment_verifications SET status='REJECTED',reviewed_by=$2,reviewed_at=NOW(),review_reason=$3,updated_at=NOW() WHERE id=$1",[id,actorId,reason]);
   await client.query("UPDATE payment_attempts SET status='FAILED',failure_reason=$2,completed_at=NOW() WHERE id=$1",[v.attempt_id,reason]);
   const newer=await client.query("SELECT 1 FROM payment_verifications WHERE payment_id=$1 AND status='PENDING' AND id<>$2",[v.payment_id,id]);
   await client.query("UPDATE payments SET transaction_status=$2,verification_status='REJECTED',failure_reason=$3,updated_at=NOW() WHERE id=$1",[v.payment_id,newer.rowCount?"VERIFYING":"PENDING",reason]);
   await remember(client,v.payment_id,"VERIFICATION_REJECTED","VERIFYING","PENDING",v.submitted_amount,v.currency,actorId,reason,v.submitted_reference,idempotencyKey,{attemptId:v.attempt_id});
   return{id,paymentId:v.payment_id,status:"REJECTED"};
  }
  if(!["BANK_TRANSFER","KHQR_STATIC"].includes(v.payment_method)||!['VERIFYING','EXPIRED','PENDING'].includes(v.transaction_status))fail("This payment is not eligible for manual verification",409);
  if(!recipientConfirmed||!referenceConfirmed||!actualAmount||actualCurrency!==v.payment_currency)fail("Confirm the merchant recipient and bank reference, then enter the actual received amount in the order currency",400);
  if(cents(actualAmount)<=0n)fail("Actual amount received must be greater than zero",400);
  const activeDuplicate=await client.query(`SELECT 1 FROM payment_attempts WHERE status='SUCCEEDED' AND method_code=$1 AND merchant_account_key=(SELECT merchant_account_key FROM payment_attempts WHERE id=$3) AND LOWER(external_reference)=LOWER($2) AND id<>$3
    UNION ALL SELECT 1 FROM payments WHERE payment_method=$1 AND external_reference_scope=(SELECT merchant_account_key FROM payment_attempts WHERE id=$3) AND LOWER(external_reference)=LOWER($2) AND id<>$4 LIMIT 1`,[v.payment_method,v.submitted_reference,v.attempt_id,v.payment_id]);
  if(activeDuplicate.rowCount)fail("This bank transaction was already verified against another payment",409);
  const late=v.lifecycle_status==="CANCELLED"||["CANCELLED","REFUNDED"].includes(v.order_status)||v.payment_legacy_status==="CANCELLED";
  if(!late){
   const reservations=await client.query(`SELECT COUNT(*)::int AS item_count,COUNT(*) FILTER(WHERE COALESCE(r.qty,0)<>oi.quantity)::int AS invalid_count
    FROM order_items oi LEFT JOIN LATERAL(SELECT SUM(reserved_quantity)::int AS qty FROM inventory_reservations WHERE order_item_id=oi.id AND status='ACTIVE' AND (expires_at IS NULL OR expires_at>NOW())) r ON TRUE WHERE oi.order_id=$1`,[v.order_id]);
   if(!reservations.rows[0].item_count||reservations.rows[0].invalid_count)fail("Reservation expired; this payment needs late-payment resolution and cannot release fulfillment",409);
  }
  const collected=await client.query("SELECT COALESCE(SUM(received_amount),0)::numeric(12,2)::text AS amount FROM payment_attempts WHERE payment_id=$1 AND status='SUCCEEDED'",[v.payment_id]);
  const totalReceived=cents(collected.rows[0].amount)+cents(actualAmount);const orderTotal=cents(v.total_amount);const partial=totalReceived<orderTotal;const overpaid=totalReceived>orderTotal;
  await client.query("UPDATE payment_verifications SET status='APPROVED',reviewed_by=$2,reviewed_at=NOW(),review_reason=$3,actual_amount=$4,actual_currency=$5,recipient_confirmed=TRUE,reference_confirmed=TRUE,updated_at=NOW() WHERE id=$1",[id,actorId,reason,actualAmount,actualCurrency]);
  await client.query("UPDATE payment_attempts SET status='SUCCEEDED',received_amount=$2,completed_at=NOW() WHERE id=$1",[v.attempt_id,actualAmount]);
  const paymentState=partial?"PENDING":"PAID";const transactionState=partial?"PENDING":"SUCCEEDED";const verificationState=late?"LATE_PAYMENT":partial?"PARTIALLY_PAID":overpaid?"OVERPAID":"APPROVED";
  await client.query(`UPDATE payments SET status=$2,transaction_status=$3::varchar,verification_status=$4::varchar,external_reference=CASE WHEN $3::varchar='SUCCEEDED' THEN $5 ELSE external_reference END,verified_by=$6,verified_at=NOW(),paid_at=CASE WHEN $3::varchar='SUCCEEDED' THEN NOW() ELSE paid_at END,failure_reason=NULL,updated_at=NOW() WHERE id=$1`,[v.payment_id,paymentState,transactionState,verificationState,v.submitted_reference,actorId]);
  if(!late&&!partial)await client.query("UPDATE orders SET payment_status='PAID',updated_at=NOW() WHERE id=$1",[v.order_id]);
  if(late||overpaid){
   const obligationAmount=late?totalReceived:totalReceived-orderTotal;
   if(obligationAmount>0n)await client.query(`INSERT INTO order_refund_obligations(order_id,payment_id,amount,reason,recorded_by)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(payment_id) DO UPDATE SET amount=EXCLUDED.amount,reason=EXCLUDED.reason,recorded_by=EXCLUDED.recorded_by
    WHERE order_refund_obligations.status='PENDING'`,[v.order_id,v.payment_id,`${obligationAmount/100n}.${String(obligationAmount%100n).padStart(2,"0")}`,late?"Verified KHQR funds received after the order was cancelled; manual refund or resolution required":"Verified KHQR overpayment; excess funds require manual refund or resolution",actorId]);
  }
  await client.query("INSERT INTO payment_audit_logs(payment_id,changed_by,from_status,to_status,amount,reference,reason) VALUES($1,$2,$3::payment_status,$4::payment_status,$5,$6,$7)",[v.payment_id,actorId,v.payment_legacy_status,paymentState,actualAmount,v.submitted_reference,reason]);
  await remember(client, v.payment_id, late?"LATE_PAYMENT_VERIFIED":overpaid?"PAYMENT_OVERPAID":partial?"PAYMENT_PARTIALLY_VERIFIED":"PAYMENT_VERIFIED",v.transaction_status,transactionState,actualAmount,v.payment_currency,actorId,reason,v.submitted_reference,idempotencyKey,{attemptId:v.attempt_id,orderTotal:v.total_amount,totalReceived:`${totalReceived/100n}.${String(totalReceived%100n).padStart(2,"0")}`,late,partial,overpaid});
  return{id,paymentId:v.payment_id,status:"APPROVED",paymentStatus:transactionState,actualAmount,totalReceived:`${totalReceived/100n}.${String(totalReceived%100n).padStart(2,"0")}`,remainingAmount:`${(partial?orderTotal-totalReceived:0n)/100n}.${String((partial?orderTotal-totalReceived:0n)%100n).padStart(2,"0")}`,late,partial,overpaid};
 }));
}

async function listRefunds({ status, search, page = 1, limit = 25 }) {
  const vals=[];const where=[];if(status){vals.push(status);where.push(`r.status=$${vals.length}`);}if(search){vals.push(`%${search}%`);where.push(`(r.refund_reference ILIKE $${vals.length} OR p.payment_reference ILIKE $${vals.length} OR o.order_number ILIKE $${vals.length} OR u.email ILIKE $${vals.length})`);}
  vals.push(limit,(page-1)*limit);const result=await pool.query(`SELECT r.*,r.amount::text AS amount_text,p.payment_reference,o.order_number,u.email,CONCAT_WS(' ',u.first_name,u.last_name) AS customer_name,COUNT(*) OVER()::int AS total_count FROM refunds r JOIN payments p ON p.id=r.payment_id JOIN orders o ON o.id=r.order_id JOIN users u ON u.id=o.user_id ${where.length?`WHERE ${where.join(" AND ")}`:""} ORDER BY r.created_at DESC LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);return{rows:result.rows,total:result.rows[0]?.total_count||0};
}
async function getRefund(id){const r=await pool.query(`SELECT r.*,r.amount::text AS amount_text,p.payment_reference,o.order_number,CONCAT_WS(' ',u.first_name,u.last_name) AS customer_name FROM refunds r JOIN payments p ON p.id=r.payment_id JOIN orders o ON o.id=r.order_id JOIN users u ON u.id=o.user_id WHERE r.id=$1`,[id]);if(!r.rows[0])return null;const ev=await pool.query("SELECT e.*,CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name FROM refund_events e LEFT JOIN users u ON u.id=e.actor_user_id WHERE e.refund_id=$1 ORDER BY e.created_at,e.id",[id]);return{...r.rows[0],events:ev.rows};}
async function createRefund({ paymentId, actorId, amount, currency, reasonCode, reason, returnRequestId, returnItemId, idempotencyKey }) {
 return tx(async(client)=>idempotent(client,actorId,"refund-create",idempotencyKey,{paymentId,amount,currency,reasonCode,reason,returnRequestId:returnRequestId||null,returnItemId:returnItemId||null},async()=>{
   const q=await client.query("SELECT p.*,o.total_amount,o.lifecycle_status,COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0)::numeric(12,2)::text AS verified_received FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=$1 FOR UPDATE OF o,p",[paymentId]);const p=q.rows[0];if(!p)fail("Payment not found",404);if(currency!==p.currency)fail("Refund currency must match the original payment",400);
   if(Boolean(returnRequestId)!==Boolean(returnItemId))fail("Both return request and return item references are required",400);
   if(returnItemId){
     if(reasonCode!=="APPROVED_RETURN")fail("Return-linked refunds must use the approved return reason",400);
     const linked=await client.query(`SELECT ri.*,rr.status AS request_status,rr.order_id AS return_order_id,oi.unit_price::text AS order_unit_price,
       rc.received_quantity,ins.id AS inspection_id FROM return_items ri JOIN return_requests rr ON rr.id=ri.return_request_id
       JOIN order_items oi ON oi.id=ri.order_item_id LEFT JOIN return_receipts rc ON rc.return_item_id=ri.id
       LEFT JOIN return_inspections ins ON ins.return_item_id=ri.id WHERE ri.id=$1 AND rr.id=$2 FOR UPDATE OF rr,ri`,[returnItemId,returnRequestId]);
     const item=linked.rows[0];if(!item)fail("Return item was not found in that return request",404);
     if(item.return_order_id!==p.order_id)fail("Refund payment does not belong to the return order",409);
     if(!["RESOLUTION_PENDING","RESOLUTION_IN_PROGRESS"].includes(item.request_status))fail("Return inspection must be complete before a refund can be requested",409);
     if(!item.inspection_id||!Number(item.received_quantity))fail("Return item must be physically received and inspected",409);
     if(!["FULL_REFUND","PARTIAL_REFUND"].includes(item.approved_resolution))fail("The approved return resolution is not a refund",409);
     const lineValue=cents(item.unit_price_snapshot)*BigInt(item.received_quantity);
     const requested=cents(amount);if(requested<=0n||requested>lineValue)fail("Return refund exceeds the inspected returned quantity value",409);
     if(item.approved_resolution==="FULL_REFUND"&&requested!==lineValue)fail("Full-return refunds must equal the inspected returned item value",409);
   }
   const obligationQuery=await client.query("SELECT * FROM order_refund_obligations WHERE payment_id=$1 AND status='PENDING' FOR UPDATE",[paymentId]);const obligation=obligationQuery.rows[0]||null;
   if(!(p.status==="PAID"&&p.transaction_status==="SUCCEEDED")&&!(obligation&&cents(p.verified_received)>0n))fail("Only verified collected funds can be refunded",409);
   if(obligation){const existing=await client.query("SELECT id,status FROM refunds WHERE order_refund_obligation_id=$1 FOR UPDATE",[obligation.id]);if(existing.rowCount)fail("A refund record already exists for this cancellation obligation; review or retry that record",409);}
   const cap=await client.query(`SELECT (GREATEST(p.amount,COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0))-COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id AND r.status IN ('REQUESTED','APPROVED','PROCESSING','SUCCEEDED')),0)-CASE WHEN $2::uuid IS NULL THEN COALESCE((SELECT SUM(o.amount) FROM order_refund_obligations o WHERE o.payment_id=p.id AND o.status='PENDING' AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.order_refund_obligation_id=o.id)),0) ELSE 0 END)::numeric(12,2)::text AS remaining FROM payments p WHERE p.id=$1`,[paymentId,obligation?.id||null]);
   if(cents(amount)<=0n||cents(amount)>cents(cap.rows[0].remaining))fail("Refund exceeds the remaining refundable amount",409);
   if(obligation&&cents(amount)!==cents(obligation.amount))fail("Refund amount must satisfy the existing cancelled-order refund obligation",409);
   const id=randomUUID(),reference=ref("RFD");await client.query(`INSERT INTO refunds(id,refund_reference,payment_id,order_id,order_refund_obligation_id,return_request_id,return_item_id,amount,currency,reason_code,reason,status,requested_by,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'REQUESTED',$12,$13)`,[id,reference,paymentId,p.order_id,obligation?.id||null,returnRequestId||null,returnItemId||null,amount,currency,reasonCode,reason,actorId,idempotencyKey]);
   if(returnRequestId){const moved=await client.query("UPDATE return_requests SET status='RESOLUTION_IN_PROGRESS',updated_at=NOW() WHERE id=$1 AND status='RESOLUTION_PENDING' RETURNING id",[returnRequestId]);if(moved.rowCount)await client.query("INSERT INTO return_status_history(return_request_id,from_status,to_status,action,actor_user_id,reason) VALUES($1,'RESOLUTION_PENDING','RESOLUTION_IN_PROGRESS','REFUND_REQUESTED',$2,$3)",[returnRequestId,actorId,reason]);}
   await client.query("INSERT INTO refund_events(refund_id,action,to_status,amount,currency,actor_user_id,reason) VALUES($1,'REQUEST','REQUESTED',$2,$3,$4,$5)",[id,amount,currency,actorId,reason]);await remember(client,paymentId,"REFUND_REQUESTED","SUCCEEDED","REFUND_PENDING",amount,currency,actorId,reason,reference,idempotencyKey,{refundId:id});return{id,refundReference:reference,status:"REQUESTED"};
 }));
}
async function transitionRefund({id,actorId,action,reason,externalReference,idempotencyKey}) {
 return tx(async(client)=>idempotent(client,actorId,`refund-${action}`,idempotencyKey,{id,reason,externalReference:externalReference||null},async()=>{
   const q=await client.query("SELECT r.*,p.status AS payment_status,p.transaction_status,p.amount AS payment_amount,p.currency AS payment_currency FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=$1 FOR UPDATE OF p,r",[id]);const r=q.rows[0];if(!r)fail("Refund not found",404);
   const next={approve:["REQUESTED","APPROVED"],reject:["REQUESTED","REJECTED"],reopen:["REJECTED","REQUESTED"],process:["APPROVED","PROCESSING"],fail:["PROCESSING","FAILED"],retry:["FAILED","PROCESSING"],confirm:["PROCESSING","SUCCEEDED"]}[action];if(!next||r.status!==next[0])fail(`Refund cannot ${action} from ${r.status}`,409);
   if(action==="confirm"&&!externalReference?.trim())fail("A confirmed manual refund requires its bank or cash reference",400);
   if(action==="approve"&&r.requested_by===actorId&&cents(r.amount)>10000n)fail("A different administrator must approve refunds over USD 100",403);
   if(action==="confirm"&&r.approved_by===actorId&&r.requested_by!==actorId&&cents(r.amount)>10000n)fail("A different administrator must execute refunds over USD 100",403);
   await client.query(`UPDATE refunds SET status=$2::varchar,approved_by=CASE WHEN $2::varchar='APPROVED' THEN $3 ELSE approved_by END,processed_by=CASE WHEN $2::varchar IN ('PROCESSING','SUCCEEDED','FAILED') THEN $3 ELSE processed_by END,external_reference=COALESCE($4,external_reference),processed_at=CASE WHEN $2::varchar='SUCCEEDED' THEN NOW() ELSE processed_at END,updated_at=NOW() WHERE id=$1`,[id,next[1],actorId,externalReference||null]);
   await client.query("INSERT INTO refund_events(refund_id,action,from_status,to_status,amount,currency,actor_user_id,reason,external_reference) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[id,action.toUpperCase(),r.status,next[1],r.amount,r.currency,actorId,reason,externalReference||null]);
   await remember(client,r.payment_id,`REFUND_${action.toUpperCase()}`,r.status,next[1],r.amount,r.currency,actorId,reason,externalReference||r.refund_reference,idempotencyKey,{refundId:id});
   if(next[1]==="SUCCEEDED"){
     const sum=await client.query("SELECT COALESCE((SELECT SUM(amount) FROM refunds WHERE payment_id=$1 AND status='SUCCEEDED'),0)::numeric(12,2)::text AS refunded,GREATEST(p.amount,COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0))::numeric(12,2)::text AS payment_amount FROM payments p WHERE p.id=$1",[r.payment_id]);
     if(r.order_refund_obligation_id){const obligation=await client.query("SELECT amount::text FROM order_refund_obligations WHERE id=$1 FOR UPDATE",[r.order_refund_obligation_id]);const refunded=await client.query("SELECT COALESCE(SUM(amount),0)::numeric(12,2)::text AS amount FROM refunds WHERE order_refund_obligation_id=$1 AND status='SUCCEEDED'",[r.order_refund_obligation_id]);if(obligation.rows[0]&&cents(refunded.rows[0].amount)>=cents(obligation.rows[0].amount))await client.query("UPDATE order_refund_obligations SET status='SETTLED',settled_at=NOW() WHERE id=$1 AND status='PENDING'",[r.order_refund_obligation_id]);}
     if(r.return_request_id){const resolution=await client.query(`SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE ri.approved_resolution IN ('FULL_REFUND','PARTIAL_REFUND') AND EXISTS(SELECT 1 FROM refunds rf WHERE rf.return_item_id=ri.id AND rf.status='SUCCEEDED'))::int AS refunded FROM return_items ri WHERE ri.return_request_id=$1`,[r.return_request_id]);if(resolution.rows[0].total>0&&resolution.rows[0].total===resolution.rows[0].refunded){const moved=await client.query("UPDATE return_requests SET status='COMPLETED',completed_at=NOW(),updated_at=NOW() WHERE id=$1 AND status='RESOLUTION_IN_PROGRESS' RETURNING id",[r.return_request_id]);if(moved.rowCount)await client.query("INSERT INTO return_status_history(return_request_id,from_status,to_status,action,actor_user_id,reason) VALUES($1,'RESOLUTION_IN_PROGRESS','COMPLETED','REFUND_CONFIRMED',$2,$3)",[r.return_request_id,actorId,reason]);}}
     if(cents(sum.rows[0].refunded)>=cents(sum.rows[0].payment_amount)){await client.query("UPDATE payments SET status='REFUNDED',updated_at=NOW() WHERE id=$1",[r.payment_id]);await client.query("UPDATE orders SET payment_status='REFUNDED',updated_at=NOW() WHERE id=(SELECT order_id FROM payments WHERE id=$1)",[r.payment_id]);}
   }
   return{id,status:next[1]};
 }));
}

async function listMethods(){const r=await pool.query("SELECT * FROM payment_methods ORDER BY display_order,display_name");return r.rows;}
async function updateMethod({id,actorId,input}){return tx(async c=>{
 const old=await c.query("SELECT * FROM payment_methods WHERE id=$1 FOR UPDATE",[id]);if(!old.rows[0])fail("Payment method not found",404);const m=old.rows[0];
 if(input.status==="ACTIVE"&&!m.is_supported)fail("This provider is not implemented and cannot be activated",409);
 const value=(key,column)=>Object.hasOwn(input,key)?input[key]:m[column];
 const instructions=value("customerInstructions","customer_instructions");
 const merchant=value("merchantAccountName","merchant_account_name");const provider=value("providerName","provider_name");const qr=value("qrImageKey","qr_image_key");const currency=value("currency","currency");
 if(m.code==="BANK_TRANSFER"&&input.status==="ACTIVE"&&!String(instructions??"").trim())fail("Add customer-facing bank transfer instructions before enabling this method",400);
 if(m.code==="KHQR_STATIC"&&input.status==="ACTIVE"){
  if(!merchant||!provider||!qr||!String(instructions||"").trim())fail("Add the merchant, provider, authentic QR image and customer instructions before enabling KHQR",400);
  if(currency!=="USD")fail("KHQR must use USD until the catalog has an approved currency conversion policy",400);
 }
 const n=await c.query(`UPDATE payment_methods SET display_name=COALESCE($2,display_name),description=CASE WHEN $3::boolean THEN $4::text ELSE description END,
  customer_instructions=CASE WHEN $5::boolean THEN $6::text ELSE customer_instructions END,status=COALESCE($7,status),display_order=COALESCE($8,display_order),
  merchant_account_name=COALESCE($9,merchant_account_name),provider_name=COALESCE($10,provider_name),qr_image_key=COALESCE($11,qr_image_key),
  currency=COALESCE($12,currency),submission_window_minutes=COALESCE($13,submission_window_minutes),verification_window_minutes=COALESCE($14,verification_window_minutes),updated_by=$15,updated_at=NOW()
  WHERE id=$1 RETURNING *`,[id,input.displayName??null,Object.hasOwn(input,"description"),input.description??null,Object.hasOwn(input,"customerInstructions"),input.customerInstructions??null,input.status??null,input.displayOrder??null,input.merchantAccountName??null,input.providerName??null,input.qrImageKey??null,input.currency??null,input.submissionWindowMinutes??null,input.verificationWindowMinutes??null,actorId]);
 await c.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,$2,$3::jsonb)",[actorId,m.code==="KHQR_STATIC"?"KHQR_CONFIGURATION_UPDATED":"PAYMENT_METHOD_UPDATED",JSON.stringify({methodId:id,code:m.code,fields:Object.keys(input)})]);return n.rows[0];
});}

async function listReconciliations({status,page=1,limit=25}){const vals=[];const where=[];if(status){vals.push(status);where.push(`r.status=$${vals.length}`);}vals.push(limit,(page-1)*limit);const q=await pool.query(`SELECT r.*,COUNT(*) OVER()::int AS total_count FROM payment_reconciliations r ${where.length?`WHERE ${where.join(" AND ")}`:""} ORDER BY r.created_at DESC LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);return{rows:q.rows,total:q.rows[0]?.total_count||0};}
async function getReconciliation(id){const r=await pool.query("SELECT * FROM payment_reconciliations WHERE id=$1",[id]);if(!r.rows[0])return null;const items=await pool.query("SELECT i.*,p.payment_reference,p.transaction_reference AS payment_external_reference,f.refund_reference FROM payment_reconciliation_items i LEFT JOIN payments p ON p.id=i.payment_id LEFT JOIN refunds f ON f.id=i.refund_id WHERE i.reconciliation_id=$1 ORDER BY i.created_at,i.id",[id]);return{...r.rows[0],items:items.rows};}
async function createReconciliation({actorId,sourceType,accountLabel,currency,periodFrom,periodTo,notes,idempotencyKey}) {
  return tx(async client=>idempotent(client,actorId,"reconciliation-create",idempotencyKey,{sourceType,accountLabel,currency,periodFrom,periodTo,notes:notes||null},async()=>{
    const result=await client.query(`INSERT INTO payment_reconciliations(reconciliation_reference,source_type,account_label,currency,period_from,period_to,notes,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[ref("REC"),sourceType,accountLabel,currency,periodFrom,periodTo,notes||null,actorId]);
    return result.rows[0];
  }));
}
async function addReconciliationItem({id,actorId,paymentId,paymentReference,refundId,refundReference,externalReference,entryType,actualAmount,currency,idempotencyKey}) {
  return tx(async client=>idempotent(client,actorId,`rec-item:${id}`,idempotencyKey,{id,paymentId:paymentId||null,paymentReference:paymentReference||null,refundId:refundId||null,refundReference:refundReference||null,externalReference:externalReference||null,entryType,actualAmount,currency},async()=>{
    const session=await client.query("SELECT * FROM payment_reconciliations WHERE id=$1 FOR UPDATE",[id]);
    if(!session.rows[0])fail("Reconciliation not found",404);
    if(session.rows[0].status==="COMPLETED")fail("Completed reconciliations are immutable",409);
    if(currency!==session.rows[0].currency)fail("Currency must match the reconciliation session",400);
    if(paymentId&&paymentReference)fail("Use a payment ID or payment reference, not both",400);
    if(refundId&&refundReference)fail("Use a refund ID or refund reference, not both",400);
    const paymentLink=paymentId||(paymentReference?(await client.query("SELECT id FROM payments WHERE payment_reference=$1",[paymentReference])).rows[0]?.id:null);
    const refundLink=refundId||(refundReference?(await client.query("SELECT id FROM refunds WHERE refund_reference=$1",[refundReference])).rows[0]?.id:null);
    if(paymentReference&&!paymentLink)fail("Payment reference was not found",404);
    if(refundReference&&!refundLink)fail("Refund reference was not found",404);
    if(paymentLink&&refundLink)fail("Choose one internal payment or refund record, not both",400);
    if(paymentLink&&entryType!=="INTERNAL_PAYMENT")fail("Payment records require the INTERNAL_PAYMENT entry type",400);
    if(refundLink&&entryType!=="INTERNAL_REFUND")fail("Refund records require the INTERNAL_REFUND entry type",400);
    if(!paymentLink&&!refundLink&&["INTERNAL_PAYMENT","INTERNAL_REFUND"].includes(entryType))fail("Choose an internal record for this entry type",400);
    let expected=null;let match="UNMATCHED";
    if(paymentLink){
      const p=await client.query("SELECT amount::text,currency,transaction_status,payment_method FROM payments WHERE id=$1 AND created_at::date BETWEEN $2 AND $3",[paymentLink,session.rows[0].period_from,session.rows[0].period_to]);
      if(!p.rows[0])fail("Payment is outside this reconciliation period",404);
      expected=p.rows[0].amount;
      if(p.rows[0].currency!==currency||p.rows[0].transaction_status!=="SUCCEEDED")fail("Only successful same-currency payments can be reconciled",409);
      match=cents(expected)===cents(actualAmount)?"MATCHED":"DISCREPANCY";
    } else if(refundLink){
      const refund=await client.query("SELECT amount::text,currency,status FROM refunds WHERE id=$1 AND created_at::date BETWEEN $2 AND $3",[refundLink,session.rows[0].period_from,session.rows[0].period_to]);
      if(!refund.rows[0])fail("Refund is outside this reconciliation period",404);
      expected=refund.rows[0].amount;
      if(refund.rows[0].currency!==currency||refund.rows[0].status!=="SUCCEEDED")fail("Only successful same-currency refunds can be reconciled",409);
      match=cents(expected)===cents(actualAmount)?"MATCHED":"DISCREPANCY";
    }
    const item=await client.query(`INSERT INTO payment_reconciliation_items(reconciliation_id,payment_id,refund_id,external_reference,entry_type,expected_amount,actual_amount,currency,match_status,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[id,paymentLink||null,refundLink||null,externalReference||null,entryType,expected,actualAmount,currency,match,actorId]);
    await client.query(`UPDATE payment_reconciliations SET status='IN_PROGRESS',expected_amount=expected_amount+COALESCE($2::numeric,0),actual_amount=actual_amount+$3,
      matched_amount=matched_amount+CASE WHEN $4::text='MATCHED' THEN $3 ELSE 0 END WHERE id=$1`,[id,expected,actualAmount,match]);
    await client.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'PAYMENT_RECONCILIATION_ITEM_RECORDED',$2::jsonb)",[actorId,JSON.stringify({reconciliationId:id,itemId:item.rows[0].id,matchStatus:match})]);
    return item.rows[0];
  }));
}
async function completeReconciliation({id,actorId,reason,idempotencyKey}) {
  return tx(async client=>idempotent(client,actorId,`rec-done:${id}`,idempotencyKey,{id,reason},async()=>{
    const session=await client.query("SELECT * FROM payment_reconciliations WHERE id=$1 FOR UPDATE",[id]);
    if(!session.rows[0])fail("Reconciliation not found",404);
    if(session.rows[0].status==="COMPLETED")fail("Reconciliation is already completed",409);
    const unresolved=await client.query("SELECT COUNT(*)::int AS count FROM payment_reconciliation_items WHERE reconciliation_id=$1 AND match_status NOT IN ('MATCHED','RESOLVED')",[id]);
    if(Number(unresolved.rows[0].count))fail("Resolve every discrepancy and unmatched item before completing",409);
    const result=await client.query("UPDATE payment_reconciliations SET status='COMPLETED',completed_by=$2,completed_at=NOW(),notes=CONCAT_WS(E'\\n',notes,$3::text) WHERE id=$1 RETURNING *",[id,actorId,reason]);
    await client.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'PAYMENT_RECONCILIATION_COMPLETED',$2::jsonb)",[actorId,JSON.stringify({reconciliationId:id,reason})]);
    return result.rows[0];
  }));
}
async function resolveReconciliationItem({id,itemId,actorId,note,idempotencyKey}) {
  return tx(async client=>idempotent(client,actorId,`rec-resolve:${id}`,idempotencyKey,{id,itemId,note},async()=>{
    const session=await client.query("SELECT status FROM payment_reconciliations WHERE id=$1 FOR UPDATE",[id]);
    if(!session.rowCount)fail("Reconciliation not found",404);
    if(session.rows[0].status==="COMPLETED")fail("Completed reconciliations are immutable",409);
    const result=await client.query("UPDATE payment_reconciliation_items SET match_status='RESOLVED',resolution_note=$3,resolved_by=$4,resolved_at=NOW() WHERE id=$1 AND reconciliation_id=$2 AND match_status IN ('DISCREPANCY','UNMATCHED','DUPLICATE') RETURNING *",[itemId,id,note,actorId]);
    if(!result.rowCount)fail("Reconciliation item cannot be resolved",409);
    await client.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'PAYMENT_RECONCILIATION_ITEM_RESOLVED',$2::jsonb)",[actorId,JSON.stringify({reconciliationId:id,itemId,note})]);
    return result.rows[0];
  }));
}

async function customerPayments(orderId,userId){const result=await pool.query(`SELECT p.id,p.payment_reference,p.order_id,p.payment_method,p.amount::text,p.currency,p.transaction_status,p.verification_status,p.paid_at,p.created_at,p.external_reference,
 o.order_number,o.order_status,o.payment_status AS order_payment_status,o.total_amount::text AS order_total,
 COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0)::numeric(12,2)::text AS verified_amount,
 GREATEST(o.total_amount-COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),0),0)::numeric(12,2)::text AS remaining_amount,
 (SELECT a.submission_deadline FROM payment_attempts a WHERE a.payment_id=p.id ORDER BY a.attempt_number DESC LIMIT 1) AS submission_deadline,
 COALESCE((SELECT a.submission_deadline<NOW() FROM payment_attempts a WHERE a.payment_id=p.id ORDER BY a.attempt_number DESC LIMIT 1),FALSE) AS submission_expired,
 (SELECT a.destination_snapshot FROM payment_attempts a WHERE a.payment_id=p.id ORDER BY a.attempt_number DESC LIMIT 1) AS destination_snapshot,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'attemptNumber',a.attempt_number,'status',a.status,'requestedAmount',a.requested_amount::text,'receivedAmount',a.received_amount::text,'currency',a.currency,'externalReference',a.external_reference,'submissionDeadline',a.submission_deadline,'createdAt',a.created_at) ORDER BY a.attempt_number DESC) FROM payment_attempts a WHERE a.payment_id=p.id),'[]'::jsonb) AS attempts,
 (SELECT jsonb_build_object('id',v.id,'reference',v.submitted_reference,'reportedAmount',v.submitted_amount::text,'currency',v.currency,'status',v.status,'reviewReason',v.review_reason,'paidAt',v.submitted_paid_at,'createdAt',v.created_at,'reviewedAt',v.reviewed_at) FROM payment_verifications v WHERE v.payment_id=p.id ORDER BY v.created_at DESC LIMIT 1) AS latest_verification
 FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.order_id=$1 AND o.user_id=$2 ORDER BY p.created_at DESC`,[orderId,userId]);return result.rows;}
async function verificationEvidence(id,userId=null){const args=[id];const own=userId?`AND o.user_id=$2`:"";if(userId)args.push(userId);const q=await pool.query(`SELECT v.evidence_reference FROM payment_verifications v JOIN payments p ON p.id=v.payment_id JOIN orders o ON o.id=p.order_id WHERE v.id=$1 ${own}`,[...args]);return q.rows[0]?.evidence_reference||null;}
async function customerPaymentQrKey(paymentId,userId){const q=await pool.query(`SELECT a.destination_snapshot->>'qrImageKey' AS qr_image_key FROM payment_attempts a JOIN payments p ON p.id=a.payment_id JOIN orders o ON o.id=p.order_id WHERE p.id=$1 AND o.user_id=$2 ORDER BY a.attempt_number DESC LIMIT 1`,[paymentId,userId]);return q.rows[0]?.qr_image_key||null;}
async function receipt(id,userId=null){const values=[id];const ownership=userId?"AND o.user_id=$2":"";if(userId)values.push(userId);const r=await pool.query(`SELECT p.id,p.payment_reference,p.amount::text,p.currency,p.payment_method,p.status,p.transaction_status,p.paid_at,p.created_at,p.external_reference,o.id AS order_id,o.order_number,o.total_amount::text AS order_total,COALESCE((SELECT SUM(a.received_amount) FROM payment_attempts a WHERE a.payment_id=p.id AND a.status='SUCCEEDED'),p.amount)::numeric(12,2)::text AS verified_amount,CONCAT_WS(' ',u.first_name,u.last_name) AS customer_name,u.email,u.phone FROM payments p JOIN orders o ON o.id=p.order_id JOIN users u ON u.id=o.user_id WHERE p.id=$1 ${ownership}`,[...values]);if(!r.rows[0])return null;if(r.rows[0].transaction_status!=="SUCCEEDED")fail("A receipt is available only for a verified successful payment",409);return r.rows[0];}

module.exports={stats,listTransactions,findPayment,verificationQueue,submitVerification,reviewVerification,listRefunds,getRefund,createRefund,transitionRefund,listMethods,updateMethod,listReconciliations,getReconciliation,createReconciliation,addReconciliationItem,completeReconciliation,resolveReconciliationItem,customerPayments,verificationEvidence,customerPaymentQrKey,receipt};
