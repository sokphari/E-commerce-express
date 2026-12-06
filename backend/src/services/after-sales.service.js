const ApiError=require("../utils/api-error");
const {getPagination,buildPaginationMeta}=require("../utils/pagination");
const repo=require("../repositories/after-sales.repository");
const wrap=async fn=>{try{return await fn();}catch(e){if(e.statusCode)throw new ApiError(e.statusCode,e.message);throw e;}};
module.exports={
 createReturn:input=>wrap(()=>repo.createReturn(input)),
 eligibleOrderItems:(orderId,userId)=>wrap(()=>repo.eligibleOrderItems(orderId,userId)),
 getReturn:(id,userId)=>wrap(async()=>{const r=await repo.getReturn(id,userId);if(!r)throw new ApiError(404,"Return request not found");if(userId){delete r.admin_note;delete r.payment_id;delete r.payment_currency;r.items=r.items.map(item=>{const safe={...item};delete safe.refund_id;delete safe.refund_reference;delete safe.refund_status;return safe;});r.timeline=r.timeline.map(e=>({...e,reason:e.action==="REQUEST"?e.reason:null}));}return r;}),
 returns:query=>wrap(async()=>{const p=getPagination(query),r=await repo.listReturns({...query,...p});return{data:r.rows,pagination:buildPaginationMeta({page:p.page,limit:p.limit,total:r.total})};}),
 customerReturns:(userId,query)=>wrap(async()=>{const p=getPagination(query),r=await repo.listReturns({...query,customerId:userId,...p});return{data:r.rows,pagination:buildPaginationMeta({page:p.page,limit:p.limit,total:r.total})};}),
 stats:()=>wrap(()=>repo.stats()),
 transition:input=>wrap(()=>repo.transition(input)),
 cancelReturn:input=>wrap(()=>repo.cancelReturn(input)),
 receive:input=>wrap(()=>repo.receive(input)),
 inspect:input=>wrap(()=>repo.inspect(input)),
 policies:()=>wrap(()=>repo.listPolicies()),
 savePolicy:input=>wrap(()=>repo.savePolicy(input)),
 warrantyPolicies:()=>wrap(()=>repo.listWarrantyPolicies()),
 saveWarrantyPolicy:input=>wrap(()=>repo.saveWarrantyPolicy(input)),
 warranties:userId=>wrap(()=>repo.listWarranties(userId)),
 warrantyDetail:(id,userId)=>wrap(async()=>{const r=await repo.warrantyDetail(id,userId);if(!r)throw new ApiError(404,"Warranty record not found");return r;}),
 claims:query=>wrap(async()=>{const p=getPagination(query),r=await repo.listClaims({...query,...p});return{data:r.rows,pagination:buildPaginationMeta({page:p.page,limit:p.limit,total:r.total})};}),
 customerClaims:(userId,query)=>wrap(async()=>{const p=getPagination(query),r=await repo.listClaims({...query,customerId:userId,...p});return{data:r.rows,pagination:buildPaginationMeta({page:p.page,limit:p.limit,total:r.total})};}),
 createClaim:input=>wrap(()=>repo.createClaim(input)),
 claimDetail:(id,userId)=>wrap(async()=>{const r=await repo.claimDetail(id,userId);if(!r)throw new ApiError(404,"Warranty claim not found");return r;}),
 transitionClaim:input=>wrap(()=>repo.transitionClaim(input)),
 confirmClaimReturn:input=>wrap(()=>repo.confirmClaimReturn(input)),
};
