const crypto = require("node:crypto");
const { randomUUID } = require("node:crypto");
const pool = require("../config/database");
const orderOperations = require("./admin-order-operations.repository");

function fail(message, statusCode = 409) { throw Object.assign(new Error(message), { statusCode }); }
function cents(value) { const match=String(value).match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/); if(!match)fail("Money amount must use at most two decimal places",400); const amount=BigInt(match[2])*100n+BigInt((match[3]||"").padEnd(2,"0")); return match[1]? -amount:amount; }
function addDateRange(where,values,column,fromDate,toDate){
  if(fromDate){values.push(fromDate);where.push(`${column} >= $${values.length}::date`);}
  if(toDate){values.push(toDate);where.push(`${column} < ($${values.length}::date + INTERVAL '1 day')`);}
}
function hash(value) { return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function shipmentNumber() {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `SHP-${day}-${randomUUID().slice(0, 8).toUpperCase()}`;
}
function settlementNumber() { return `COD-${new Date().toISOString().slice(0,10).replaceAll("-","")}-${randomUUID().slice(0,8).toUpperCase()}`; }

async function transaction(work) {
  const client = await pool.connect();
  try { await client.query("BEGIN"); const value = await work(client); await client.query("COMMIT"); return value; }
  catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

async function idempotent(client, { actorId, operation, key, payload }, work) {
  if (!key || !/^[0-9a-f-]{36}$/i.test(key)) fail("A UUID Idempotency-Key header is required", 400);
  const requestFingerprint = hash(payload);
  const claim = await client.query(`INSERT INTO fulfillment_idempotency(actor_user_id,operation,idempotency_key,request_fingerprint)
    VALUES($1,$2,$3,$4) ON CONFLICT(actor_user_id,operation,idempotency_key) DO NOTHING RETURNING id`, [actorId,operation,key,requestFingerprint]);
  if (!claim.rowCount) {
    const prior = await client.query(`SELECT request_fingerprint,result_json FROM fulfillment_idempotency
      WHERE actor_user_id=$1 AND operation=$2 AND idempotency_key=$3 FOR UPDATE`, [actorId,operation,key]);
    if (prior.rows[0]?.request_fingerprint !== requestFingerprint) fail("Idempotency key was used with a different request", 409);
    if (!prior.rows[0]?.result_json) fail("The operation is still being processed", 409);
    return { ...prior.rows[0].result_json, replayed: true };
  }
  const result = await work();
  await client.query(`UPDATE fulfillment_idempotency SET result_json=$4::jsonb
    WHERE actor_user_id=$1 AND operation=$2 AND idempotency_key=$3`, [actorId,operation,key,JSON.stringify(result)]);
  await client.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,$2,$3::jsonb)",
    [actorId,`FULFILLMENT_${operation.toUpperCase()}`.slice(0,80),JSON.stringify({operation,requestFingerprint})]);
  return { ...result, replayed: false };
}

async function getOrder(client, orderId, lock = false) {
  const result = await client.query(`SELECT o.*, p.payment_method FROM orders o LEFT JOIN LATERAL
    (SELECT payment_method FROM payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1) p ON TRUE
    WHERE o.id=$1${lock ? " FOR UPDATE OF o" : ""}`, [orderId]);
  if (!result.rows[0]) fail("Order not found", 404);
  return result.rows[0];
}

async function ensureFulfillment(client, order, actorId) {
  if (!(["CONFIRMED", "PROCESSING"].includes(order.lifecycle_status) && ["UNFULFILLED", "PREPARING"].includes(order.fulfillment_status))) fail("Only confirmed orders awaiting picking can enter fulfillment", 409);
  const reservations = await client.query(`SELECT oi.id,oi.product_variant_id,oi.quantity,oi.sku,oi.product_name,oi.variant_description,
    COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.order_item_id=oi.id AND r.status='ACTIVE'),0)::int AS reserved
    FROM order_items oi WHERE oi.order_id=$1 ORDER BY oi.product_variant_id,oi.id FOR UPDATE`, [order.id]);
  if (!reservations.rowCount || reservations.rows.some((item) => !item.product_variant_id || Number(item.reserved) !== Number(item.quantity))) fail("Order reservations are missing or do not match the ordered quantities", 409);
  let created = await client.query("SELECT * FROM fulfillments WHERE order_id=$1 FOR UPDATE", [order.id]);
  let fulfillment = created.rows[0];
  if (!fulfillment) {
    created = await client.query(`INSERT INTO fulfillments(order_id,status,assigned_warehouse_user_id)
      VALUES($1,'AWAITING_PICKING',$2) ON CONFLICT(order_id) DO UPDATE SET order_id=EXCLUDED.order_id RETURNING *`, [order.id,actorId]);
    fulfillment = created.rows[0];
    await client.query(`INSERT INTO fulfillment_items(fulfillment_id,order_item_id,product_variant_id,sku_snapshot,
      product_name_snapshot,variant_snapshot,ordered_quantity)
      SELECT $1,id,product_variant_id,sku,product_name,variant_description,quantity FROM order_items WHERE order_id=$2
      ON CONFLICT(order_item_id) DO NOTHING`,[fulfillment.id,order.id]);
    await client.query(`INSERT INTO fulfillment_events(fulfillment_id,action,to_status,reason,actor_user_id)
      VALUES($1,'CREATED','AWAITING_PICKING','Fulfillment opened for confirmed order',$2)`, [fulfillment.id,actorId]);
  }
  return fulfillment;
}

async function listQueue({ status, search, page = 1, limit = 20, sort = "oldest",fromDate,toDate }) {
  const values = [];
  const where = ["o.lifecycle_status IN ('CONFIRMED','PROCESSING')", "o.fulfillment_status IN ('UNFULFILLED','PREPARING')"];
  if (status) { values.push(status); where.push(`COALESCE(f.status,'AWAITING_PICKING')=$${values.length}`); }
  if (search) { values.push(`%${search}%`); where.push(`(o.order_number ILIKE $${values.length} OR u.email ILIKE $${values.length} OR (u.first_name||' '||u.last_name) ILIKE $${values.length})`); }
  addDateRange(where,values,"o.created_at",fromDate,toDate);
  const orderBy = sort === "newest" ? "o.created_at DESC" : sort === "oldest" ? "o.created_at ASC" : "o.order_number ASC";
  values.push(limit, (page - 1) * limit);
  const result = await pool.query(`SELECT o.id AS order_id,o.order_number,o.created_at,o.lifecycle_status,o.fulfillment_status,
    CONCAT_WS(' ',u.first_name,u.last_name) AS customer_name,u.phone AS customer_phone,
    f.id AS fulfillment_id,COALESCE(f.status,'AWAITING_PICKING') AS picking_status,
    COUNT(oi.id)::int AS item_count,COALESCE(SUM(oi.quantity),0)::int AS total_quantity,
    COALESCE(jsonb_agg(jsonb_build_object('orderItemId',oi.id,'productName',oi.product_name,'sku',oi.sku,
      'variant',oi.variant_description,'orderedQuantity',oi.quantity,'reservedQuantity',COALESCE(r.reserved,0),
      'pickedQuantity',COALESCE(fi.picked_quantity,0),'fulfillmentItemId',fi.id,'warehouseLocation',fi.warehouse_location,
      'inspectionStatus',COALESCE(fi.inspection_status,'PENDING')) ORDER BY oi.product_name) FILTER(WHERE oi.id IS NOT NULL),'[]'::jsonb) AS items,
    COUNT(*) OVER()::int AS total_count
    FROM orders o JOIN users u ON u.id=o.user_id JOIN order_items oi ON oi.order_id=o.id
    LEFT JOIN fulfillments f ON f.order_id=o.id LEFT JOIN fulfillment_items fi ON fi.order_item_id=oi.id
    LEFT JOIN LATERAL (SELECT SUM(reserved_quantity)::int AS reserved FROM inventory_reservations WHERE order_item_id=oi.id AND status='ACTIVE') r ON TRUE
    WHERE ${where.join(" AND ")} GROUP BY o.id,u.id,f.id ORDER BY ${orderBy} LIMIT $${values.length-1} OFFSET $${values.length}`, values);
  return { rows: result.rows, total: result.rows[0]?.total_count || 0 };
}

