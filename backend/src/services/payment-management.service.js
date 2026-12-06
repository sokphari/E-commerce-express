const ApiError=require("../utils/api-error");
const {getPagination,buildPaginationMeta}=require("../utils/pagination");
const repo=require("../repositories/payment-management.repository");
function wrap(work){return async(...args)=>{try{return await work(...args);}catch(error){if(error.statusCode)throw new ApiError(error.statusCode,error.message);throw error;}};}
function pageResult(result,query){const p=getPagination(query);return{data:result.rows,pagination:buildPaginationMeta({page:p.page,limit:p.limit,total:result.total})};}
module.exports={
 stats:wrap(q=>repo.stats(q)),
 transactions:wrap(async q=>pageResult(await repo.listTransactions({...q,...getPagination(q)}),q)),
 payment:wrap(async id=>{const p=await repo.findPayment(id);if(!p)throw new ApiError(404,"Payment not found");return p;}),
 verifications:wrap(async q=>pageResult(await repo.verificationQueue({...q,...getPagination(q)}),q)),
 reviewVerification:wrap((input)=>repo.reviewVerification(input)),
 customerPayments:wrap(async(orderId,userId)=>repo.customerPayments(orderId,userId)),
 verificationEvidence:wrap(async(id,userId)=>{const r=await repo.verificationEvidence(id,userId);if(!r)throw new ApiError(404,"Payment evidence not found");return r;}),
 customerPaymentQrKey:wrap(async(id,userId)=>{const key=await repo.customerPaymentQrKey(id,userId);if(!key)throw new ApiError(404,"Payment QR image not found");return key;}),
 submitVerification:wrap((input)=>repo.submitVerification(input)),
 refunds:wrap(async q=>pageResult(await repo.listRefunds({...q,...getPagination(q)}),q)),
 refund:wrap(async id=>{const r=await repo.getRefund(id);if(!r)throw new ApiError(404,"Refund not found");return r;}),
 createRefund:wrap(input=>repo.createRefund(input)),
 transitionRefund:wrap(input=>repo.transitionRefund(input)),
 methods:wrap(()=>repo.listMethods()),
 updateMethod:wrap(input=>repo.updateMethod(input)),
 reconciliations:wrap(async q=>pageResult(await repo.listReconciliations({...q,...getPagination(q)}),q)),
 reconciliation:wrap(async id=>{const r=await repo.getReconciliation(id);if(!r)throw new ApiError(404,"Reconciliation not found");return r;}),
 createReconciliation:wrap(input=>repo.createReconciliation(input)),
 addReconciliationItem:wrap(input=>repo.addReconciliationItem(input)),
 completeReconciliation:wrap(input=>repo.completeReconciliation(input)),
 resolveReconciliationItem:wrap(input=>repo.resolveReconciliationItem(input)),
 receipt:wrap(async(id,userId)=>{const r=await repo.receipt(id,userId);if(!r)throw new ApiError(404,"Payment not found");return r;}),
};
