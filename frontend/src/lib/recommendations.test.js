import test from "node:test";
import assert from "node:assert/strict";
import { clearRecentProducts, readRecentProductIds, readRecentProducts, rememberRecentProduct, RECENT_PRODUCT_IDS_KEY, RECENT_PRODUCTS_KEY } from "./recommendations.js";

function memoryStorage(){
  const values=new Map();
  return {getItem:(key)=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:(key)=>values.delete(key)};
}

test("session recently-viewed records stay ordered, deduplicated, and capped without the current product",()=>{
  const storage=memoryStorage();
  for(let index=0;index<10;index+=1)rememberRecentProduct({id:`p${index}`,name:`Product ${index}`},storage);
  rememberRecentProduct({id:"p8",name:"Updated Product 8"},storage);

  assert.equal(readRecentProductIds(storage).length,8);
  assert.equal(readRecentProductIds(storage)[0],"p8");
  assert.equal(readRecentProducts("p8",storage).length,7);
  assert.equal(readRecentProducts("p8",storage).some((product)=>product.id==="p8"),false);
  assert.equal(JSON.parse(storage.getItem(RECENT_PRODUCT_IDS_KEY)).length,8);
  assert.equal(JSON.parse(storage.getItem(RECENT_PRODUCTS_KEY)).length,8);
});

test("clearing recent products removes both local history representations",()=>{
  const storage=memoryStorage();
  rememberRecentProduct({id:"p1",name:"Phone"},storage);
  clearRecentProducts(storage);
  assert.deepEqual(readRecentProductIds(storage),[]);
  assert.deepEqual(readRecentProducts(undefined,storage),[]);
});