async function fulfillmentDetail(client, id) {
  const result = await client.query(`SELECT f.*,o.order_number,o.lifecycle_status,o.fulfillment_status AS order_fulfillment_status,
    o.payment_status,o.total_amount,o.shipping_address_snapshot,
    CONCAT_WS(' ',u.first_name,u.last_name) AS customer_name,u.email AS customer_email,u.phone AS customer_phone
    FROM fulfillments f JOIN orders o ON o.id=f.order_id JOIN users u ON u.id=o.user_id WHERE f.id=$1`, [id]);
  if (!result.rows[0]) fail("Fulfillment not found", 404);
  const items = await client.query(`SELECT fi.*, COALESCE(r.reserved_quantity,0)::int AS reserved_quantity
    FROM fulfillment_items fi LEFT JOIN LATERAL (SELECT SUM(reserved_quantity)::int AS reserved_quantity FROM inventory_reservations
      WHERE order_item_id=fi.order_item_id AND status='ACTIVE') r ON TRUE WHERE fi.fulfillment_id=$1 ORDER BY fi.created_at`, [id]);
  return { ...result.rows[0], items: items.rows };
}

async function startPicking(orderId, actorId, key) {
  return transaction(async (client) => idempotent(client,{actorId,operation:`picking-start:${orderId}`,key,payload:{orderId}},async()=>{
    const order=await getOrder(client,orderId,true);
    const f=await ensureFulfillment(client,order,actorId);
    if (f.status !== "AWAITING_PICKING") fail("Fulfillment is not waiting for picking");
    const current=await client.query("SELECT * FROM fulfillments WHERE id=$1 FOR UPDATE",[f.id]);
    const action=await orderOperations.applyActionInTransaction(client,{orderId,action:"process",actorId,idempotencyKey:randomUUID(),body:{reason:"Warehouse picking started"}});
    if (!action) fail("Order not found",404);
    await client.query("UPDATE fulfillments SET status='PICKING',picking_started_at=NOW(),assigned_warehouse_user_id=$2,updated_at=NOW() WHERE id=$1",[f.id,actorId]);
    await client.query("INSERT INTO fulfillment_events(fulfillment_id,action,from_status,to_status,actor_user_id) VALUES($1,'START_PICKING',$2,'PICKING',$3)",[f.id,current.rows[0].status,actorId]);
    return {fulfillment:await fulfillmentDetail(client,f.id)};
  }));
}

async function updatePickItem({ fulfillmentId,itemId,actorId,pickedQuantity,warehouseLocation,inspectionStatus,productCondition,inspectionNotes }) {
  return transaction(async(client)=>{
    const f=await client.query("SELECT * FROM fulfillments WHERE id=$1 FOR UPDATE",[fulfillmentId]);
    if(!f.rows[0]) fail("Fulfillment not found",404);
    if(!["PICKING","INVESTIGATION"].includes(f.rows[0].status)) fail("Items can only be updated while picking or resolving a flagged inspection");
    const item=await client.query(`SELECT fi.*,(SELECT COALESCE(SUM(r.reserved_quantity),0)::int FROM inventory_reservations r
      WHERE r.order_item_id=fi.order_item_id AND r.status='ACTIVE') AS reserved_quantity
      FROM fulfillment_items fi WHERE fi.id=$1 AND fi.fulfillment_id=$2 FOR UPDATE OF fi`,[itemId,fulfillmentId]);
    if(!item.rows[0]) fail("Fulfillment item not found",404);
    const qty=pickedQuantity ?? Number(item.rows[0].picked_quantity);
    if(qty>Number(item.rows[0].reserved_quantity ?? item.rows[0].ordered_quantity)) fail("Picked quantity cannot exceed the active reservation",400);
    if(qty>Number(item.rows[0].ordered_quantity)) fail("Picked quantity cannot exceed ordered quantity",400);
    const updated=await client.query(`UPDATE fulfillment_items SET picked_quantity=$2,warehouse_location=COALESCE($3,warehouse_location),
      inspection_status=COALESCE($4,inspection_status),product_condition=COALESCE($5,product_condition),
      inspection_notes=COALESCE($6,inspection_notes),inspected_by=CASE WHEN $4 IS NULL THEN inspected_by ELSE $7 END,
      inspected_at=CASE WHEN $4 IS NULL THEN inspected_at ELSE NOW() END,updated_at=NOW() WHERE id=$1 RETURNING *`,
    [itemId,qty,warehouseLocation||null,inspectionStatus||null,productCondition||null,inspectionNotes||null,actorId]);
    await client.query(`INSERT INTO fulfillment_events(fulfillment_id,fulfillment_item_id,action,quantity,reason,actor_user_id)
      VALUES($1,$2,'PICK_ITEM',$3,$4,$5)`,[fulfillmentId,itemId,qty,inspectionNotes||null,actorId]);
    const failed=await client.query("SELECT 1 FROM fulfillment_items WHERE fulfillment_id=$1 AND inspection_status='FAILED' LIMIT 1",[fulfillmentId]);
    const nextStatus=failed.rowCount?"INVESTIGATION":"PICKING";
    if(nextStatus!==f.rows[0].status) await client.query("UPDATE fulfillments SET status=$2,updated_at=NOW() WHERE id=$1",[fulfillmentId,nextStatus]);
    return {item:updated.rows[0]};
  });
}

async function completePicking(id,actorId,key) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`picking-complete:${id}`,key,payload:{id}},async()=>{
    const f=await client.query("SELECT * FROM fulfillments WHERE id=$1 FOR UPDATE",[id]);
    if(!f.rows[0]) fail("Fulfillment not found",404);
    if(f.rows[0].status!=="PICKING") fail("Fulfillment is not being picked");
    const items=await client.query("SELECT * FROM fulfillment_items WHERE fulfillment_id=$1 ORDER BY product_variant_id FOR UPDATE",[id]);
    if(!items.rowCount||items.rows.some((item)=>Number(item.picked_quantity)!==Number(item.ordered_quantity)||item.inspection_status!=="PASSED")) fail("Every item must be fully picked and pass inspection before picking can complete");
    await client.query("UPDATE fulfillments SET status='PICKED',picked_at=NOW(),updated_at=NOW() WHERE id=$1",[id]);
    await client.query("INSERT INTO fulfillment_events(fulfillment_id,action,from_status,to_status,actor_user_id) VALUES($1,'COMPLETE_PICKING','PICKING','PICKED',$2)",[id,actorId]);
    return {fulfillment:await fulfillmentDetail(client,id)};
  }));
}

