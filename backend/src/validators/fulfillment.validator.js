const { z } = require("zod");
const uuid=z.string().uuid();
const pagination=z.object({search:z.string().trim().max(120).optional(),status:z.string().trim().max(40).optional(),sort:z.enum(["newest","oldest","name"]).optional(),page:z.coerce.number().int().positive().optional(),limit:z.coerce.number().int().positive().max(100).optional(),driverId:uuid.optional(),fromDate:z.string().date().optional(),toDate:z.string().date().optional()}).refine(x=>!x.fromDate||!x.toDate||x.fromDate<=x.toDate,{message:"fromDate must be on or before toDate"});
const paramsId=z.object({id:uuid});
const fulfillmentIdSchema=z.object({body:z.object({}).optional(),params:paramsId,query:z.object({}).optional()});
const orderParams=z.object({orderId:uuid});
const shipmentParams=z.object({shipmentId:uuid});
const itemParams=z.object({id:uuid,itemId:uuid});
const note=z.string().trim().min(3).max(500);
const reason=z.string().trim().min(3).max(500);
const keyBody=(body)=>body;
function schema(body,params=paramsId,query=z.object({}).optional()) { return z.object({body,params,query}); }
const empty= z.object({}).default({});
const startPicking=schema(empty,orderParams);
const actionShipmentSchema=schema(empty,shipmentParams);
const updatePick=schema(z.object({pickedQuantity:z.coerce.number().int().min(0).optional(),warehouseLocation:z.string().trim().max(120).optional(),inspectionStatus:z.enum(["PENDING","PASSED","FAILED"]).optional(),productCondition:z.enum(["NEW","OPEN_BOX","DAMAGED","DEFECTIVE"]).optional(),inspectionNotes:z.string().trim().max(1000).optional()}).refine((x)=>Object.keys(x).length>0),itemParams);
const packInput=schema(z.object({packageCount:z.coerce.number().int().positive().max(100).default(1),packageWeightKg:z.coerce.number().nonnegative().max(1000).optional(),notes:z.string().trim().max(1000).optional()}));
const createShipment=schema(z.object({fulfillmentId:uuid,deliveryMethod:z.string().trim().min(2).max(40).default("STANDARD"),deliveryProvider:z.string().trim().max(120).optional(),trackingNumber:z.string().trim().max(120).optional(),deliveryInstructions:z.string().trim().max(1000).optional(),estimatedDeliveryAt:z.string().datetime().optional()}),z.object({}).optional());
const assignDriver=schema(z.object({driverId:uuid,reason:z.string().trim().min(3).max(500).optional(),instructions:z.string().trim().max(1000).optional(),estimatedDeliveryAt:z.string().datetime().optional()}),shipmentParams);
const deliver=schema(z.object({recipientName:z.string().trim().min(1).max(150),confirmationCode:z.string().trim().max(32).optional(),notes:z.string().trim().max(1000).optional()}),shipmentParams);
const failDelivery=schema(z.object({failureReason:z.enum(["CUSTOMER_UNAVAILABLE","INCORRECT_ADDRESS","REFUSED","UNABLE_TO_PAY_COD","UNABLE_TO_CONTACT","VEHICLE_PROBLEM","PACKAGE_DAMAGED","OTHER"]),notes:z.string().trim().max(1000).optional(),nextAction:z.enum(["RETRY","REASSIGN","RETURN_TO_WAREHOUSE"]).optional(),rescheduledAt:z.string().datetime().optional()}),shipmentParams);
const retry=schema(z.object({rescheduledAt:z.string().datetime().optional(),reason}),shipmentParams);
const returnRequest=schema(z.object({reason}),shipmentParams);
const warehouseReceipt=schema(z.object({reason,items:z.array(z.object({orderItemId:uuid,quantity:z.coerce.number().int().positive(),condition:z.enum(["SELLABLE","OPEN_BOX","DAMAGED","DEFECTIVE"]),restockEligible:z.boolean(),reason:z.string().trim().min(3).max(500)})).min(1)}),shipmentParams);
const cancelShipment=schema(z.object({reason}),shipmentParams);
const driverCreate=schema(z.object({driverReference:z.string().trim().min(2).max(60),displayName:z.string().trim().min(2).max(150),phone:z.string().trim().min(5).max(30),providerName:z.string().trim().max(120).optional(),driverType:z.enum(["INTERNAL","EXTERNAL"]).default("INTERNAL")}),z.object({}).optional());
const driverUpdate=schema(z.object({displayName:z.string().trim().min(2).max(150).optional(),phone:z.string().trim().min(5).max(30).optional(),providerName:z.string().trim().max(120).optional(),driverType:z.enum(["INTERNAL","EXTERNAL"]).optional()}).refine((x)=>Object.keys(x).length>0));
const driverStatus=schema(z.object({status:z.enum(["ACTIVE","INACTIVE"])}));
const codCollect=schema(z.object({amount:z.coerce.number().positive(),reference:z.string().trim().min(2).max(120),method:z.string().trim().min(2).max(40),evidenceNote:z.string().trim().max(1000).optional()}),shipmentParams);
const settlementCreate=schema(z.object({collectionIds:z.array(uuid).min(1).max(100),receivedAmount:z.coerce.number().nonnegative(),note:z.string().trim().max(1000).optional()}),z.object({}).optional());
const settlementConfirm=schema(z.object({note:z.string().trim().max(1000).optional()}),paramsId);

module.exports={paginationSchema:schema(empty,z.object({}).optional(),pagination),fulfillmentIdSchema,actionShipmentSchema,startPickingSchema:startPicking,updatePickSchema:updatePick,packSchema:packInput,
  createShipmentSchema:createShipment,assignDriverSchema:assignDriver,deliverSchema:deliver,failDeliverySchema:failDelivery,retrySchema:retry,
  returnRequestSchema:returnRequest,warehouseReceiptSchema:warehouseReceipt,cancelShipmentSchema:cancelShipment,driverCreateSchema:driverCreate,
  driverUpdateSchema:driverUpdate,driverStatusSchema:driverStatus,codCollectSchema:codCollect,settlementCreateSchema:settlementCreate,settlementConfirmSchema:settlementConfirm};
