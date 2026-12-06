const ApiError=require('../utils/api-error');
const service=require('../services/recommendation.service');
const repository=require('../repositories/recommendation.repository');

function context(req){
  const sessionId=req.headers['x-phonehub-session-id'];
  if(!req.user&&(!sessionId||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)))throw new ApiError(400,'A valid anonymous session identifier is required');
  const userId=req.user?.id||null;const effectiveSession=userId?null:sessionId;
  return {userId,sessionId:effectiveSession,actorKey:userId?`u:${userId}`:`s:${effectiveSession}`,personalizationEnabled:req.headers['x-phonehub-personalization']==='enabled'};
}
function wrap(handler){return async(req,res,next)=>{try{await handler(req,res,next);}catch(error){next(error);}};}

const controller={
  track:wrap(async(req,res)=>{const result=await service.recordInteraction(context(req),req.validated.body);res.status(result.accepted?202:200).json({success:true,data:result});}),
  personalized:wrap(async(req,res)=>{const data=await service.personalized(context(req),req.validated.query||{});res.json({success:true,data:{recommendationType:'personalized',...data}});}),
  recent:wrap(async(req,res)=>{const query=req.validated.query||{};const ctx=context(req);let data=await service.recentlyViewed(ctx,query);if(!data.length&&query.productIds){const ids=query.productIds.split(',').filter((id)=>/^[0-9a-f-]{36}$/i.test(id));data=await service.localRecent(ids,query);}res.json({success:true,data});}),
  trending:wrap(async(req,res)=>{const data=await service.trending(req.validated.query||{});res.json({success:true,data:{recommendationType:'trending',personalized:false,products:data}});}),
  continueShopping:wrap(async(req,res)=>{const data=await service.continueShopping(context(req),req.validated.query||{});res.json({success:true,data});}),
  wishlist:wrap(async(req,res)=>{const data=await service.wishlistRecommendations(req.user.id,req.validated.query||{});res.json({success:true,data});}),
  similar:wrap(async(req,res)=>{const data=await service.similar(req.validated.params.productId,req.validated.query||{});res.json({success:true,data});}),
  accessories:wrap(async(req,res)=>{const data=await service.accessoryRecommendations(req.validated.params.productId,{limit:req.validated.query?.limit});res.json({success:true,data});}),
  preferences:wrap(async(req,res)=>{res.json({success:true,data:await service.getPreferences(req.user.id)});}),
  updatePreferences:wrap(async(req,res)=>{res.json({success:true,data:await service.updatePreferences(req.user.id,req.validated.body)});}),
  clearHistory:wrap(async(req,res)=>{await service.clearHistory(context(req));res.json({success:true,message:'Recommendation browsing history cleared'});}),
  adminSettings:wrap(async(req,res)=>{const [settings,stats,associations]=await Promise.all([service.adminSettings(),repository.adminStats(),repository.listAssociations()]);res.json({success:true,data:{settings,stats,associations}});}),
  updateAdminSettings:wrap(async(req,res)=>{res.json({success:true,data:await service.updateAdminSettings(req.validated.body,req.user.id)});}),
  createAssociation:wrap(async(req,res)=>{const association=await repository.createAssociation(req.validated.body,req.user.id);if(!association)throw new ApiError(422,'Both products must be active and different');res.status(201).json({success:true,data:association});}),
  deleteAssociation:wrap(async(req,res)=>{if(!(await repository.deleteAssociation(req.validated.params.id)))throw new ApiError(404,'Recommendation association not found');res.json({success:true});}),
};
module.exports=controller;
