const service=require("../services/after-sales.service");
const camel=v=>Array.isArray(v)?v.map(camel):v&&typeof v==="object"&&!(v instanceof Date)?Object.fromEntries(Object.entries(v).map(([k,x])=>[k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),camel(x)])):v;
const key=req=>{const v=req.get("Idempotency-Key");if(!v||!/^[0-9a-f-]{36}$/i.test(v))throw Object.assign(new Error("A UUID Idempotency-Key header is required"),{statusCode:400});return v;};
const endpoint=(fn,status=200)=>async(req,res,next)=>{try{res.status(status).json({success:true,data:camel(await fn(req))});}catch(e){next(e);}};
module.exports={
 customerList:endpoint(req=>service.customerReturns(req.user.id,req.validated.query)),
 eligibility:endpoint(req=>service.eligibleOrderItems(req.validated.params.orderId,req.user.id)),
 customerCreate:endpoint(req=>service.createReturn({customerId:req.user.id,input:req.validated.body,idempotencyKey:key(req)}),201),
 customerDetail:endpoint(req=>service.getReturn(req.validated.params.id,req.user.id)),
 customerCancel:endpoint(req=>service.cancelReturn({id:req.validated.params.id,customerId:req.user.id,idempotencyKey:key(req)})),
 adminList:endpoint(req=>service.returns(req.validated.query)),
 stats:endpoint(()=>service.stats()),
 adminDetail:endpoint(req=>service.getReturn(req.validated.params.id)),
 transition:action=>endpoint(req=>service.transition({id:req.validated.params.id,actorId:req.user.id,action,reason:req.validated.body.reason,adminNote:req.validated.body.adminNote,idempotencyKey:key(req)})),
 receive:endpoint(req=>service.receive({id:req.validated.params.id,actorId:req.user.id,...req.validated.body,idempotencyKey:key(req)})),
 inspect:endpoint(req=>service.inspect({id:req.validated.params.id,actorId:req.user.id,...req.validated.body,idempotencyKey:key(req)})),
 policies:endpoint(()=>service.policies()),
 createPolicy:endpoint(req=>service.savePolicy({input:req.validated.body,actorId:req.user.id}),201),
 updatePolicy:endpoint(req=>service.savePolicy({id:req.validated.params.id,input:req.validated.body,actorId:req.user.id})),
 warrantyPolicies:endpoint(()=>service.warrantyPolicies()),
 createWarrantyPolicy:endpoint(req=>service.saveWarrantyPolicy({input:req.validated.body,actorId:req.user.id}),201),
 updateWarrantyPolicy:endpoint(req=>service.saveWarrantyPolicy({id:req.validated.params.id,input:req.validated.body,actorId:req.user.id})),
 customerWarranties:endpoint(req=>service.warranties(req.user.id)),
 customerWarrantyDetail:endpoint(req=>service.warrantyDetail(req.validated.params.id,req.user.id)),
 customerClaims:endpoint(req=>service.customerClaims(req.user.id,req.validated.query)),
 customerCreateClaim:endpoint(req=>service.createClaim({customerId:req.user.id,...req.validated.body,idempotencyKey:key(req)}),201),
 customerClaimDetail:endpoint(req=>service.claimDetail(req.validated.params.id,req.user.id)),
 customerClaimReceived:endpoint(req=>service.confirmClaimReturn({id:req.validated.params.id,customerId:req.user.id,idempotencyKey:key(req)})),
 adminWarranties:endpoint(req=>service.warranties(null)),
 adminClaims:endpoint(req=>service.claims(req.validated.query)),
 adminClaimDetail:endpoint(req=>service.claimDetail(req.validated.params.id)),
 transitionClaim:action=>endpoint(req=>service.transitionClaim({id:req.validated.params.id,actorId:req.user.id,action,...req.validated.body,idempotencyKey:key(req)})),
};