async function pack(id,actorId,key,{packageCount=1,packageWeightKg,notes}={}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`pack:${id}`,key,payload:{id,packageCount,packageWeightKg:packageWeightKg??null,notes:notes||null}},async()=>{
    const f=await client.query("SELECT * FROM fulfillments WHERE id=$1 FOR UPDATE",[id]);
    if(!f.rows[0]) fail("Fulfillment not found",404);
    if(f.rows[0].status!=="PICKED") fail("Only fully picked and inspected fulfillment can be packed");
    const items=await client.query("SELECT * FROM fulfillment_items WHERE fulfillment_id=$1",[id]);
    if(!items.rowCount||items.rows.some((item)=>Number(item.picked_quantity)!==Number(item.ordered_quantity)||item.inspection_status!=="PASSED")) fail("Packing requires complete picked quantities and passed inspection");
    const order=await getOrder(client,f.rows[0].order_id,true);
    await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"pack",actorId,idempotencyKey:randomUUID(),body:{reason:"Warehouse packing completed"}});
    await client.query(`UPDATE fulfillments SET status='PACKED',package_count=$2,package_weight_kg=$3,packing_notes=$4,packed_at=NOW(),updated_at=NOW() WHERE id=$1`,[id,packageCount,packageWeightKg??null,notes||null]);
    await client.query("INSERT INTO fulfillment_events(fulfillment_id,action,from_status,to_status,reason,actor_user_id) VALUES($1,'PACK','PICKED','PACKED',$2,$3)",[id,notes||null,actorId]);
    return {fulfillment:await fulfillmentDetail(client,id)};
  }));
}

async function createShipment({fulfillmentId,actorId,key,deliveryMethod,deliveryProvider,trackingNumber,deliveryInstructions,estimatedDeliveryAt}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-create:${fulfillmentId}`,key,payload:{fulfillmentId,deliveryMethod,deliveryProvider,trackingNumber,deliveryInstructions,estimatedDeliveryAt}},async()=>{
    const f=await client.query("SELECT f.*,o.order_number,o.shipping_address_snapshot,o.shipping_fee,o.total_amount,o.payment_status,p.payment_method FROM fulfillments f JOIN orders o ON o.id=f.order_id LEFT JOIN LATERAL(SELECT payment_method FROM payments WHERE order_id=o.id ORDER BY created_at DESC LIMIT 1)p ON TRUE WHERE f.id=$1 FOR UPDATE OF f,o",[fulfillmentId]);
    if(!f.rows[0]) fail("Fulfillment not found",404);
    if(f.rows[0].status!=="PACKED") fail("Shipment can only be created from a packed fulfillment");
    const exists=await client.query("SELECT id FROM shipments WHERE fulfillment_id=$1",[fulfillmentId]);
    if(exists.rowCount) fail("A shipment already exists for this fulfillment");
    const items=await client.query("SELECT * FROM fulfillment_items WHERE fulfillment_id=$1 ORDER BY order_item_id FOR UPDATE",[fulfillmentId]);
    if(!items.rowCount||items.rows.some((i)=>i.picked_quantity!==i.ordered_quantity||i.inspection_status!=="PASSED"))fail("Fulfillment items are incomplete");
    const number=shipmentNumber();
    const shipment=await client.query(`INSERT INTO shipments(shipment_number,fulfillment_id,order_id,status,delivery_method,delivery_provider,tracking_number,
      recipient_snapshot,delivery_instructions,shipping_fee,cod_amount,package_count,package_weight_kg,estimated_delivery_at,created_by)
      VALUES($1,$2,$3,'PACKED',$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [number,fulfillmentId,f.rows[0].order_id,deliveryMethod||"STANDARD",deliveryProvider||null,trackingNumber||null,f.rows[0].shipping_address_snapshot,
      deliveryInstructions||null,f.rows[0].shipping_fee,f.rows[0].payment_method==="CASH_ON_DELIVERY"&&f.rows[0].payment_status!=="PAID"?f.rows[0].total_amount:0,
      f.rows[0].package_count||1,f.rows[0].package_weight_kg,estimatedDeliveryAt||null,actorId]);
    await client.query(`INSERT INTO shipment_items(shipment_id,fulfillment_item_id,order_item_id,sku_snapshot,product_name_snapshot,variant_snapshot,quantity)
      SELECT $1,id,order_item_id,sku_snapshot,product_name_snapshot,variant_snapshot,ordered_quantity
      FROM fulfillment_items WHERE fulfillment_id=$2 ORDER BY order_item_id`,[shipment.rows[0].id,fulfillmentId]);
    if(Number(shipment.rows[0].cod_amount)>0) await client.query(`INSERT INTO cod_collections(shipment_id,order_id,payment_id,expected_amount)
      SELECT $1,$2,p.id,$3 FROM payments p WHERE p.order_id=$2 AND p.payment_method='CASH_ON_DELIVERY' ORDER BY p.created_at DESC LIMIT 1`,[shipment.rows[0].id,f.rows[0].order_id,shipment.rows[0].cod_amount]);
    await client.query("UPDATE fulfillments SET status='PACKED',updated_at=NOW() WHERE id=$1",[fulfillmentId]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,to_status,action,actor_user_id) VALUES($1,'PACKED','SHIPMENT_CREATED',$2)",[shipment.rows[0].id,actorId]);
    return {shipment:shipment.rows[0]};
  }));
}

