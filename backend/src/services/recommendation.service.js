const crypto = require('node:crypto');
const ApiError = require('../utils/api-error');
const repo = require('../repositories/recommendation.repository');
const productRepo = require('../repositories/product.repository');
const {sanitizeProduct}=require('../utils/product');
const { getRedisClient } = require('../config/redis');

const MAX_DAILY_EVENTS = 120;
function idsFrom(value) { if (Array.isArray(value)) return value; if (typeof value === 'string') { try { const parsed=JSON.parse(value); return Array.isArray(parsed)?parsed:[]; } catch { return []; } } return []; }
async function cachedSignals(actorKey, userId, sessionId, settings) {
  const key=`recommendation:profile:${crypto.createHash('sha256').update(actorKey).digest('hex')}`;
  try { const {client,ready}=getRedisClient(); await ready; const cached=await client.get(key); if(cached)return JSON.parse(cached); } catch { /* Redis is an optional accelerator. */ }
  const profile=await repo.profileSignals({userId,sessionId,actorKey});
  try { const {client,ready}=getRedisClient(); await ready; await client.setEx(key,60,JSON.stringify(profile)); } catch { /* Use PostgreSQL result without cache. */ }
  return profile;
}
async function invalidateProfile(actorKey) {
  if (!actorKey) return;
  try { const {client,ready}=getRedisClient(); await ready; await client.del(`recommendation:profile:${crypto.createHash('sha256').update(actorKey).digest('hex')}`); } catch { /* Cache invalidation is best-effort; the short TTL bounds staleness. */ }
}
function mapProfile(rows, preferences={}) {
  preferences ||= {};
  const categories=new Map(),brands=new Map(),products=new Set();
  for(const row of rows){if(row.kind==='category')categories.set(row.id,Number(row.score));if(row.kind==='brand')brands.set(row.id,Number(row.score));if(row.kind==='product')products.add(row.id);}
  for(const id of idsFrom(preferences.preferred_category_ids))categories.set(id,(categories.get(id)||0)+100);
  for(const id of idsFrom(preferences.preferred_brand_ids))brands.set(id,(brands.get(id)||0)+100);
  return {categories,brands,products};
}
function normalizeAttribute(value){
  const normalized=String(value||'').trim().toLowerCase().replace(/\s+/g,' ');
  const match=normalized.match(/^([0-9]+(?:\.[0-9]+)?)\s*(tb|gb|mb|kb|kg|g|mg|cm|mm|m|ghz|mhz|khz|hz|kw|w|mah|inches|inch)?$/);
  if(!match)return normalized;
  const factors={tb:['storage',1024],gb:['storage',1],mb:['storage',1/1024],kb:['storage',1/(1024*1024)],kg:['mass',1000],g:['mass',1],mg:['mass',0.001],m:['length',1000],cm:['length',10],mm:['length',1],ghz:['frequency',1000000000],mhz:['frequency',1000000],khz:['frequency',1000],hz:['frequency',1],kw:['power',1000],w:['power',1],mah:['battery',1],inch:['display',1],inches:['display',1]};
  const unit=match[2];if(!unit)return `${Number(match[1])}`;
  const [dimension,factor]=factors[unit];return `${dimension}:${(Number(match[1])*factor).toFixed(6).replace(/0+$/,'').replace(/\.$/,'')}`;
}
function decimalCents(value){const match=String(value??'').match(/^(\d+)(?:\.(\d{1,2}))?$/);return match?BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0')):null;}
function formatCents(value){return `${value/100n}.${String(value%100n).padStart(2,'0')}`;}
function rankCandidates(candidates, profile, {budget,limit=8,excludeIds=[],specPreferences=[]}={}) {
  const budgetValue=budget===undefined||budget===null?null:decimalCents(budget);
  const eligible=candidates.filter((p)=>{const price=decimalCents(p.min_effective_price);return !excludeIds.includes(p.id)&&Number(p.total_stock_quantity)>0&&Number(p.active_variant_count)>0&&(budgetValue===null||(price!==null&&price<=budgetValue));});
  const maxCategory=Math.max(1,...profile.categories.values()),maxBrand=Math.max(1,...profile.brands.values());
  const scored=eligible.map((p)=>{
    const category=profile.categories.get(p.category_id)||0,brand=profile.brands.get(p.brand_id)||0;
    const categoryScore=category/maxCategory*35,brandScore=brand/maxBrand*25;
    const candidateSpecs=Array.isArray(p.specifications)?p.specifications:[];
    const specMatches=specPreferences.filter((preferred)=>candidateSpecs.some((spec)=>spec.code===preferred.code&&normalizeAttribute(spec.value)===normalizeAttribute(preferred.value))).length;
    const specScore=Math.min(24,specMatches*6);
    const preferenceScore=Math.min(24,categoryScore+brandScore+specScore);
    const rating=Number(p.average_rating||0),ratingScore=rating?Math.min(8,rating*1.6):0;
    const popularity=Math.min(8,Math.log2(1+Number(p.recent_interactors||0))*2);
    const priceScore=budget?Math.max(0,12-(Number(budget)-Number(p.min_effective_price))/Math.max(Number(budget),1)*12):0;
    const priceCents=decimalCents(p.min_effective_price);const fitsBudget=budgetValue===null?null:priceCents!==null&&priceCents<=budgetValue;
    const reason=fitsBudget===true&&preferenceScore<5?'Within your selected budget':brandScore>=15?'Matches a brand you prefer':specScore>0?'Similar specifications':categoryScore>=15?'Based on your category interests':profile.products.size?'Based on your recent browsing':Number(p.recent_interactors)>0?'Popular with shoppers':'Available in our catalog';
    return {...p,_score:preferenceScore+ratingScore+popularity+priceScore,recommendationReason:reason,withinBudget:fitsBudget,remainingBudget:budgetValue!==null&&priceCents!==null?formatCents(budgetValue-priceCents):null};
  });
  scored.sort((a,b)=>b._score-a._score||String(a.id).localeCompare(String(b.id)));
  const output=[],brandCounts=new Map(),categoryCounts=new Map();
  for(const p of scored){if(output.length>=limit)break;const b=p.brand_id||'',c=p.category_id||'';if((brandCounts.get(b)||0)>=3||(categoryCounts.get(c)||0)>=5)continue;output.push(p);brandCounts.set(b,(brandCounts.get(b)||0)+1);categoryCounts.set(c,(categoryCounts.get(c)||0)+1);}
  return output.map(({_score,...product})=>({...sanitizeProduct(product),variants:product.variants||[],effectivePrice:product.min_effective_price,recommendationReason:product.recommendationReason,withinBudget:product.withinBudget,remainingBudget:product.remainingBudget,inStock:true,availableQuantity:Number(product.total_stock_quantity||0),recentInteractors:Number(product.recent_interactors||0)}));
}

async function recordInteraction(context,input) {
  const settings=await repo.getSettings();if(!settings.enabled)return {accepted:false,reason:'Recommendations are disabled'};
  if(context.userId){const pref=await repo.getPreferences(context.userId);if(!pref.personalization_enabled)return {accepted:false,reason:'Personalization is disabled'};}
  else if(!context.personalizationEnabled)return {accepted:false,reason:'Guest personalization is disabled'};
  const count=await repo.actorEventCount(context.actorKey);if(count>=MAX_DAILY_EVENTS)throw new ApiError(429,'Interaction limit reached for today');
  const result=await repo.track({...context,...input});if(result.accepted)await invalidateProfile(context.actorKey);return result;
}

async function personalized(context,query={}) {
  const settings=await repo.getSettings();const limit=Math.min(query.limit||settings.max_results,settings.max_results);
  const preference=context.userId?await repo.getPreferences(context.userId):null;
  const enabled=settings.enabled&&(context.userId?preference.personalization_enabled:Boolean(context.personalizationEnabled));
  const budget=query.budget??(preference?.budget_saved_by_choice?preference.saved_budget:null);
  const signals=enabled?await cachedSignals(context.actorKey,context.userId,context.sessionId,settings):[];
  const profile=mapProfile(signals,enabled?preference:null);
  const profileIds=[...profile.products].slice(0,5);const specRows=await repo.specificationsForProducts(profileIds);const specCounts=new Map();for(const row of specRows){const code=String(row.spec_key).toLowerCase().replace(/[^a-z0-9]+/g,'_');const key=`${code}:${normalizeAttribute(row.spec_value)}`;specCounts.set(key,{code,value:row.spec_value,count:(specCounts.get(key)?.count||0)+1});}const specPreferences=[...specCounts.values()].sort((a,b)=>b.count-a.count).slice(0,6);
  const candidates=await repo.getCandidates({budget,categoryId:query.categoryId,excludeIds:query.excludeProductId?[query.excludeProductId]:[],limit:180});
  let products=rankCandidates(candidates,profile,{budget,limit:Math.min(limit+8,24),excludeIds:query.excludeProductId?[query.excludeProductId]:[],specPreferences});
  if(context.userId){
    const purchased=new Set(await repo.purchasedProductIds(context.userId));
    products=products.filter((product)=>!purchased.has(product.id)||/accessor|case|charger|cable|earbud|consumable/i.test(`${product.category?.name||''} ${product.category?.slug||''}`)).slice(0,limit);
  } else products=products.slice(0,limit);
  return {personalized:enabled&&signals.length>0,products};
}

async function recentlyViewed(context,{limit=8}={}) {
  const maximum=Math.min(limit,24);
  if(context.userId){const p=await repo.getPreferences(context.userId);if(!p.personalization_enabled)return [];}
  else if(!context.personalizationEnabled)return [];
  const rows=await repo.getRecentlyViewed(context.actorKey,maximum);
  return rows.map((p)=>({...sanitizeProduct(p),viewedAt:p.viewed_at,inStock:Number(p.total_stock_quantity)>0,availableQuantity:Number(p.total_stock_quantity||0)}));
}

async function localRecent(ids,{limit=8}={}){return repo.getProductsByIds([...new Set(ids)].slice(0,Math.min(limit,24))).then(rows=>rows.map((p)=>({...sanitizeProduct(p),inStock:Number(p.total_stock_quantity)>0,availableQuantity:Number(p.total_stock_quantity||0)})));}

async function trending({limit=8}={}) {const s=await repo.getSettings();const products=await repo.trending({limit:Math.min(limit,s.max_results),windowDays:s.trending_window_days});return products.map((p)=>({...sanitizeProduct(p),inStock:Number(p.total_stock_quantity)>0,availableQuantity:Number(p.total_stock_quantity||0),recommendationReason:'Trending with shoppers'}));}

async function similar(productId,{limit=8,budget}={}) {
  const product=await productRepo.findById(productId);if(!product||product.status!=='ACTIVE'||product.deleted_at)throw new ApiError(404,'Product not found');
  const candidates=await repo.getCandidates({limit:180,budget,categoryId:product.category_id||undefined,excludeIds:[productId]});
  const ownSpecs=await productRepo.listSpecifications(productId);const specPreferences=ownSpecs.map((s)=>({code:String(s.spec_key).toLowerCase().replace(/[^a-z0-9]+/g,'_'),value:s.spec_value}));
  const profile={categories:new Map(product.category_id?[[product.category_id,1]]:[]),brands:new Map(product.brand_id?[[product.brand_id,1]]:[]),products:new Set([productId])};
  return rankCandidates(candidates,profile,{budget,limit,excludeIds:[productId],specPreferences}).map((p)=>({...p,recommendationReason:p.brandId===product.brand_id?'Same brand and category':'Similar category and specifications'}));
}

async function wishlistRecommendations(userId,{limit=8,budget}={}) {
  const pref=await repo.getPreferences(userId);if(!pref.personalization_enabled)return {personalized:false,products:[]};
  const ids=await repo.listWishlistProductIds(userId);if(!ids.length)return {personalized:true,products:[]};
  const signals=await repo.profileSignals({userId,actorKey:`u:${userId}`});const profile=mapProfile(signals,pref);
  const candidates=await repo.getCandidates({limit:180,budget,excludeIds:ids});
  return {personalized:true,products:rankCandidates(candidates,profile,{budget,limit,excludeIds:ids}).map((p)=>({...p,recommendationReason:'An alternative based on your wishlist'}))};
}

async function continueShopping(context,{limit=8}={}) {
  const recent=await recentlyViewed(context,{limit});
  const products=recent.filter((p)=>Number(p.totalStockQuantity)>0).map((p)=>({...p,recommendationReason:'Recently viewed'}));
  return {products,unavailable:recent.filter((p)=>Number(p.totalStockQuantity)<=0)};
}

async function accessoryRecommendations(productId,{limit=8}={}) {
  const settings=await repo.getSettings();
  const bought=await repo.frequentlyBought(productId,settings.minimum_association_orders,limit);
  if(bought.length)return {type:'frequently_bought_together',label:'Frequently bought together',products:bought.map((p)=>({...sanitizeProduct(p),associationSupport:Number(p.association_support)}))};
  const configured=await repo.configuredRelated(productId,'COMPLEMENTARY',limit);
  if(configured.length)return {type:'related_accessories',label:'Related accessories',products:configured.map(sanitizeProduct)};
  const product=await productRepo.findById(productId);
  if(!product||product.status!=='ACTIVE'||product.deleted_at)throw new ApiError(404,'Product not found');
  const related=await productRepo.getRecommendations(productId,[]);
  return {type:'related_accessories',label:'Related accessories',products:related.filter((p)=>p.recommendation_type==='compatible').slice(0,limit).map(sanitizeProduct)};
}

async function getPreferences(userId){const p=await repo.getPreferences(userId);return {personalizationEnabled:p.personalization_enabled,preferredBrandIds:idsFrom(p.preferred_brand_ids),preferredCategoryIds:idsFrom(p.preferred_category_ids),savedBudget:p.budget_saved_by_choice?p.saved_budget:null,budgetSavedByChoice:p.budget_saved_by_choice};}
async function updatePreferences(userId,input){if((input.preferredBrandIds||input.preferredCategoryIds)&&!(await repo.preferenceEntitiesExist({brandIds:input.preferredBrandIds||[],categoryIds:input.preferredCategoryIds||[]})))throw new ApiError(422,'Choose active brands and categories only');if(input.savedBudget!==undefined&&!input.budgetSavedByChoice)throw new ApiError(422,'Saving a budget requires explicit budgetSavedByChoice consent');const saved=await repo.updatePreferences(userId,input);await invalidateProfile(`u:${userId}`);return getPreferences(userId);}
async function clearHistory(context){await repo.clearHistory(context.actorKey);await invalidateProfile(context.actorKey);}
async function adminSettings(){return repo.getSettings();}
async function updateAdminSettings(input,actorId){return repo.updateSettings(input,actorId);}

module.exports={recordInteraction,personalized,recentlyViewed,localRecent,trending,similar,wishlistRecommendations,continueShopping,accessoryRecommendations,getPreferences,updatePreferences,clearHistory,adminSettings,updateAdminSettings,rankCandidates,mapProfile,normalizeAttribute,decimalCents};
