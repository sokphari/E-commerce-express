const pool = require("../config/database");

async function transaction(work) {
  const client = await pool.connect();
  try { await client.query("BEGIN"); const value = await work(client); await client.query("COMMIT"); return value; }
  catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}
async function refreshSummary(db, productId) {
  await db.query("SELECT pg_advisory_xact_lock(50712,1)");
  await db.query("SELECT id FROM products WHERE id=$1 FOR UPDATE",[productId]);
  await db.query(`INSERT INTO review_rating_summaries(product_id,review_count,rating_sum,one_star,two_star,three_star,four_star,five_star,updated_at)
    SELECT $1,COUNT(*)::int,COALESCE(SUM(COALESCE(pub.rating,r.rating)),0)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=1)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=2)::int,
      COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=3)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=4)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=5)::int,NOW()
    FROM reviews r LEFT JOIN LATERAL(SELECT rating FROM review_revisions rv WHERE rv.review_id=r.id AND rv.was_published=TRUE ORDER BY revision_number DESC LIMIT 1) pub ON r.status='PENDING' AND r.editing_published=TRUE
    WHERE r.product_id=$1 AND (r.status='APPROVED' OR (r.status='PENDING' AND r.editing_published=TRUE))
    ON CONFLICT(product_id) DO UPDATE SET review_count=EXCLUDED.review_count,rating_sum=EXCLUDED.rating_sum,
      one_star=EXCLUDED.one_star,two_star=EXCLUDED.two_star,three_star=EXCLUDED.three_star,
      four_star=EXCLUDED.four_star,five_star=EXCLUDED.five_star,updated_at=NOW()`, [productId]);
}
const SORTS = { newest: "r.created_at DESC", oldest: "r.created_at ASC", highest: "r.rating DESC,r.created_at DESC", lowest: "r.rating ASC,r.created_at DESC", helpful: "helpful_count DESC,r.created_at DESC" };
const PUBLIC_FIELDS = `r.id,r.user_id,r.product_id,r.order_item_id,r.product_variant_id,
  COALESCE(pub.rating,r.rating) AS rating,COALESCE(pub.title,r.title) AS title,COALESCE(pub.comment,r.comment) AS comment,
  r.status,r.created_at,r.updated_at,u.first_name,u.last_name,p.name AS product_name,p.slug AS product_slug,
  pv.color,pv.storage,pv.ram,COALESCE((SELECT COUNT(*)::int FROM review_votes v WHERE v.review_id=r.id),0) AS helpful_count,
  EXISTS(SELECT 1 FROM review_votes v WHERE v.review_id=r.id AND v.user_id=$USER_ID) AS has_voted,
  (r.order_item_id IS NOT NULL) AS verified_purchase,
  (SELECT reply FROM review_replies rr WHERE rr.review_id=r.id AND rr.visible=TRUE) AS admin_reply,
  COALESCE((SELECT json_agg(json_build_object('id',m.id,'url','/api/v1/review-media/'||m.id,'mimeType',m.mime_type) ORDER BY m.created_at) FROM review_media m WHERE m.review_id=r.id AND m.visibility='PUBLIC'),'[]'::json) AS media,
  COALESCE((SELECT COUNT(*)::int FROM review_reports rp WHERE rp.review_id=r.id AND rp.status IN ('OPEN','UNDER_REVIEW')),0) AS open_report_count`;
const PUBLIC_REVISION_JOIN = `LEFT JOIN LATERAL(SELECT rating,title,comment FROM review_revisions rv WHERE rv.review_id=r.id AND rv.was_published=TRUE ORDER BY rv.revision_number DESC LIMIT 1) pub ON r.status='PENDING' AND r.editing_published=TRUE`;