async function assignDriver({shipmentId,driverId,actorId,key,reason,instructions,estimatedDeliveryAt}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-assign:${shipmentId}`,key,payload:{shipmentId,driverId,reason:reason||null,instructions:instructions||null,estimatedDeliveryAt:estimatedDeliveryAt||null}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]); if(!s.rows[0])fail("Shipment not found",404);
    if(!["PACKED","ASSIGNED","DELIVERY_FAILED"].includes(s.rows[0].status))fail("Only packed or failed shipments can be assigned or reassigned");
    const d=await client.query("SELECT * FROM delivery_driver_profiles WHERE id=$1 FOR UPDATE",[driverId]); if(!d.rows[0])fail("Driver profile not found",404);
    if(d.rows[0].status!=="ACTIVE")fail("Inactive drivers cannot receive new assignments",409);
    const old=await client.query("SELECT * FROM delivery_assignments WHERE shipment_id=$1 AND assignment_status='ACTIVE' FOR UPDATE",[shipmentId]);
    if(old.rows[0]?.driver_profile_id===driverId)fail("Shipment is already assigned to this driver");
    if(old.rows[0]&&!reason?.trim())fail("A reason is required when reassigning a shipment",400);
    if(old.rows[0])await client.query("UPDATE delivery_assignments SET assignment_status='REASSIGNED',ended_at=NOW(),reassignment_reason=$2 WHERE id=$1",[old.rows[0].id,reason]);
    await client.query(`INSERT INTO delivery_assignments(shipment_id,driver_profile_id,delivery_instructions,estimated_delivery_at,assigned_by,reassignment_reason)
      VALUES($1,$2,$3,$4,$5,$6)`,[shipmentId,driverId,instructions||null,estimatedDeliveryAt||null,actorId,old.rows[0]?reason||null:null]);
    let nextStatus="ASSIGNED";
    if(s.rows[0].status==="DELIVERY_FAILED"){
      const order=await getOrder(client,s.rows[0].order_id,true);
      await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"retry-delivery",actorId,idempotencyKey:randomUUID(),body:{reason:reason||"Shipment reassigned after failed delivery"}});
      nextStatus="SHIPPED";
    }
    await client.query("UPDATE shipments SET driver_profile_id=$2,status=$5,delivery_instructions=COALESCE($3,delivery_instructions),estimated_delivery_at=COALESCE($4,estimated_delivery_at),updated_at=NOW() WHERE id=$1",[shipmentId,driverId,instructions||null,estimatedDeliveryAt||null,nextStatus]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,reason,actor_user_id) VALUES($1,$2,$3,$4,$5,$6)",[shipmentId,s.rows[0].status,nextStatus,old.rows[0]?'REASSIGN':'ASSIGN',reason||null,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function shipmentDetail(client,id) {
  const s=await client.query(`SELECT s.*,o.order_number,o.payment_status,o.order_status,o.lifecycle_status,o.fulfillment_status AS order_fulfillment_status,
    CONCAT_WS(' ',u.first_name,u.last_name) AS customer_name,u.email AS customer_email,d.display_name AS driver_name,d.phone AS driver_phone,d.driver_reference
    FROM shipments s JOIN orders o ON o.id=s.order_id JOIN users u ON u.id=o.user_id LEFT JOIN delivery_driver_profiles d ON d.id=s.driver_profile_id WHERE s.id=$1`,[id]);
  if(!s.rows[0])fail("Shipment not found",404);
  const items=await client.query("SELECT * FROM shipment_items WHERE shipment_id=$1 ORDER BY product_name_snapshot",[id]);
  const history=await client.query("SELECT h.*,CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name FROM shipment_status_history h LEFT JOIN users u ON u.id=h.actor_user_id WHERE h.shipment_id=$1 ORDER BY h.created_at,h.id",[id]);
  const attempts=await client.query("SELECT a.*,d.display_name AS driver_name FROM delivery_attempts a LEFT JOIN delivery_driver_profiles d ON d.id=a.driver_profile_id WHERE a.shipment_id=$1 ORDER BY a.attempt_number",[id]);
  const proof=await client.query("SELECT recipient_name,confirmation_code,delivery_notes,confirmed_at FROM delivery_proofs WHERE shipment_id=$1",[id]);
  const collection=await client.query("SELECT * FROM cod_collections WHERE shipment_id=$1",[id]);
  const assignments=await client.query("SELECT a.*,d.display_name AS driver_name,d.phone AS driver_phone FROM delivery_assignments a JOIN delivery_driver_profiles d ON d.id=a.driver_profile_id WHERE a.shipment_id=$1 ORDER BY a.assigned_at,a.id",[id]);
  return {...s.rows[0],items:items.rows,history:history.rows,attempts:attempts.rows,assignments:assignments.rows,proof:proof.rows[0]||null,codCollection:collection.rows[0]||null};
}

async function listShipments({status,search,page=1,limit=20,sort="newest",driverId,fromDate,toDate}) {
  const vals=[];const where=[];
  if(status){vals.push(status);where.push(`s.status=$${vals.length}`);}
  if(driverId){vals.push(driverId);where.push(`s.driver_profile_id=$${vals.length}`);}
  if(search){vals.push(`%${search}%`);where.push(`(s.shipment_number ILIKE $${vals.length} OR s.tracking_number ILIKE $${vals.length} OR o.order_number ILIKE $${vals.length} OR u.email ILIKE $${vals.length})`);}
  addDateRange(where,vals,"s.created_at",fromDate,toDate);
  vals.push(limit,(page-1)*limit);
  const result=await pool.query(`SELECT s.id,s.shipment_number,s.status,s.tracking_number,s.delivery_provider,s.cod_amount,s.currency,s.created_at,s.estimated_delivery_at,
    o.id AS order_id,o.order_number,o.payment_status,CONCAT_WS(' ',u.first_name,u.last_name) AS customer_name,d.display_name AS driver_name,
    COUNT(*) OVER()::int AS total_count FROM shipments s JOIN orders o ON o.id=s.order_id JOIN users u ON u.id=o.user_id
    LEFT JOIN delivery_driver_profiles d ON d.id=s.driver_profile_id ${where.length?`WHERE ${where.join(" AND ")}`:""}
    ORDER BY s.created_at ${sort==="oldest"?"ASC":"DESC"},s.id LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
  return {rows:result.rows,total:result.rows[0]?.total_count||0};
}

