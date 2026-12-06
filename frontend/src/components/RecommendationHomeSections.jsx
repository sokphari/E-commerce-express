import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock3, Heart, Sparkles, Trash2, TrendingUp } from 'lucide-react';
import ProductCard from './ProductCard';
import Notice from './Notice';
import { api, isLocalPersonalizationEnabled, setLocalPersonalizationEnabled } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { money } from '../lib/format';
import { clearRecentProducts, readRecentProductIds, readRecentProducts } from '../lib/recommendations';


function Section({title,subtitle,icon:Icon,products,emptyAction}){
  if(!products?.length)return null;
  return <section className="recommendation-home-section"><header><div><p className="eyebrow"><Icon size={14}/>{subtitle}</p><h2>{title}</h2></div>{emptyAction}</header><div className="recommendation-home-grid">{products.map((product)=><article className="recommendation-home-item" key={product.id}><ProductCard product={product}/>{product.recommendationReason?<small>{product.recommendationReason}</small>:null}{product.withinBudget===true&&product.remainingBudget?<small className="recommendation-budget-hint">${product.remainingBudget} remaining in budget</small>:null}{product.inStock===false?<small className="recommendation-unavailable">Currently unavailable</small>:null}</article>)}</div></section>;
}

export default function RecommendationHomeSections({budget=''}){
  const {user}=useAuth();
  const [enabled,setEnabled]=useState(isLocalPersonalizationEnabled());
  const [recommended,setRecommended]=useState([]);const [recent,setRecent]=useState([]);const [trending,setTrending]=useState([]);const [wishlist,setWishlist]=useState([]);
  const [loading,setLoading]=useState(true);const [error,setError]=useState('');const [notice,setNotice]=useState('');
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{
      const ids=enabled?readRecentProductIds():[];const recentQuery=new URLSearchParams({limit:'8'});if(ids.length)recentQuery.set('productIds',ids.join(','));
      const personalizedQuery=new URLSearchParams({limit:'8'});if(budget)personalizedQuery.set('budget',budget);
      const wishlistQuery=new URLSearchParams({limit:'8'});if(budget)wishlistQuery.set('budget',budget);
      const tasks=[api.getPersonalizedRecommendations(`?${personalizedQuery}`),api.getRecentlyViewedRecommendations(`?${recentQuery}`),api.getTrendingRecommendations('?limit=8')];
      if(user&&enabled)tasks.push(api.getWishlistRecommendations(`?${wishlistQuery}`));
      const [personal,recentResult,trendingResult,wishlistResult]=await Promise.allSettled(tasks);
      if(personal.status==='fulfilled')setRecommended(personal.value.data?.products||[]);else setRecommended([]);
      if(recentResult.status==='fulfilled')setRecent(recentResult.value.data?.length?recentResult.value.data:readRecentProducts());else setRecent(readRecentProducts());
      if(trendingResult.status==='fulfilled')setTrending(trendingResult.value.data?.products||[]);else setTrending([]);
      if(wishlistResult?.status==='fulfilled')setWishlist(wishlistResult.value.data?.products||[]);else setWishlist([]);
      const failed=[personal,recentResult,trendingResult].find((result)=>result.status==='rejected');if(failed)setError(failed.reason.message||'Some recommendations could not be loaded.');
    }finally{setLoading(false);}
  },[user,enabled,budget]);
  useEffect(()=>{
    if(user){let active=true;api.getRecommendationPreferences().then((result)=>{if(!active)return;const value=Boolean(result.data?.personalizationEnabled);setEnabled(value);setLocalPersonalizationEnabled(value);}).catch(()=>{});return()=>{active=false;};}
  },[user]);
  useEffect(()=>{load();},[load]);
  async function toggle(){const next=!enabled;setError('');setNotice('');try{if(user){const result=await api.updateRecommendationPreferences({personalizationEnabled:next});setEnabled(Boolean(result.data?.personalizationEnabled));setLocalPersonalizationEnabled(Boolean(result.data?.personalizationEnabled));}else{setLocalPersonalizationEnabled(next);setEnabled(next);}setNotice(next?'Personalized recommendations are enabled.':'Personalized recommendations are disabled.');}catch(e){setError(e.message||'Could not update recommendation preferences.');}}
  async function clearHistory(){try{if(enabled)await api.clearRecommendationHistory();clearRecentProducts();setRecent([]);setNotice('Your browsing history has been cleared. Orders and saved items are unchanged.');}catch(e){setError(e.message||'Could not clear browsing history.');}}
  const recentIds=new Set(recent.map((p)=>p.id));const personalized= recommended.filter((p)=>!recentIds.has(p.id));
  const excluded=new Set([...recentIds,...personalized.map((p)=>p.id)]);const trendItems=trending.filter((p)=>!excluded.has(p.id));
  if(loading&&!recommended.length&&!recent.length&&!trending.length)return <section className="recommendation-home-loading" aria-label="Loading recommendations"><div/><div/><div/></section>;
  return <section className="recommendation-home">
    <header className="recommendation-welcome"><div><p className="eyebrow"><Sparkles size={15}/>Shopping suggestions</p><h2>{user?`Welcome back, ${user.firstName}.`:'Find picks for you.'}</h2><p>{enabled?'Suggestions are informed by activity you allowed.':'Explore the store, or enable optional personalization for more relevant picks.'}</p>{budget?<strong className="recommendation-active-budget">Your shopping budget · {money(budget)}</strong>:null}</div><div className="recommendation-consent"><label><input type="checkbox" checked={enabled} onChange={toggle}/>Use my activity for personalized recommendations</label><Link to={user?'/account/preferences':'/login'}>{user?'Privacy settings':'Sign in to save preferences'}</Link></div></header>
    {error?<Notice tone="danger">{error}</Notice>:null}{notice?<Notice>{notice}</Notice>:null}
    <Section title="Recommended for you" subtitle={recommended.length&&enabled?'Based on your permitted interests':'Selected from available products'} icon={Sparkles} products={personalized} />
    <Section title="Continue shopping" subtitle="Your recent browsing" icon={Clock3} products={recent.slice(0,4)} emptyAction={recent.length?<button className="recommendation-text-action" type="button" onClick={clearHistory}><Trash2 size={14}/>Clear history</button>:null}/>
    {user&&enabled?<Section title="Inspired by your wishlist" subtitle="Alternatives to saved products" icon={Heart} products={wishlist.filter((p)=>!excluded.has(p.id)).slice(0,4)}/>:null}
    <Section title="Trending now" subtitle="Recent real customer activity" icon={TrendingUp} products={trendItems.slice(0,4)}/>
  </section>;
}