async function ratingSummary(productId, db=pool) {
  const r=await db.query(`SELECT product_id,review_count,rating_sum,one_star,two_star,three_star,four_star,five_star,updated_at FROM review_rating_summaries WHERE product_id=$1`,[productId]);
  const x=r.rows[0]; if(!x)return{productId,reviewCount:0,averageRating:null,ratingDistribution:{1:0,2:0,3:0,4:0,5:0},percentages:{1:0,2:0,3:0,4:0,5:0}};
  const count=Number(x.review_count);const dist={1:Number(x.one_star),2:Number(x.two_star),3:Number(x.three_star),4:Number(x.four_star),5:Number(x.five_star)};
  return{productId,reviewCount:count,averageRating:count?Number((Number(x.rating_sum)/count).toFixed(2)):null,ratingDistribution:dist,percentages:Object.fromEntries(Object.entries(dist).map(([k,v])=>[k,count?Number((v*100/count).toFixed(1)):0])),updatedAt:x.updated_at};
}
async function listPublicReviews(productId,userId,{page=1,limit=10,sort="newest",rating,variantId,withImages=false}) {
  const values=[productId,userId||null];const where=["r.product_id=$1","(r.status='APPROVED' OR (r.status='PENDING' AND r.editing_published=TRUE))"];
  if(rating){values.push(rating);where.push(`COALESCE(pub.rating,r.rating)=$${values.length}`);}if(variantId){values.push(variantId);where.push(`r.product_variant_id=$${values.length}`);}if(withImages)where.push("EXISTS(SELECT 1 FROM review_media m WHERE m.review_id=r.id AND m.visibility='PUBLIC')");
  values.push(limit,(page-1)*limit);
  const rows=await pool.query(`SELECT ${PUBLIC_FIELDS.replaceAll("$USER_ID","$2")},COUNT(*) OVER()::int AS total_count FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id LEFT JOIN product_variants pv ON pv.id=r.product_variant_id ${PUBLIC_REVISION_JOIN} WHERE ${where.join(" AND ")} ORDER BY ${SORTS[sort]||SORTS.newest} LIMIT $${values.length-1} OFFSET $${values.length}`,values);
  return{rows:rows.rows,total:rows.rows[0]?.total_count||0};
}
async function eligibility(orderId,userId) {
  const order=(await pool.query("SELECT id,order_number,fulfillment_status,lifecycle_status,created_at FROM orders WHERE id=$1 AND user_id=$2",[orderId,userId])).rows[0];
  if(!order)return null;
  const rows=await pool.query(`SELECT oi.id AS order_item_id,oi.product_id,oi.product_variant_id,oi.product_name,oi.sku,oi.variant_description,oi.quantity,
    r.id AS review_id,r.status AS review_status,COALESCE(s.eligibility_days IS NULL OR o.created_at >= NOW()-(s.eligibility_days||' days')::interval,TRUE) AS within_window,
    o.fulfillment_status='DELIVERED' AND o.lifecycle_status<>'CANCELLED' AND NOT EXISTS(SELECT 1 FROM replacement_orders x WHERE x.fulfillment_order_id=o.id) AS order_eligible
    FROM order_items oi JOIN orders o ON o.id=oi.order_id CROSS JOIN review_settings s
    LEFT JOIN reviews r ON r.order_item_id=oi.id AND r.user_id=o.user_id
    WHERE o.id=$1 AND o.user_id=$2 ORDER BY oi.id`,[orderId,userId]);
  return{order:{id:order.id,orderNumber:order.order_number,fulfillmentStatus:order.fulfillment_status},items:rows.rows.map(x=>({...x,eligible:Boolean(x.order_eligible&&x.within_window&&!x.review_id)}))};
}
async function productEligibility(productId,userId){const q=await pool.query(`SELECT o.id AS order_id,o.order_number,oi.id AS order_item_id,oi.product_id,oi.product_variant_id,oi.product_name,oi.sku,oi.variant_description,oi.quantity,r.id AS review_id,r.status AS review_status,s.eligibility_days,
  (o.fulfillment_status='DELIVERED' AND o.lifecycle_status<>'CANCELLED' AND NOT EXISTS(SELECT 1 FROM replacement_orders x WHERE x.fulfillment_order_id=o.id) AND r.id IS NULL AND (s.eligibility_days IS NULL OR o.created_at>=NOW()-(s.eligibility_days||' days')::interval)) AS eligible
  FROM orders o JOIN order_items oi ON oi.order_id=o.id CROSS JOIN review_settings s LEFT JOIN reviews r ON r.order_item_id=oi.id AND r.user_id=o.user_id WHERE o.user_id=$1 AND oi.product_id=$2 ORDER BY o.created_at DESC`,[userId,productId]);return q.rows;}