async function dispatch({shipmentId,actorId,key,reason}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-dispatch:${shipmentId}`,key,payload:{shipmentId,reason:reason||null}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(s.rows[0].status!=="ASSIGNED"||(!s.rows[0].driver_profile_id&&!s.rows[0].delivery_provider))fail("Shipment requires a valid delivery assignment before dispatch");
    const order=await getOrder(client,s.rows[0].order_id,true);
    const shipped=await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"ship",actorId,idempotencyKey:randomUUID(),body:{reason:reason||"Shipment dispatched"},source:"shipment"});
    if(!shipped)fail("Order not found",404);
    await client.query("UPDATE shipments SET status='SHIPPED',dispatched_at=NOW(),updated_at=NOW() WHERE id=$1",[shipmentId]);
    await client.query("UPDATE fulfillments SET status='DISPATCHED',updated_at=NOW() WHERE id=$1",[s.rows[0].fulfillment_id]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,reason,actor_user_id) VALUES($1,'ASSIGNED','SHIPPED','DISPATCH',$2,$3)",[shipmentId,reason||null,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function setOutForDelivery({shipmentId,actorId,key}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-out:${shipmentId}`,key,payload:{shipmentId}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(s.rows[0].status!=="SHIPPED")fail("Only dispatched shipments can go out for delivery");
    await client.query("UPDATE shipments SET status='OUT_FOR_DELIVERY',updated_at=NOW() WHERE id=$1",[shipmentId]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,actor_user_id) VALUES($1,'SHIPPED','OUT_FOR_DELIVERY','OUT_FOR_DELIVERY',$2)",[shipmentId,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function recordDelivery({shipmentId,actorId,key,recipientName,confirmationCode,notes}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-deliver:${shipmentId}`,key,payload:{shipmentId,recipientName,confirmationCode:confirmationCode||null,notes:notes||null}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(s.rows[0].status!=="OUT_FOR_DELIVERY")fail("Only out-for-delivery shipments can be marked delivered");
    const order=await getOrder(client,s.rows[0].order_id,true);
    await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"deliver",actorId,idempotencyKey:randomUUID(),body:{reason:"Proof of delivery recorded"}});
    await client.query("INSERT INTO delivery_proofs(shipment_id,recipient_name,confirmation_code,delivery_notes,confirmed_by) VALUES($1,$2,$3,$4,$5)",[shipmentId,recipientName,confirmationCode||null,notes||null,actorId]);
    const attempts=await client.query("SELECT COALESCE(MAX(attempt_number),0)::int+1 AS next FROM delivery_attempts WHERE shipment_id=$1",[shipmentId]);
    await client.query("INSERT INTO delivery_attempts(shipment_id,attempt_number,driver_profile_id,result,driver_notes,recorded_by) VALUES($1,$2,$3,'DELIVERED',$4,$5)",[shipmentId,attempts.rows[0].next,s.rows[0].driver_profile_id,notes||null,actorId]);
    await client.query("UPDATE delivery_assignments SET assignment_status='COMPLETED',ended_at=NOW() WHERE shipment_id=$1 AND assignment_status='ACTIVE'",[shipmentId]);
    await client.query("UPDATE shipments SET status='DELIVERED',delivered_at=NOW(),updated_at=NOW() WHERE id=$1",[shipmentId]);
    await client.query("UPDATE fulfillments SET status='COMPLETED',updated_at=NOW() WHERE id=$1",[s.rows[0].fulfillment_id]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,actor_user_id) VALUES($1,'OUT_FOR_DELIVERY','DELIVERED','DELIVER',$2)",[shipmentId,actorId]);
    // Issue warranty records from the immutable checkout-time policy snapshot.
    // This stays inside the delivery transaction and the order_item unique key
    // makes retries safe without inventing device serial numbers.
    const warrantyItems = await client.query(`SELECT oi.id,oi.product_id,oi.product_variant_id,oi.sku,oi.product_name,
      oi.warranty_policy_snapshot FROM order_items oi WHERE oi.order_id=$1 AND oi.warranty_policy_snapshot IS NOT NULL
      ORDER BY oi.id FOR UPDATE`,[order.id]);
    for (const item of warrantyItems.rows) {
      const policy = item.warranty_policy_snapshot;
      const startAt = policy.startPolicy === "PURCHASE" ? order.created_at : new Date();
      const expiry = new Date(new Date(startAt).getTime() + Number(policy.durationDays) * 86400000);
      const ref = `WAR-${new Date().getUTCFullYear()}-${String((await client.query("SELECT nextval('warranty_reference_seq') AS n")).rows[0].n).padStart(6,"0")}`;
      await client.query(`INSERT INTO product_warranties(warranty_reference,customer_id,order_id,order_item_id,product_id,
        product_variant_id,sku_snapshot,product_snapshot,policy_id,policy_snapshot,starts_at,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12) ON CONFLICT(order_item_id) DO NOTHING`,
      [ref,order.user_id,order.id,item.id,item.product_id,item.product_variant_id,item.sku,item.product_name,
        policy.id,JSON.stringify(policy),startAt,expiry]);
    }
    const pay=await client.query("SELECT payment_status FROM orders WHERE id=$1",[order.id]);
    if(pay.rows[0].payment_status==='PAID') await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"complete",actorId,idempotencyKey:randomUUID(),body:{reason:"Delivered with verified payment"}});
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function failDelivery({shipmentId,actorId,key,failureReason,notes,nextAction,rescheduledAt}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-fail:${shipmentId}`,key,payload:{shipmentId,failureReason,notes:notes||null,nextAction,rescheduledAt:rescheduledAt||null}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(s.rows[0].status!=="OUT_FOR_DELIVERY")fail("Only out-for-delivery shipments can record an attempt failure");
    const order=await getOrder(client,s.rows[0].order_id,true);
    await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"delivery-failed",actorId,idempotencyKey:randomUUID(),body:{reason:failureReason}});
    const n=await client.query("SELECT COALESCE(MAX(attempt_number),0)::int+1 AS next FROM delivery_attempts WHERE shipment_id=$1",[shipmentId]);
    await client.query(`INSERT INTO delivery_attempts(shipment_id,attempt_number,driver_profile_id,result,failure_reason,driver_notes,next_action,rescheduled_at,recorded_by)
      VALUES($1,$2,$3,'FAILED',$4,$5,$6,$7,$8)`,[shipmentId,n.rows[0].next,s.rows[0].driver_profile_id,failureReason,notes||null,nextAction||null,rescheduledAt||null,actorId]);
    await client.query("UPDATE shipments SET status='DELIVERY_FAILED',updated_at=NOW() WHERE id=$1",[shipmentId]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,reason,actor_user_id) VALUES($1,'OUT_FOR_DELIVERY','DELIVERY_FAILED','FAIL_DELIVERY',$2,$3)",[shipmentId,failureReason,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function retryDelivery({shipmentId,actorId,key,rescheduledAt,reason}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-retry:${shipmentId}`,key,payload:{shipmentId,rescheduledAt:rescheduledAt||null,reason}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(s.rows[0].status!=="DELIVERY_FAILED")fail("Only failed shipments can be scheduled for retry");
    const order=await getOrder(client,s.rows[0].order_id,true);
    await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"retry-delivery",actorId,idempotencyKey:randomUUID(),body:{reason}});
    await client.query("UPDATE shipments SET status='SHIPPED',estimated_delivery_at=$2,updated_at=NOW() WHERE id=$1",[shipmentId,rescheduledAt||null]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,reason,actor_user_id) VALUES($1,'DELIVERY_FAILED','SHIPPED','RETRY_DELIVERY',$2,$3)",[shipmentId,reason||null,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function requestWarehouseReturn({shipmentId,actorId,key,reason}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-return-request:${shipmentId}`,key,payload:{shipmentId,reason}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(s.rows[0].status!=="DELIVERY_FAILED")fail("Only failed shipments can be returned to warehouse");
    const order=await getOrder(client,s.rows[0].order_id,true);
    await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"return-to-warehouse-pending",actorId,idempotencyKey:randomUUID(),body:{reason}});
    await client.query("UPDATE shipments SET status='RETURN_TO_WAREHOUSE_PENDING',updated_at=NOW() WHERE id=$1",[shipmentId]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,reason,actor_user_id) VALUES($1,'DELIVERY_FAILED','RETURN_TO_WAREHOUSE_PENDING','RETURN_REQUEST',$2,$3)",[shipmentId,reason,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function confirmWarehouseReturn({shipmentId,actorId,key,items,reason}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-return-receive:${shipmentId}`,key,payload:{shipmentId,items,reason}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(s.rows[0].status!=="RETURN_TO_WAREHOUSE_PENDING")fail("Shipment must be pending warehouse return before receipt");
    const order=await getOrder(client,s.rows[0].order_id,true);
    const shipped=await client.query("SELECT order_item_id,quantity FROM shipment_items WHERE shipment_id=$1 ORDER BY order_item_id FOR UPDATE",[shipmentId]);
    if(items.length!==shipped.rowCount||items.some((item)=>!shipped.rows.some((line)=>line.order_item_id===item.orderItemId&&item.quantity===Number(line.quantity))))fail("Warehouse receipt must include the complete dispatched quantity for every shipment line",400);
    for(const item of items){
      const previously=await client.query("SELECT COALESCE(SUM(returned_quantity),0)::int AS quantity FROM inventory_returns WHERE order_id=$1 AND order_item_id=$2",[order.id,item.orderItemId]);
      if(Number(previously.rows[0].quantity)+item.quantity>Number(shipped.rows.find((line)=>line.order_item_id===item.orderItemId).quantity))fail("Warehouse receipt exceeds dispatched quantity",409);
    }
    const inventory=require("./inventory-operations.repository");
    const receipts=await inventory.receiveShipmentReturnInTransaction(client,{shipmentId,shipmentNumber:s.rows[0].shipment_number,orderId:order.id,items,receivedBy:actorId,reason});
    await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"returned-to-warehouse",actorId,idempotencyKey:randomUUID(),body:{reason}});
    await orderOperations.createRefundObligations(client,order,actorId,`Delivery returned to warehouse: ${reason}`);
    await client.query("UPDATE delivery_assignments SET assignment_status='COMPLETED',ended_at=NOW() WHERE shipment_id=$1 AND assignment_status='ACTIVE'",[shipmentId]);
    await client.query("UPDATE shipments SET status='RETURNED_TO_WAREHOUSE',updated_at=NOW() WHERE id=$1",[shipmentId]);
    await client.query("UPDATE fulfillments SET status='COMPLETED',updated_at=NOW() WHERE id=$1",[s.rows[0].fulfillment_id]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,reason,actor_user_id) VALUES($1,'RETURN_TO_WAREHOUSE_PENDING','RETURNED_TO_WAREHOUSE','WAREHOUSE_RECEIPT',$2,$3)",[shipmentId,reason,actorId]);
    await client.query("INSERT INTO fulfillment_events(fulfillment_id,action,from_status,to_status,reason,actor_user_id) VALUES($1,'WAREHOUSE_RECEIPT','DISPATCHED','COMPLETED',$2,$3)",[s.rows[0].fulfillment_id,reason,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId),inventoryReceipts:receipts};
  }));
}

