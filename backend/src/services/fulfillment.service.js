const repo=require("../repositories/fulfillment.repository");
const {getPagination,buildPaginationMeta}=require("../utils/pagination");
function paged(result,query){const p=getPagination(query);return{data:result.rows,pagination:buildPaginationMeta({page:p.page,limit:p.limit,total:result.total})};}
module.exports={
  stats:()=>repo.getStats(),
  queue:async(query)=>paged(await repo.listQueue({...query,...getPagination(query)}),query),
  startPicking:(id,actor,key)=>repo.startPicking(id,actor,key),
  updatePick:(input)=>repo.updatePickItem(input),
  completePicking:(id,actor,key)=>repo.completePicking(id,actor,key),
  pack:(id,actor,key,input)=>repo.pack(id,actor,key,input),
  fulfillment:(id)=>repo.fulfillmentDetailFromPool(id),
  createShipment:(input)=>repo.createShipment(input),
  shipments:async(query)=>paged(await repo.listShipments({...query,...getPagination(query)}),query),
  shipment:(id)=>repo.shipmentDetail(id),assignDriver:(input)=>repo.assignDriver(input),dispatch:(input)=>repo.dispatch(input),
  outForDelivery:(input)=>repo.setOutForDelivery(input),deliver:(input)=>repo.recordDelivery(input),failDelivery:(input)=>repo.failDelivery(input),
  retry:(input)=>repo.retryDelivery(input),requestWarehouseReturn:(input)=>repo.requestWarehouseReturn(input),
  confirmWarehouseReturn:(input)=>repo.confirmWarehouseReturn(input),cancelShipment:(input)=>repo.cancelShipment(input),
  createDriver:(input,actor)=>repo.createDriver(input,actor),drivers:async(query)=>paged(await repo.listDrivers({...query,...getPagination(query)}),query),
  driver:(id)=>repo.getDriver(id),updateDriver:(id,input,actor)=>repo.updateDriver(id,input,actor),driverStatus:(id,status,actor)=>repo.setDriverStatus(id,status,actor),
  collectCod:(input)=>repo.collectCod(input),collections:async(query)=>paged(await repo.listCodCollections({...query,...getPagination(query)}),query),
  createSettlement:(input)=>repo.createSettlement(input),confirmSettlement:(input)=>repo.confirmSettlement(input),
  settlements:async(query)=>paged(await repo.listSettlements({...query,...getPagination(query)}),query),
  tracking:(orderId,userId)=>repo.customerTracking(orderId,userId),
};