async function listCustomerReviews(userId,{page=1,limit=20}){
 const q=await pool.query(`SELECT r.id,r.product_id,r.order_item_id,r.rating,r.title,r.comment,r.status,r.created_at,r.updated_at,
  p.name AS product_name,p.slug AS product_slug,(SELECT image_url FROM product_images WHERE product_id=p.id ORDER BY is_primary DESC,sort_order,created_at LIMIT 1) AS product_image_url,
  (SELECT reason FROM review_moderation_history h WHERE h.review_id=r.id AND h.action='REJECT' ORDER BY h.created_at DESC LIMIT 1) AS moderation_feedback
  FROM reviews r JOIN products p ON p.id=r.product_id WHERE r.user_id=$1 ORDER BY r.updated_at DESC LIMIT $2 OFFSET $3`,[userId,limit,(page-1)*limit]);
 const count=await pool.query("SELECT COUNT(*)::int AS total FROM reviews WHERE user_id=$1",[userId]);return{rows:q.rows,total:count.rows[0].total};
}
async function getReview(id,{userId=null,admin=false}={}){
 const params=[id];let own="";if(userId&&!admin){params.push(userId);own="AND r.user_id=$2";}
 const q=await pool.query(`SELECT ${PUBLIC_FIELDS.replaceAll("$USER_ID",userId?"$2":"NULL::uuid")},r.rating AS current_rating,r.title AS current_title,r.comment AS current_comment,r.editing_published,r.rejection_reason,r.order_item_id,
  oi.order_id,o.order_number,oi.sku,oi.variant_description,oi.quantity AS purchased_quantity,
  (SELECT image_url FROM product_images WHERE product_id=p.id ORDER BY is_primary DESC,sort_order,created_at LIMIT 1) AS product_image_url
  FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id LEFT JOIN product_variants pv ON pv.id=r.product_variant_id
  LEFT JOIN order_items oi ON oi.id=r.order_item_id LEFT JOIN orders o ON o.id=oi.order_id ${PUBLIC_REVISION_JOIN} WHERE r.id=$1 ${own}`,params);
 if(!q.rows[0])return null;const review=q.rows[0];
 if(admin||userId){review.rating=review.current_rating;review.title=review.current_title;review.comment=review.current_comment;}
 if(admin){const [history,revisions,reports]=await Promise.all([
  pool.query("SELECT h.*,CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name FROM review_moderation_history h LEFT JOIN users u ON u.id=h.changed_by WHERE h.review_id=$1 ORDER BY h.created_at DESC",[id]),
  pool.query("SELECT id,revision_number,rating,title,comment,created_at FROM review_revisions WHERE review_id=$1 ORDER BY revision_number DESC",[id]),
  pool.query("SELECT id,reason_code,explanation,status,created_at,resolution_reason,resolved_at FROM review_reports WHERE review_id=$1 ORDER BY created_at DESC",[id])]);
  review.history=history.rows;review.revisions=revisions.rows;review.reports=reports.rows;
 }
 if(admin||userId){review.media=(await pool.query("SELECT id,mime_type,visibility,created_at FROM review_media WHERE review_id=$1 AND visibility<>'REMOVED' ORDER BY created_at",[id])).rows.map(m=>({...m,url:`/api/v1/review-media/${m.id}`}));}
 if(review.order_id)review.verified_purchase=true;
 return review;
}
async function createReview({userId,productId,orderItemId,rating,title,comment}){
 const id=await transaction(async c=>{
  const setting=(await c.query("SELECT * FROM review_settings WHERE id=1 FOR SHARE")).rows[0];if(!setting.submissions_enabled)throw Object.assign(new Error("Review submissions are temporarily disabled"),{statusCode:403});
  const item=(await c.query(`SELECT oi.id,oi.product_id,oi.product_variant_id,o.user_id,o.fulfillment_status,o.lifecycle_status,o.created_at,
    EXISTS(SELECT 1 FROM replacement_orders x WHERE x.fulfillment_order_id=o.id) AS is_replacement
    FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=$1 FOR UPDATE OF oi,o`,[orderItemId])).rows[0];
  if(!item||item.user_id!==userId||item.product_id!==productId)throw Object.assign(new Error("Eligible purchased order item not found"),{statusCode:404});
  if(item.fulfillment_status!=="DELIVERED"||item.lifecycle_status==="CANCELLED"||item.is_replacement)throw Object.assign(new Error("Only delivered original purchases can be reviewed"),{statusCode:403});
  if(setting.eligibility_days&&new Date(item.created_at)<new Date(Date.now()-Number(setting.eligibility_days)*86400000))throw Object.assign(new Error("The review eligibility period has expired"),{statusCode:403});
  if(title&&title.length>setting.max_title_length)throw Object.assign(new Error(`Review title may not exceed ${setting.max_title_length} characters`),{statusCode:400});
  if(!comment||comment.length<3||comment.length>setting.max_comment_length)throw Object.assign(new Error(`Review comment must be between 3 and ${setting.max_comment_length} characters`),{statusCode:400});
  if(setting.verified_purchase_required&&!item.id)throw Object.assign(new Error("A verified purchase is required"),{statusCode:403});
  const initialStatus=setting.manual_moderation_required?"PENDING":"APPROVED";
  const row=(await c.query(`INSERT INTO reviews(user_id,product_id,order_item_id,product_variant_id,rating,title,comment,status)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8::review_status) RETURNING id`,[userId,productId,orderItemId,item.product_variant_id,rating,title||null,comment,initialStatus])).rows[0];
  await c.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason,action) VALUES($1,$2,NULL,$3::review_status,'Customer submitted verified-purchase review','SUBMIT')",[row.id,userId,initialStatus]);
  if(initialStatus==="APPROVED")await refreshSummary(c,productId);
  return row.id;
 });
 return getReview(id,{userId});
}
async function updateCustomerReview({id,userId,rating,title,comment}){
 const updatedId=await transaction(async c=>{const current=(await c.query("SELECT * FROM reviews WHERE id=$1 AND user_id=$2 FOR UPDATE",[id,userId])).rows[0];if(!current)return null;
  const settings=(await c.query("SELECT * FROM review_settings WHERE id=1")).rows[0];if(!settings.allow_editing)throw Object.assign(new Error("Review editing is disabled"),{statusCode:403});
  const next={rating:rating??current.rating,title:title===undefined?current.title:title,comment:comment===undefined?current.comment:comment};
  if(next.title&&next.title.length>settings.max_title_length)throw Object.assign(new Error(`Review title may not exceed ${settings.max_title_length} characters`),{statusCode:400});if(!next.comment||next.comment.length<3||next.comment.length>settings.max_comment_length)throw Object.assign(new Error(`Review comment must be between 3 and ${settings.max_comment_length} characters`),{statusCode:400});
  const latest=(await c.query("SELECT COALESCE(MAX(revision_number),0)::int AS n FROM review_revisions WHERE review_id=$1",[id])).rows[0].n;
  await c.query("INSERT INTO review_revisions(review_id,revision_number,rating,title,comment,submitted_by,was_published) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,latest+1,current.rating,current.title,current.comment,userId,current.status==="APPROVED"]);
  const nextStatus=settings.manual_moderation_required?"PENDING":"APPROVED";const stillEditingPublished=nextStatus==="PENDING"&&(current.status==="APPROVED"||current.editing_published);
  await c.query("UPDATE reviews SET rating=$2,title=$3,comment=$4,status=$5::review_status,editing_published=$6,rejection_reason=NULL,updated_at=NOW() WHERE id=$1",[id,next.rating,next.title,next.comment,nextStatus,stillEditingPublished]);
  await c.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason,action) VALUES($1,$2,$3::review_status,$4::review_status,'Customer submitted an edited revision','EDIT')",[id,userId,current.status,nextStatus]);
  if(nextStatus==="APPROVED")await c.query("UPDATE review_revisions SET was_published=FALSE WHERE review_id=$1",[id]);
  await refreshSummary(c,current.product_id);return id;
 });
 return updatedId?getReview(updatedId,{userId}):null;
}
async function withdrawReview(id,userId){return transaction(async c=>{const row=(await c.query("SELECT * FROM reviews WHERE id=$1 AND user_id=$2 FOR UPDATE",[id,userId])).rows[0];if(!row)return null;if(["WITHDRAWN","REJECTED"].includes(row.status))return row;
 await c.query("UPDATE reviews SET status='WITHDRAWN',updated_at=NOW() WHERE id=$1",[id]);await c.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason,action) VALUES($1,$2,$3,'WITHDRAWN','Withdrawn by review author','WITHDRAW')",[id,userId,row.status]);await refreshSummary(c,row.product_id);return{id,status:"WITHDRAWN"};});}
async function moderate({id,actorId,action,reason}){const updatedId=await transaction(async c=>{const row=(await c.query("SELECT * FROM reviews WHERE id=$1 FOR UPDATE",[id])).rows[0];if(!row)return null;const allowed={approve:["PENDING"],reject:["PENDING"],hide:["APPROVED"],restore:["HIDDEN"]};if(!allowed[action]?.includes(row.status))throw Object.assign(new Error(`Cannot ${action} a review in ${row.status}`),{statusCode:409});
 let status={approve:"APPROVED",reject:"REJECTED",hide:"HIDDEN",restore:"APPROVED"}[action];let restoredPublishedEdit=false;
 if(action==="reject"&&row.editing_published){const old=(await c.query("SELECT * FROM review_revisions WHERE review_id=$1 AND was_published=TRUE ORDER BY revision_number DESC LIMIT 1",[id])).rows[0];if(old){await c.query("UPDATE reviews SET rating=$2,title=$3,comment=$4,status='APPROVED',editing_published=FALSE,rejection_reason=$5,updated_at=NOW() WHERE id=$1",[id,old.rating,old.title,old.comment,reason]);status="APPROVED";restoredPublishedEdit=true;}}
 if(!restoredPublishedEdit)await c.query("UPDATE reviews SET status=$2::review_status,editing_published=FALSE,rejection_reason=CASE WHEN $2='REJECTED' THEN $3 ELSE NULL END,updated_at=NOW() WHERE id=$1",[id,status,reason]);
 await c.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason,action) VALUES($1,$2,$3::review_status,$4::review_status,$5,$6)",[id,actorId,row.status,status,reason,action.toUpperCase()]);
 if(action==="approve")await c.query("UPDATE review_revisions SET was_published=FALSE WHERE review_id=$1",[id]);
 if(action==="approve"||action==="restore")await c.query("UPDATE review_media SET visibility='PUBLIC' WHERE review_id=$1 AND visibility<>'REMOVED'",[id]);
 else if(action==="hide"||action==="reject"&&!restoredPublishedEdit)await c.query("UPDATE review_media SET visibility='PRIVATE' WHERE review_id=$1 AND visibility<>'REMOVED'",[id]);
 await refreshSummary(c,row.product_id);return id;});return updatedId?getReview(updatedId,{admin:true}):null;}
async function listAdmin({page=1,limit=25,search,status,rating,verified,productId,brandId,categoryId,createdFrom,createdTo,sort="newest"}){
 const values=[];const where=[];if(status){values.push(status);where.push(`r.status=$${values.length}::review_status`);}if(rating){values.push(rating);where.push(`r.rating=$${values.length}`);}if(productId){values.push(productId);where.push(`r.product_id=$${values.length}`);}if(brandId){values.push(brandId);where.push(`p.brand_id=$${values.length}`);}if(categoryId){values.push(categoryId);where.push(`p.category_id=$${values.length}`);}if(verified!==undefined){where.push(verified?"r.order_item_id IS NOT NULL":"r.order_item_id IS NULL");}if(search){values.push(`%${search}%`);where.push(`(r.id::text ILIKE $${values.length} OR p.name ILIKE $${values.length} OR COALESCE(v.sku,'') ILIKE $${values.length} OR u.email ILIKE $${values.length} OR u.first_name ILIKE $${values.length} OR u.last_name ILIKE $${values.length} OR COALESCE(r.title,'') ILIKE $${values.length} OR COALESCE(r.comment,'') ILIKE $${values.length})`);}if(createdFrom){values.push(createdFrom);where.push(`r.created_at >= $${values.length}::date`);}if(createdTo){values.push(createdTo);where.push(`r.created_at < ($${values.length}::date+INTERVAL '1 day')`);}
 const clause=where.length?`WHERE ${where.join(" AND ")}`:"";values.push(limit,(page-1)*limit);
 const q=await pool.query(`SELECT r.id,r.user_id,r.product_id,r.order_item_id,r.rating,r.title,r.comment,r.status,r.created_at,r.updated_at,
   u.first_name,u.last_name,p.name AS product_name,p.slug AS product_slug,b.name AS brand_name,c.name AS category_name,v.sku,v.color,v.storage,
   (r.order_item_id IS NOT NULL) AS verified_purchase,(SELECT image_url FROM product_images WHERE product_id=p.id ORDER BY is_primary DESC,sort_order,created_at LIMIT 1) AS product_image_url,
   (SELECT COUNT(*)::int FROM review_reports rp WHERE rp.review_id=r.id AND rp.status IN ('OPEN','UNDER_REVIEW')) AS report_count,
   COUNT(*) OVER()::int AS total_count FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id
   LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN product_variants v ON v.id=r.product_variant_id ${clause}
   ORDER BY ${SORTS[sort]||SORTS.newest} LIMIT $${values.length-1} OFFSET $${values.length}`,values);
 const stat=await pool.query("SELECT COUNT(*)::int total,COUNT(*) FILTER(WHERE status='PENDING')::int pending,COUNT(*) FILTER(WHERE status='APPROVED')::int published,COUNT(*) FILTER(WHERE status='REJECTED')::int rejected,COUNT(*) FILTER(WHERE status='HIDDEN')::int hidden FROM reviews");
 const reports=await pool.query("SELECT COUNT(*)::int AS total FROM review_reports WHERE status IN ('OPEN','UNDER_REVIEW')");return{rows:q.rows,total:q.rows[0]?.total_count||0,stats:{...stat.rows[0],reported:reports.rows[0].total}};
}
async function vote(id,userId,add){return transaction(async c=>{const review=(await c.query("SELECT id,status FROM reviews WHERE id=$1 FOR UPDATE",[id])).rows[0];if(!review||review.status!=="APPROVED")throw Object.assign(new Error("Only published reviews can receive helpful votes"),{statusCode:404});const s=(await c.query("SELECT helpful_voting_enabled FROM review_settings WHERE id=1")).rows[0];if(!s.helpful_voting_enabled)throw Object.assign(new Error("Helpful voting is disabled"),{statusCode:403});if(add)await c.query("INSERT INTO review_votes(review_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[id,userId]);else await c.query("DELETE FROM review_votes WHERE review_id=$1 AND user_id=$2",[id,userId]);const n=await c.query("SELECT COUNT(*)::int AS count FROM review_votes WHERE review_id=$1",[id]);return{helpfulCount:n.rows[0].count,voted:add};});}
async function report({reviewId,userId,reasonCode,explanation}){const enabled=(await pool.query("SELECT reporting_enabled FROM review_settings WHERE id=1")).rows[0];if(!enabled.reporting_enabled)throw Object.assign(new Error("Review reporting is disabled"),{statusCode:403});const review=(await pool.query("SELECT status,user_id FROM reviews WHERE id=$1",[reviewId])).rows[0];if(!review||review.status!=="APPROVED")throw Object.assign(new Error("Published review not found"),{statusCode:404});if(review.user_id===userId)throw Object.assign(new Error("You cannot report your own review"),{statusCode:400});const prev=await pool.query("SELECT id,status,created_at FROM review_reports WHERE review_id=$1 AND reporter_id=$2",[reviewId,userId]);if(prev.rows[0]){if(Date.now()-new Date(prev.rows[0].created_at).getTime()<86400000)throw Object.assign(new Error("You already reported this review"),{statusCode:409});await pool.query("UPDATE review_reports SET reason_code=$3,explanation=$4,status='OPEN',moderator_id=NULL,resolution_reason=NULL,resolved_at=NULL,created_at=NOW() WHERE id=$1 AND reporter_id=$2",[prev.rows[0].id,userId,reasonCode,explanation||null]);return{id:prev.rows[0].id,status:"OPEN"};}const q=await pool.query("INSERT INTO review_reports(review_id,reporter_id,reason_code,explanation) VALUES($1,$2,$3,$4) RETURNING id,status",[reviewId,userId,reasonCode,explanation||null]);return q.rows[0];}
async function listReports({status,page=1,limit=25}){const values=[];const clause=status?(values.push(status),`rr.status=$${values.length}`):"rr.status IN ('OPEN','UNDER_REVIEW')";values.push(limit,(page-1)*limit);const q=await pool.query(`SELECT rr.*,r.rating,r.title,r.comment,r.status AS review_status,p.name AS product_name,u.first_name,u.last_name,COUNT(*) OVER()::int AS total_count FROM review_reports rr JOIN reviews r ON r.id=rr.review_id JOIN products p ON p.id=r.product_id JOIN users u ON u.id=rr.reporter_id WHERE ${clause} ORDER BY rr.created_at ASC LIMIT $${values.length-1} OFFSET $${values.length}`,values);return{rows:q.rows,total:q.rows[0]?.total_count||0};}
async function resolveReport({id,actorId,status,reason}){if(!["RESOLVED","DISMISSED","UNDER_REVIEW"].includes(status))throw Object.assign(new Error("Invalid report resolution"),{statusCode:400});return transaction(async c=>{const q=await c.query("UPDATE review_reports SET status=$2::varchar(20),moderator_id=$3,resolution_reason=$4,resolved_at=CASE WHEN $2::text IN ('RESOLVED','DISMISSED') THEN NOW() ELSE NULL END WHERE id=$1 RETURNING *",[id,status,actorId,reason]);if(q.rows[0]){const review=(await c.query("SELECT status FROM reviews WHERE id=$1",[q.rows[0].review_id])).rows[0];await c.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason,action) VALUES($1,$2,$3::review_status,$3::review_status,$4,$5)",[q.rows[0].review_id,actorId,review.status,reason,`REPORT_${status}`]);}return q.rows[0]||null;});}
async function reply({reviewId,actorId,reply}){return transaction(async c=>{const r=(await c.query("SELECT status FROM reviews WHERE id=$1 FOR UPDATE",[reviewId])).rows[0];if(!r||r.status!=="APPROVED")throw Object.assign(new Error("Only published reviews can receive a store reply"),{statusCode:409});const s=(await c.query("SELECT admin_replies_enabled FROM review_settings WHERE id=1")).rows[0];if(!s.admin_replies_enabled)throw Object.assign(new Error("Store replies are disabled"),{statusCode:403});const q=await c.query(`INSERT INTO review_replies(review_id,reply,created_by,updated_by) VALUES($1,$2,$3,$3) ON CONFLICT(review_id) DO UPDATE SET reply=EXCLUDED.reply,updated_by=EXCLUDED.updated_by,visible=TRUE,updated_at=NOW() RETURNING *`,[reviewId,reply,actorId]);await c.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason,action) VALUES($1,$2,$3::review_status,$3::review_status,'Administrator response updated','REPLY')",[reviewId,actorId,r.status]);return q.rows[0];});}
async function settings(){return(await pool.query("SELECT * FROM review_settings WHERE id=1")).rows[0];}
async function updateSettings({actorId,values}){return transaction(async c=>{const before=(await c.query("SELECT * FROM review_settings WHERE id=1 FOR UPDATE")).rows[0];const map={submissionsEnabled:"submissions_enabled",verifiedPurchaseRequired:"verified_purchase_required",manualModerationRequired:"manual_moderation_required",allowEditing:"allow_editing",eligibilityDays:"eligibility_days",maxTitleLength:"max_title_length",maxCommentLength:"max_comment_length",imageUploadsEnabled:"image_uploads_enabled",maxImages:"max_images",helpfulVotingEnabled:"helpful_voting_enabled",reportingEnabled:"reporting_enabled",adminRepliesEnabled:"admin_replies_enabled"};const fields=Object.entries(values).filter(([k])=>map[k]);if(!fields.length)return before;const sets=fields.map(([k],i)=>`${map[k]}=$${i+1}`);const args=fields.map(([,v])=>v);args.push(actorId);const after=(await c.query(`UPDATE review_settings SET ${sets.join(",")},updated_by=$${args.length},updated_at=NOW() WHERE id=1 RETURNING *`,args)).rows[0];await c.query("INSERT INTO review_settings_audit(actor_id,before_values,after_values) VALUES($1,$2::jsonb,$3::jsonb)",[actorId,JSON.stringify(before),JSON.stringify(after)]);return after;});}
async function stats(){const q=await pool.query(`SELECT COUNT(*)::int total,COUNT(*) FILTER(WHERE status='PENDING')::int pending,COUNT(*) FILTER(WHERE status='APPROVED')::int published,COUNT(*) FILTER(WHERE status='REJECTED')::int rejected,COUNT(*) FILTER(WHERE status='HIDDEN')::int hidden,COUNT(*) FILTER(WHERE order_item_id IS NOT NULL)::int verified,COUNT(*) FILTER(WHERE created_at>=date_trunc('month',NOW()))::int this_month,AVG(rating) FILTER(WHERE status='APPROVED')::numeric(4,2) average FROM reviews`);const dist=await pool.query("SELECT rating,COUNT(*)::int AS count FROM reviews WHERE status='APPROVED' GROUP BY rating");const reported=await pool.query("SELECT COUNT(*)::int AS count FROM review_reports WHERE status IN ('OPEN','UNDER_REVIEW')");const avg=await pool.query("SELECT AVG(EXTRACT(EPOCH FROM (h.created_at-r.created_at))/3600)::numeric(10,2) AS hours FROM reviews r JOIN LATERAL(SELECT created_at FROM review_moderation_history WHERE review_id=r.id AND to_status IN ('APPROVED','REJECTED') ORDER BY created_at LIMIT 1) h ON TRUE");return{...q.rows[0],reported:reported.rows[0].count,averageModerationHours:avg.rows[0].hours?Number(avg.rows[0].hours):null,ratingDistribution:Object.fromEntries([1,2,3,4,5].map(n=>[n,Number(dist.rows.find(x=>x.rating===n)?.count||0)]))};}
async function history(id){return(await pool.query("SELECT h.*,CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name FROM review_moderation_history h LEFT JOIN users u ON u.id=h.changed_by WHERE h.review_id=$1 ORDER BY h.created_at DESC",[id])).rows;}
async function reconcileSummaries(){return transaction(async c=>{await c.query("SELECT pg_advisory_xact_lock(50712,1)");await c.query("DELETE FROM review_rating_summaries");await c.query(`INSERT INTO review_rating_summaries(product_id,review_count,rating_sum,one_star,two_star,three_star,four_star,five_star,updated_at) SELECT r.product_id,COUNT(*)::int,SUM(COALESCE(pub.rating,r.rating))::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=1)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=2)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=3)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=4)::int,COUNT(*) FILTER(WHERE COALESCE(pub.rating,r.rating)=5)::int,NOW() FROM reviews r LEFT JOIN LATERAL(SELECT rating FROM review_revisions rv WHERE rv.review_id=r.id AND rv.was_published=TRUE ORDER BY revision_number DESC LIMIT 1) pub ON r.status='PENDING' AND r.editing_published=TRUE WHERE r.status='APPROVED' OR (r.status='PENDING' AND r.editing_published=TRUE) GROUP BY r.product_id`);return true;});}
async function addMedia({reviewId,userId,storageKey,mimeType,fileSize}){return transaction(async c=>{const r=(await c.query("SELECT status FROM reviews WHERE id=$1 AND user_id=$2 FOR UPDATE",[reviewId,userId])).rows[0];if(!r)throw Object.assign(new Error("Review not found"),{statusCode:404});if(r.status!=="PENDING")throw Object.assign(new Error("Images can only be added while a review is awaiting moderation"),{statusCode:409});const s=(await c.query("SELECT image_uploads_enabled,max_images FROM review_settings WHERE id=1")).rows[0];if(!s.image_uploads_enabled||s.max_images<1)throw Object.assign(new Error("Review image uploads are disabled"),{statusCode:403});const n=await c.query("SELECT COUNT(*)::int count FROM review_media WHERE review_id=$1 AND visibility<>'REMOVED'",[reviewId]);if(n.rows[0].count>=s.max_images)throw Object.assign(new Error(`A maximum of ${s.max_images} images is allowed`),{statusCode:400});const q=await c.query("INSERT INTO review_media(review_id,uploaded_by,storage_key,mime_type,file_size,visibility) VALUES($1,$2,$3,$4,$5,'PRIVATE') RETURNING id,mime_type,visibility,created_at",[reviewId,userId,storageKey,mimeType,fileSize]);return q.rows[0];});}
async function mediaAccess(id,{userId,isAdmin=false}){const q=await pool.query("SELECT m.*,r.user_id AS review_owner,r.status AS review_status FROM review_media m JOIN reviews r ON r.id=m.review_id WHERE m.id=$1",[id]);const m=q.rows[0];if(!m||m.visibility==="REMOVED"||!(m.visibility==="PUBLIC"&&m.review_status==="APPROVED")&&m.review_owner!==userId&&!isAdmin)return null;return m;}
async function removeMedia(id,userId){const q=await pool.query("UPDATE review_media m SET visibility='REMOVED' FROM reviews r WHERE m.review_id=r.id AND m.id=$1 AND m.uploaded_by=$2 AND r.status='PENDING' RETURNING m.storage_key",[id,userId]);return q.rows[0]||null;}
module.exports={ratingSummary,listPublicReviews,eligibility,productEligibility,listCustomerReviews,getReview,createReview,updateCustomerReview,withdrawReview,moderate,listAdmin,vote,report,listReports,resolveReport,reply,settings,updateSettings,stats,history,reconcileSummaries,refreshSummary,addMedia,mediaAccess,removeMedia};