async function cancelShipment({shipmentId,actorId,key,reason}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`shipment-cancel:${shipmentId}`,key,payload:{shipmentId,reason}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(!["PACKED","ASSIGNED"].includes(s.rows[0].status))fail("Dispatched shipments cannot be cancelled through normal cancellation");
    const order=await getOrder(client,s.rows[0].order_id,true);
    if(order.lifecycle_status==="PROCESSING") await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:"cancel",actorId,idempotencyKey:randomUUID(),body:{reason}});
    await client.query("UPDATE delivery_assignments SET assignment_status='CANCELLED',ended_at=NOW() WHERE shipment_id=$1 AND assignment_status='ACTIVE'",[shipmentId]);
    await client.query("UPDATE shipments SET status='CANCELLED',updated_at=NOW() WHERE id=$1",[shipmentId]);
    await client.query("UPDATE fulfillments SET status='CANCELLED',updated_at=NOW() WHERE id=$1",[s.rows[0].fulfillment_id]);
    await client.query("UPDATE cod_collections SET status='CANCELLED',updated_at=NOW() WHERE shipment_id=$1 AND status='NOT_COLLECTED'",[shipmentId]);
    await client.query("INSERT INTO shipment_status_history(shipment_id,from_status,to_status,action,reason,actor_user_id) VALUES($1,$2,'CANCELLED','CANCEL',$3,$4)",[shipmentId,s.rows[0].status,reason,actorId]);
    return {shipment:await shipmentDetail(client,shipmentId)};
  }));
}

async function createDriver(input,actorId) {
  return transaction(async(client)=>{
    const r=await client.query(`INSERT INTO delivery_driver_profiles(driver_reference,display_name,phone,provider_name,driver_type,user_id,created_by)
      VALUES($1,$2,$3,$4,$5,NULL,$6) RETURNING *`,[input.driverReference,input.displayName,input.phone,input.providerName||null,input.driverType||"INTERNAL",actorId]);
    await client.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'FULFILLMENT_DRIVER_CREATED',$2::jsonb)",[actorId,JSON.stringify({driverProfileId:r.rows[0].id,driverReference:r.rows[0].driver_reference})]);
    return r.rows[0];
  });
}
async function listDrivers({search,status,page=1,limit=20,fromDate,toDate,sort="newest"}) {
  const values=[];const where=[];
  if(search){values.push(`%${search}%`);where.push(`(d.display_name ILIKE $${values.length} OR d.driver_reference ILIKE $${values.length} OR d.phone ILIKE $${values.length} OR d.provider_name ILIKE $${values.length})`);}
  if(status){values.push(status);where.push(`d.status=$${values.length}`);}
  addDateRange(where,values,"d.created_at",fromDate,toDate);
  const orderBy=sort==="oldest"?"d.created_at ASC":sort==="name"?"d.display_name ASC":"d.created_at DESC";
  values.push(limit,(page-1)*limit);
  const r=await pool.query(`SELECT d.*,COUNT(*) FILTER(WHERE s.status NOT IN ('DELIVERED','RETURNED_TO_WAREHOUSE','CANCELLED'))::int AS active_deliveries,
    COUNT(*) FILTER(WHERE s.status='DELIVERED')::int AS completed_deliveries,
    COUNT(*) FILTER(WHERE s.status='DELIVERY_FAILED')::int AS failed_deliveries,
    COALESCE(SUM(c.collected_amount) FILTER(WHERE c.status='COLLECTED' AND NOT EXISTS(SELECT 1 FROM cod_settlement_items si WHERE si.cod_collection_id=c.id)),0)::numeric(12,2) AS outstanding_cod,
    COUNT(*) OVER()::int AS total_count FROM delivery_driver_profiles d LEFT JOIN shipments s ON s.driver_profile_id=d.id LEFT JOIN cod_collections c ON c.shipment_id=s.id
    ${where.length?`WHERE ${where.join(" AND ")}`:""} GROUP BY d.id ORDER BY ${orderBy},d.id LIMIT $${values.length-1} OFFSET $${values.length}`,values);
  return {rows:r.rows,total:r.rows[0]?.total_count||0};
}
async function getDriver(id) {
  const r=await pool.query("SELECT * FROM delivery_driver_profiles WHERE id=$1",[id]);if(!r.rows[0])fail("Driver profile not found",404);
  const [assignments,collections]=await Promise.all([
    pool.query(`SELECT a.*,s.shipment_number,s.status AS shipment_status,o.order_number FROM delivery_assignments a JOIN shipments s ON s.id=a.shipment_id JOIN orders o ON o.id=s.order_id WHERE a.driver_profile_id=$1 ORDER BY a.assigned_at DESC LIMIT 100`,[id]),
    pool.query("SELECT c.*,s.shipment_number FROM cod_collections c JOIN shipments s ON s.id=c.shipment_id WHERE c.collected_by_driver_id=$1 ORDER BY c.created_at DESC LIMIT 100",[id]),
  ]);
  return {...r.rows[0],assignments:assignments.rows,codCollections:collections.rows};
}
async function updateDriver(id,input,actorId) {
  return transaction(async(client)=>{
    const r=await client.query(`UPDATE delivery_driver_profiles SET display_name=COALESCE($2,display_name),phone=COALESCE($3,phone),
      provider_name=COALESCE($4,provider_name),driver_type=COALESCE($5,driver_type),updated_at=NOW() WHERE id=$1 RETURNING *`,
    [id,input.displayName||null,input.phone||null,input.providerName||null,input.driverType||null]);
    if(!r.rows[0])fail("Driver profile not found",404);
    await client.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'FULFILLMENT_DRIVER_UPDATED',$2::jsonb)",[actorId,JSON.stringify({driverProfileId:id,fields:Object.keys(input)})]);
    return r.rows[0];
  });
}
async function setDriverStatus(id,status,actorId) {
  return transaction(async(client)=>{
    const d=await client.query("SELECT * FROM delivery_driver_profiles WHERE id=$1 FOR UPDATE",[id]);if(!d.rows[0])fail("Driver profile not found",404);
    if(status==="INACTIVE"){
      const active=await client.query("SELECT 1 FROM delivery_assignments a JOIN shipments s ON s.id=a.shipment_id WHERE a.driver_profile_id=$1 AND a.assignment_status='ACTIVE' AND s.status NOT IN ('DELIVERED','RETURNED_TO_WAREHOUSE','CANCELLED') LIMIT 1",[id]);
      if(active.rowCount)fail("Reassign active shipments before deactivating this driver",409);
    }
    const r=await client.query("UPDATE delivery_driver_profiles SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *",[id,status]);
    await client.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'FULFILLMENT_DRIVER_STATUS_CHANGED',$2::jsonb)",[actorId,JSON.stringify({driverProfileId:id,status})]);return r.rows[0];
  });
}

