export const RECENT_PRODUCT_IDS_KEY = "phonehub.recentlyViewedProductIds";
export const RECENT_PRODUCTS_KEY = "phonehub.recentlyViewedProducts";

function getStorage(storage) {
  try { return storage || globalThis.sessionStorage; } catch { return null; }
}

export function readRecentProductIds(storage) {
  try {
    const current=getStorage(storage);
    const values=JSON.parse(current?.getItem(RECENT_PRODUCT_IDS_KEY)||"[]");
    return Array.isArray(values)?[...new Set(values.filter((id)=>typeof id==="string"))].slice(0,8):[];
  } catch { return []; }
}

export function rememberRecentProduct(product, storage) {
  if(!product?.id)return [];
  try {
    const current=getStorage(storage);if(!current)return [];
    const ids=readRecentProductIds(current).filter((id)=>id!==product.id);
    current.setItem(RECENT_PRODUCT_IDS_KEY,JSON.stringify([product.id,...ids].slice(0,8)));
    const stored=JSON.parse(current.getItem(RECENT_PRODUCTS_KEY)||"[]");
    const snapshots=Array.isArray(stored)?stored.filter((item)=>item?.id&&item.id!==product.id):[];
    current.setItem(RECENT_PRODUCTS_KEY,JSON.stringify([product,...snapshots].slice(0,8)));
    return ids.slice(0,8);
  } catch { return []; }
}

export function readRecentProducts(excludeId, storage) {
  try {
    const current=getStorage(storage);
    const values=JSON.parse(current?.getItem(RECENT_PRODUCTS_KEY)||"[]");
    if(!Array.isArray(values))return [];
    const seen=new Set();
    return values.filter((item)=>item?.id&&item.id!==excludeId&&!seen.has(item.id)&&seen.add(item.id)).slice(0,8);
  } catch { return []; }
}

export function clearRecentProducts(storage) {
  try {
    const current=getStorage(storage);if(!current)return;
    current.removeItem(RECENT_PRODUCT_IDS_KEY);
    current.removeItem(RECENT_PRODUCTS_KEY);
  } catch { /* Session-only browsing history is optional. */ }
}
