const service=require("../services/fulfillment.service");
function camel(value){
  if(Array.isArray(value))return value.map(camel);
  if(value&&typeof value==="object"&&!(value instanceof Date)){return Object.fromEntries(Object.entries(value).map(([key,v])=>[key.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),camel(v)]));}
  return value;
}
function key(req){const value=req.get("Idempotency-Key");if(!value||!/^[0-9a-f-]{36}$/i.test(value))throw Object.assign(new Error("A UUID Idempotency-Key header is required"),{statusCode:400});return value;}
function endpoint(work,{status=200,message="Fulfillment operation completed",includePagination=false}={}){return async(req,res,next)=>{try{const result=await work(req);const data=includePagination?camel(result.data):camel(result);res.status(status).json({success:true,message,data,...(includePagination?{pagination:result.pagination}:{})});}catch(error){next(error);}};}
module.exports={
  stats:endpoint(()=>service.stats()),
  queue:endpoint(req=>service.queue(req.validated.query),{includePagination:true}),
  startPicking:endpoint(req=>service.startPicking(req.validated.params.orderId,req.user.id,key(req)),{status:200,message:"Picking started"}),
  fulfillment:endpoint(req=>service.fulfillment(req.validated.params.id)),
  updatePick:endpoint(req=>service.updatePick({fulfillmentId:req.validated.params.id,itemId:req.validated.params.itemId,actorId:req.user.id,...req.validated.body})),
  completePicking:endpoint(req=>service.completePicking(req.validated.params.id,req.user.id,key(req)),{message:"Picking completed"}),
  pack:endpoint(req=>service.pack(req.validated.params.id,req.user.id,key(req),req.validated.body),{message:"Fulfillment packed"}),
  shipments:endpoint(req=>service.shipments(req.validated.query),{includePagination:true}),
  createShipment:endpoint(req=>service.createShipment({...req.validated.body,actorId:req.user.id,key:key(req)}),{status:201,message:"Shipment created"}),
  shipment:endpoint(req=>service.shipment(req.validated.params.id)),
  assign:endpoint(req=>service.assignDriver({shipmentId:req.validated.params.shipmentId,driverId:req.validated.body.driverId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Delivery assignment recorded"}),
  dispatch:endpoint(req=>service.dispatch({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Shipment dispatched"}),
  outForDelivery:endpoint(req=>service.outForDelivery({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req)}),{message:"Shipment marked out for delivery"}),
  deliver:endpoint(req=>service.deliver({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Delivery recorded"}),
  failDelivery:endpoint(req=>service.failDelivery({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Failed delivery attempt recorded"}),
  retry:endpoint(req=>service.retry({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Delivery retry scheduled"}),
  returnWarehouse:endpoint(req=>service.requestWarehouseReturn({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Warehouse return requested"}),
  confirmReturn:endpoint(req=>service.confirmWarehouseReturn({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Warehouse receipt and inventory disposition recorded"}),
  cancelShipment:endpoint(req=>service.cancelShipment({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"Undispatched shipment cancelled"}),
  drivers:endpoint(req=>service.drivers(req.validated.query),{includePagination:true}),
  createDriver:endpoint(req=>service.createDriver(req.validated.body,req.user.id),{status:201,message:"Driver profile created"}),
  driver:endpoint(req=>service.driver(req.validated.params.id)),
  updateDriver:endpoint(req=>service.updateDriver(req.validated.params.id,req.validated.body,req.user.id)),
  driverStatus:endpoint(req=>service.driverStatus(req.validated.params.id,req.validated.body.status,req.user.id)),
  collections:endpoint(req=>service.collections(req.validated.query),{includePagination:true}),
  collectCod:endpoint(req=>service.collectCod({shipmentId:req.validated.params.shipmentId,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"COD collection recorded and payment audit updated"}),
  settlements:endpoint(req=>service.settlements(req.validated.query),{includePagination:true}),
  createSettlement:endpoint(req=>service.createSettlement({actorId:req.user.id,key:key(req),...req.validated.body}),{status:201,message:"COD settlement batch created"}),
  confirmSettlement:endpoint(req=>service.confirmSettlement({id:req.validated.params.id,actorId:req.user.id,key:key(req),...req.validated.body}),{message:"COD settlement verified"}),
  tracking:endpoint(req=>service.tracking(req.validated.params.id,req.user.id)),
};