async function collectCod({shipmentId,actorId,key,amount,reference,method,evidenceNote}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`cod-collect:${shipmentId}`,key,payload:{shipmentId,amount,reference,method,evidenceNote:evidenceNote||null}},async()=>{
    const s=await client.query("SELECT * FROM shipments WHERE id=$1 FOR UPDATE",[shipmentId]);if(!s.rows[0])fail("Shipment not found",404);
    if(!["OUT_FOR_DELIVERY","DELIVERED"].includes(s.rows[0].status))fail("COD can only be collected during or after delivery");
    const c=await client.query("SELECT * FROM cod_collections WHERE shipment_id=$1 FOR UPDATE",[shipmentId]);if(!c.rows[0])fail("This shipment has no COD obligation",409);
    if(c.rows[0].status!=="NOT_COLLECTED")fail("COD collection is already recorded");
    if(cents(amount)!==cents(c.rows[0].expected_amount))fail("Partial or excess COD collection is not supported; collect the exact outstanding amount",400);
    const payment=await client.query("SELECT * FROM payments WHERE order_id=$1 AND status='PENDING' ORDER BY created_at DESC LIMIT 1 FOR UPDATE",[s.rows[0].order_id]);
    if(!payment.rows[0]||payment.rows[0].payment_method!=="CASH_ON_DELIVERY")fail("No pending cash-on-delivery payment is available",409);
    if(cents(payment.rows[0].amount)!==cents(amount))fail("Collection does not match the authorized order payment",409);
    await client.query("UPDATE payments SET status='PAID',transaction_status='SUCCEEDED',verification_status='NOT_REQUIRED',external_reference=$2,verified_by=$3,verified_at=NOW(),paid_at=NOW(),updated_at=NOW() WHERE id=$1",[payment.rows[0].id,reference,actorId]);
    await client.query("UPDATE orders SET payment_status='PAID',updated_at=NOW() WHERE id=$1",[s.rows[0].order_id]);
    await client.query("INSERT INTO payment_audit_logs(payment_id,from_status,to_status,amount,reason,changed_by) VALUES($1,'PENDING','PAID',$2,$3,$4)",[payment.rows[0].id,amount,`COD collected: ${reference}`,actorId]);
    await client.query(`INSERT INTO payment_events(payment_id,event_type,from_status,to_status,amount,currency,actor_user_id,reason,transaction_reference,idempotency_key)
      VALUES($1,'COD_COLLECTED','PENDING','SUCCEEDED',$2,$3,$4,$5,$6,$7)`,[payment.rows[0].id,amount,c.rows[0].currency,actorId,evidenceNote||"Cash on delivery collected",reference,key]);
    await client.query("UPDATE payment_attempts SET status='SUCCEEDED',external_reference=$2,completed_at=NOW() WHERE payment_id=$1 AND status IN ('PENDING','VERIFYING')",[payment.rows[0].id,reference]);
    const updated=await client.query(`UPDATE cod_collections SET collected_amount=$2,status='COLLECTED',collection_reference=$3,
      collection_method=$4,collected_by_driver_id=$5,collected_at=NOW(),evidence_note=$6,recorded_by=$7,updated_at=NOW() WHERE id=$1 RETURNING *`,
    [c.rows[0].id,amount,reference,method,s.rows[0].driver_profile_id,evidenceNote||null,actorId]);
    const order=await getOrder(client,s.rows[0].order_id,true);
    if(order.fulfillment_status==='DELIVERED'&&order.lifecycle_status==='PROCESSING')await orderOperations.applyActionInTransaction(client,{orderId:order.id,action:'complete',actorId,idempotencyKey:randomUUID(),body:{reason:'COD collected and verified'}});
    return {collection:updated.rows[0]};
  }));
}

async function listCodCollections({status,search,page=1,limit=20,fromDate,toDate,sort="newest"}) {
  const vals=[];const where=[];if(status){vals.push(status);where.push(`c.status=$${vals.length}`);}if(search){vals.push(`%${search}%`);where.push(`(s.shipment_number ILIKE $${vals.length} OR o.order_number ILIKE $${vals.length} OR c.collection_reference ILIKE $${vals.length})`);}
  addDateRange(where,vals,"c.created_at",fromDate,toDate);
  vals.push(limit,(page-1)*limit);
  const orderBy=sort==="oldest"?"c.created_at ASC":"c.created_at DESC";
  const r=await pool.query(`SELECT c.*,s.shipment_number,s.status AS shipment_status,o.order_number,d.display_name AS driver_name,
    (SELECT cs.id FROM cod_settlement_items si JOIN cod_settlements cs ON cs.id=si.settlement_id WHERE si.cod_collection_id=c.id ORDER BY cs.created_at DESC LIMIT 1) AS settlement_id,
    (SELECT cs.settlement_reference FROM cod_settlement_items si JOIN cod_settlements cs ON cs.id=si.settlement_id WHERE si.cod_collection_id=c.id ORDER BY cs.created_at DESC LIMIT 1) AS settlement_reference,
    COUNT(*) OVER()::int AS total_count FROM cod_collections c JOIN shipments s ON s.id=c.shipment_id JOIN orders o ON o.id=c.order_id
    LEFT JOIN delivery_driver_profiles d ON d.id=c.collected_by_driver_id ${where.length?`WHERE ${where.join(' AND ')}`:''}
    ORDER BY ${orderBy},c.id LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
  return {rows:r.rows,total:r.rows[0]?.total_count||0};
}

async function createSettlement({actorId,key,collectionIds,receivedAmount,note}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:'cod-settlement-create',key,payload:{collectionIds:[...collectionIds].sort(),receivedAmount,note:note||null}},async()=>{
    const collections=await client.query(`SELECT c.* FROM cod_collections c WHERE c.id=ANY($1::uuid[]) ORDER BY c.id FOR UPDATE`,[collectionIds]);
    if(collections.rowCount!==new Set(collectionIds).size)fail("One or more COD collections were not found",404);
    if(collections.rows.some((c)=>c.status!=='COLLECTED'))fail("Only collected COD records can be settled");
    if(new Set(collections.rows.map((c)=>c.collected_by_driver_id||"provider")).size>1||new Set(collections.rows.map((c)=>c.currency)).size>1)fail("A settlement batch must contain collections for one driver/provider and currency",400);
    const already=await client.query("SELECT cod_collection_id FROM cod_settlement_items WHERE cod_collection_id=ANY($1::uuid[])",[collectionIds]);
    if(already.rowCount)fail("A COD collection has already been included in a settlement");
    const expectedCents=collections.rows.reduce((sum,c)=>sum+cents(c.collected_amount),0n);
    if(cents(receivedAmount)>expectedCents)fail("Received settlement amount cannot exceed collected COD",400);
    const expected=`${expectedCents/100n}.${String(expectedCents%100n).padStart(2,"0")}`;
    const receivedCents=cents(receivedAmount);
    const received=`${receivedCents/100n}.${String(receivedCents%100n).padStart(2,"0")}`;
    const header=await client.query(`INSERT INTO cod_settlements(settlement_reference,driver_profile_id,expected_amount,received_amount,currency,status,settlement_note,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[settlementNumber(),collections.rows[0].collected_by_driver_id,expected,received,collections.rows[0].currency,
      receivedCents===expectedCents?'PENDING_VERIFICATION':'DISPUTED',note||null,actorId]);
    for(const c of collections.rows)await client.query("INSERT INTO cod_settlement_items(settlement_id,cod_collection_id,expected_amount) VALUES($1,$2,$3)",[header.rows[0].id,c.id,c.collected_amount]);
    return {settlement:header.rows[0]};
  }));
}
async function confirmSettlement({id,actorId,key,note}) {
  return transaction(async(client)=>idempotent(client,{actorId,operation:`cod-settlement-confirm:${id}`,key,payload:{id,note:note||null}},async()=>{
    const s=await client.query("SELECT * FROM cod_settlements WHERE id=$1 FOR UPDATE",[id]);if(!s.rows[0])fail("COD settlement not found",404);
    if(s.rows[0].status!=='PENDING_VERIFICATION')fail("Only pending COD settlements can be confirmed");
    const items=await client.query("SELECT * FROM cod_settlement_items WHERE settlement_id=$1 ORDER BY cod_collection_id FOR UPDATE",[id]);
    if(!items.rowCount)fail("Settlement has no collection records");
    if(cents(s.rows[0].variance_amount)!==0n){await client.query("UPDATE cod_settlements SET status='DISPUTED',verified_by=$2,settlement_note=COALESCE($3,settlement_note),updated_at=NOW() WHERE id=$1",[id,actorId,note||null]);return {settlement:{...s.rows[0],status:'DISPUTED'}};}
    await client.query("UPDATE cod_settlements SET status='SETTLED',verified_by=$2,settled_at=NOW(),settlement_note=COALESCE($3,settlement_note),updated_at=NOW() WHERE id=$1",[id,actorId,note||null]);
    return {settlement:(await client.query("SELECT * FROM cod_settlements WHERE id=$1",[id])).rows[0]};
  }));
}
async function listSettlements({status,search,page=1,limit=20,fromDate,toDate,sort="newest"}) {
  const vals=[];const where=[];if(status){vals.push(status);where.push(`s.status=$${vals.length}`);}if(search){vals.push(`%${search}%`);where.push(`(s.settlement_reference ILIKE $${vals.length} OR d.display_name ILIKE $${vals.length} OR s.provider_name ILIKE $${vals.length})`);}
  addDateRange(where,vals,"s.created_at",fromDate,toDate);
  vals.push(limit,(page-1)*limit);
  const orderBy=sort==="oldest"?"s.created_at ASC":"s.created_at DESC";
  const r=await pool.query(`SELECT s.*,d.display_name AS driver_name,COUNT(i.id)::int AS collection_count,COUNT(*) OVER()::int AS total_count
    FROM cod_settlements s LEFT JOIN delivery_driver_profiles d ON d.id=s.driver_profile_id LEFT JOIN cod_settlement_items i ON i.settlement_id=s.id
    ${where.length?`WHERE ${where.join(' AND ')}`:''} GROUP BY s.id,d.id ORDER BY ${orderBy},s.id LIMIT $${vals.length-1} OFFSET $${vals.length}`,vals);
  return {rows:r.rows,total:r.rows[0]?.total_count||0};
}
async function getStats() {
  const r=await pool.query(`SELECT
    (SELECT COUNT(*) FROM orders WHERE lifecycle_status='CONFIRMED' AND fulfillment_status='UNFULFILLED')::int AS awaiting_fulfillment,
    (SELECT COUNT(*) FROM orders o LEFT JOIN fulfillments f ON f.order_id=o.id WHERE o.lifecycle_status='CONFIRMED' AND o.fulfillment_status='UNFULFILLED' AND COALESCE(f.status,'AWAITING_PICKING')='AWAITING_PICKING')::int AS awaiting_picking,
    (SELECT COUNT(*) FROM fulfillments WHERE status='PICKING')::int AS being_prepared,
    (SELECT COUNT(*) FROM fulfillments WHERE status='PICKED')::int AS awaiting_packing,
    (SELECT COUNT(*) FROM fulfillments WHERE status='PACKED')::int AS packed,
    (SELECT COUNT(*) FROM shipments WHERE status='PACKED')::int AS awaiting_assignment,
    (SELECT COUNT(*) FROM shipments WHERE status IN ('SHIPPED','OUT_FOR_DELIVERY'))::int AS in_transit,
    (SELECT COUNT(*) FROM shipments WHERE status='DELIVERED')::int AS delivered,
    (SELECT COUNT(*) FROM shipments WHERE status='DELIVERY_FAILED')::int AS failed_deliveries,
    (SELECT COUNT(*) FROM shipments WHERE status='RETURN_TO_WAREHOUSE_PENDING')::int AS pending_warehouse_returns,
    (SELECT COALESCE(SUM(expected_amount-collected_amount),0) FROM cod_collections WHERE status='NOT_COLLECTED')::numeric(12,2) AS outstanding_cod_collection,
    (SELECT COALESCE(SUM(c.collected_amount),0) FROM cod_collections c WHERE c.status='COLLECTED' AND NOT EXISTS(
      SELECT 1 FROM cod_settlement_items i JOIN cod_settlements s ON s.id=i.settlement_id WHERE i.cod_collection_id=c.id AND s.status='SETTLED'))::numeric(12,2) AS outstanding_cod_settlement`);
  return r.rows[0];
}
async function customerTracking(orderId,userId) {
  const r=await pool.query(`SELECT s.id,s.shipment_number,s.tracking_number,s.delivery_provider,s.status,s.estimated_delivery_at,s.dispatched_at,s.delivered_at,
    s.recipient_snapshot,s.delivery_instructions,o.order_number,o.created_at,c.expected_amount,c.collected_amount,c.status AS cod_status,
    p.recipient_name AS proof_recipient,p.confirmed_at AS proof_at,
    COALESCE(jsonb_agg(jsonb_build_object('status',h.to_status,'action',h.action,'at',h.created_at) ORDER BY h.created_at,h.id) FILTER(WHERE h.id IS NOT NULL),'[]'::jsonb) AS timeline
    FROM shipments s JOIN orders o ON o.id=s.order_id LEFT JOIN cod_collections c ON c.shipment_id=s.id LEFT JOIN delivery_proofs p ON p.shipment_id=s.id
    LEFT JOIN shipment_status_history h ON h.shipment_id=s.id WHERE o.id=$1 AND o.user_id=$2
    GROUP BY s.id,o.id,c.id,p.id`,[orderId,userId]);
  if(!r.rows[0])fail("Shipment tracking not found",404);
  const data=r.rows[0];delete data.recipient_snapshot;
  return data;
}

module.exports={listQueue,startPicking,updatePickItem,completePicking,pack,fulfillmentDetail,createShipment,assignDriver,
  fulfillmentDetailFromPool:(id)=>pool.connect().then(async c=>{try{return await fulfillmentDetail(c,id)}finally{c.release()}}),
  shipmentDetail:(id)=>pool.connect().then(async c=>{try{return await shipmentDetail(c,id)}finally{c.release()}}),listShipments,dispatch,setOutForDelivery,
  recordDelivery,failDelivery,retryDelivery,requestWarehouseReturn,confirmWarehouseReturn,cancelShipment,createDriver,listDrivers,getDriver,
  updateDriver,setDriverStatus,collectCod,listCodCollections,createSettlement,confirmSettlement,listSettlements,getStats,customerTracking};
