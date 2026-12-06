import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { BatteryCharging, Camera, Cpu, ExternalLink, Flag, GitCompareArrows, Heart, MemoryStick, Radio, ShoppingCart, Smartphone, Speaker, Star, SwatchBook, Zap, Bluetooth, Droplets, Cable, PlugZap, ThumbsUp } from "lucide-react";
import Button from "../components/Button";
import Notice from "../components/Notice";
import ProductCard from "../components/ProductCard";
import ProductThumb from "../components/ProductThumb";
import StarRating from "../components/StarRating";
import { api, isLocalPersonalizationEnabled, setLocalPersonalizationEnabled } from "../api/client";
import { fallbackProducts } from "../data/fallbackProducts";
import { money } from "../lib/format";
import { useAuth } from "../hooks/useAuth";
import { useComparison } from "../context/ComparisonContext";
import { rememberRecentProduct, readRecentProducts } from "../lib/recommendations";

function getColorValue(color) {
  const normalized = String(color || "").toLowerCase();
  const map = { black: "#111827", white: "#f8fafc", silver: "#cbd5e1", blue: "#2563eb", navy: "#172554", red: "#dc2626", purple: "#8b5cf6", gold: "#d97706", starlight: "#f5efe6", ultramarine: "#3b82f6", aqua: "#14b8a6" };
  const matched = Object.keys(map).find((key) => normalized.includes(key));
  return matched ? map[matched] : "#0f766e";
}

function normalizeKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function getSpecValue(product, variant, keys) {
  const specs = product?.specifications || product?.specs || [];
  const wanted = keys.map(normalizeKey);
  let specValue = "";
  if (Array.isArray(specs)) {
    const match = specs.find((spec) => wanted.includes(normalizeKey(spec.key || spec.specKey)));
    specValue = match?.value || match?.specValue || "";
  } else if (specs && typeof specs === "object") {
    const key = Object.keys(specs).find((candidate) => wanted.includes(normalizeKey(candidate)));
    specValue = key ? specs[key] : "";
  }

  if (specValue) return String(specValue).trim();
  const variantValues = {
    color: variant?.color,
    storage: variant?.storage,
    ram: variant?.ram,
    memory: [variant?.ram, variant?.storage].filter(Boolean).join(" / "),
  };
  const match = keys.map(normalizeKey).find((key) => variantValues[key]);
  return match ? variantValues[match] : "";
}

function buildSpecItems(product, variant) {
  const category = `${product?.category?.name || ""} ${product?.category?.slug || ""}`.toLowerCase();
  let definitions;
  if (/earbud|headphone|headset|audio/.test(category)) {
    definitions = [
      ["Connectivity", ["Connectivity", "Bluetooth", "Wireless"], <Bluetooth size={18} />],
      ["Battery life", ["Battery Life", "Playback Time", "Battery"], <BatteryCharging size={18} />],
      ["Noise cancellation", ["Noise Cancellation", "ANC"], <Radio size={18} />],
      ["Charging", ["Charging", "Charging Case", "Charge Time"], <PlugZap size={18} />],
      ["Water resistance", ["Water Resistance", "IP Rating"], <Droplets size={18} />],
    ];
  } else if (/charg|power adapter/.test(category)) {
    definitions = [
      ["Power output", ["Power Output", "Output", "Wattage"], <Zap size={18} />],
      ["Ports", ["Ports", "Port Type"], <Cable size={18} />],
      ["Charging protocol", ["Charging Protocol", "Protocol", "Fast Charging"], <PlugZap size={18} />],
      ["Compatibility", ["Compatibility", "Compatible With"], <Smartphone size={18} />],
    ];
  } else if (/phone|smartphone|mobile/.test(category)) {
    definitions = [
      ["Display", ["Display", "Screen", "Display Size"], <Smartphone size={18} />],
      ["CPU", ["CPU", "Chip", "Processor"], <Cpu size={18} />],
      ["RAM", ["RAM", "Memory"], <MemoryStick size={18} />],
      ["Storage", ["Storage", "Internal Storage"], <MemoryStick size={18} />],
      ["Camera", ["Camera", "Main Camera", "Rear Camera"], <Camera size={18} />],
      ["Battery", ["Battery", "Battery Capacity"], <BatteryCharging size={18} />],
    ];
  } else {
    const specs = Array.isArray(product?.specifications) ? product.specifications : [];
    definitions = specs.map((spec) => [spec.key || spec.specKey, [spec.key || spec.specKey], <Speaker size={18} />]);
  }

  const items = definitions.map(([label, keys, icon]) => ({ label, value: getSpecValue(product, variant, keys), icon }));
  if (/phone|smartphone|mobile/.test(category)) {
    const color = getSpecValue(product, variant, ["Color"]);
    if (color) items.push({ label: "Color", value: color, icon: <SwatchBook size={18} /> });
  }
  return items.filter((item) => item.value);
}

function SpecItem({ icon, label, value }) {
  return <div className="spec-item"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></div>;
}

function RecommendationSection({ title, subtitle, products, showActions = false }) {
  if (!products?.length) return null;
  return (
    <section className="detail-recommendation-section">
      <header className="detail-recommendation-heading"><div><h2>{title}</h2>{subtitle ? <p>{subtitle}</p> : null}</div></header>
      <div className="detail-recommendation-grid">
        {products.slice(0, 8).map((product) => <ProductCard key={product.id} product={product} showActions={showActions} />)}
      </div>
    </section>
  );
}

function parseCents(value) {
  const match = String(value ?? "").trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  return match ? BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0")) : null;
}

function centsDecimal(value) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

function BudgetAssistant({ product, variant }) {
  const [budget, setBudget] = useState("");
  const [products, setProducts] = useState([]);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const price = variant?.effectivePrice ?? variant?.price ?? product.minEffectivePrice ?? product.basePrice;
  const budgetCents = parseCents(budget);
  const priceCents = parseCents(price);

  async function findAlternatives(event) {
    event.preventDefault();
    if (budgetCents === null) { setError("Enter a valid budget with up to two decimal places."); return; }
    if (isLocalPersonalizationEnabled()) api.trackInteraction({ interactionType: "BUDGET_SEARCH", categoryId: product.categoryId || undefined, eventId: crypto.randomUUID() }).catch(() => {});
    const query = new URLSearchParams({ budget, excludeProductId: product.id, limit: "4", sort: "closest_price" });
    if (product.categoryId) query.set("categoryId", product.categoryId);
    setStatus("loading");
    setError("");
    try {
      const response = await api.getBudgetRecommendations(`?${query}`);
      setProducts(response.data?.products || []);
      setStatus("ready");
    } catch (requestError) {
      setError(requestError.message || "Budget recommendations are unavailable right now.");
      setStatus("error");
    }
  }

  return <section className="budget-assistant" aria-labelledby="budget-assistant-title">
    <div><p className="eyebrow">A little shopping help</p><h2 id="budget-assistant-title">Budget assistant</h2><p>Check what fits your budget and explore real alternatives from our catalog.</p></div>
    <form onSubmit={findAlternatives}><label htmlFor="detail-budget">Your available budget (USD)</label><div><span>$</span><input id="detail-budget" type="number" min="0" step="0.01" required value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="Enter your budget"/><button className="button button-primary" type="submit">Find similar products</button></div></form>
    {budgetCents !== null && priceCents !== null ? <p className={priceCents <= budgetCents ? "budget-status affordable" : "budget-status over-budget"} aria-live="polite">{priceCents <= budgetCents ? `You would have $${centsDecimal(budgetCents - priceCents)} remaining.` : `You need an additional $${centsDecimal(priceCents - budgetCents)} for this product. Explore similar products within your budget.`}</p> : null}
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {status === "loading" ? <p role="status">Finding available products…</p> : null}
    {status === "ready" && !products.length ? <p className="detail-empty-state">No similar in-stock products are available within this budget. You can still browse the full catalog.</p> : null}
    {status === "ready" && products.length ? <div className="detail-recommendation-grid">{products.map((item) => <ProductCard key={item.id} product={item} />)}</div> : null}
  </section>;
}

export default function ProductDetailPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const { addItem: addComparisonItem } = useComparison();
  const [product, setProduct] = useState(null);
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [message, setMessage] = useState("");
  const [reviewsMessage, setReviewsMessage] = useState("");
  const [reviews, setReviews] = useState([]);
  const [reviewSummary, setReviewSummary] = useState(null);
  const [reviewPagination, setReviewPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 0 });
  const [reviewQuery, setReviewQuery] = useState({ sort: "newest", rating: "", page: 1 });
  const [eligibleReviewItems, setEligibleReviewItems] = useState([]);
  const [recommendations, setRecommendations] = useState({ relatedProducts: [], compatibleAccessories: [], recentlyViewed: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    let alive = true;

    async function loadProduct() {
      setLoading(true);
      setReviewQuery({ sort: "newest", rating: "", page: 1 });
      setProduct(null);
      setReviews([]);
      setReviewsMessage("");
      setRecommendations({ relatedProducts: [], compatibleAccessories: [], recentlyViewed: [] });
      setLoadError("");
      try {
        const response = await api.getProduct(slug);
        const nextProduct = response.data.product || response.data;
        if (!alive) return;
        setProduct(nextProduct);
        if(nextProduct.id&&!String(nextProduct.id).startsWith("demo-"))rememberRecentProduct(nextProduct);
        setSelectedVariantId(nextProduct.variants?.[0]?.id || "");
        setMessage("");
        document.title = `${nextProduct.name} | PhoneHub`;

        if (nextProduct.id && !String(nextProduct.id).startsWith("demo-")) {
          const recentIds = rememberRecentProduct(nextProduct);
          const tracking = user
            ? api.getRecommendationPreferences().then((result) => { const enabled=Boolean(result.data?.personalizationEnabled); setLocalPersonalizationEnabled(enabled); return enabled; }).catch(() => false)
            : Promise.resolve(isLocalPersonalizationEnabled());
          const personalizationAllowed=await tracking;
          if (personalizationAllowed) api.trackInteraction({ interactionType: "PRODUCT_VIEW", productId: nextProduct.id, variantId: nextProduct.variants?.[0]?.id, eventId: crypto.randomUUID() }).catch(() => {});
          const recentQuery = new URLSearchParams({ limit: "8" });
          if (recentIds.length && personalizationAllowed) recentQuery.set("productIds", recentIds.join(","));
          const [similarResult, accessoryResult, recentResult] = await Promise.allSettled([
            api.getSimilarProducts(nextProduct.id, "?limit=8"),
            api.getFrequentlyBoughtTogether(nextProduct.id, "?limit=8"),
            api.getRecentlyViewedRecommendations(`?${recentQuery}`),
          ]);
          if (!alive) return;
          setRecommendations({
            relatedProducts: similarResult.status === "fulfilled" ? similarResult.value.data || [] : [],
            compatibleAccessories: accessoryResult.status === "fulfilled" ? accessoryResult.value.data?.products || [] : [],
            recentlyViewed: recentResult.status === "fulfilled" && recentResult.value.data?.length ? recentResult.value.data : readRecentProducts(nextProduct.id),
          });
        }
      } catch (error) {
        const fallback = fallbackProducts.find((item) => item.slug === slug);
        if (!alive) return;
        if (fallback) {
          setProduct(fallback);
          setSelectedVariantId(fallback.variants?.[0]?.id || "");
          setMessage("Live product details are unavailable right now. Showing sample information.");
          document.title = `${fallback.name} | PhoneHub`;
        } else {
          setLoadError(error.message || "This product could not be loaded.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    }

    loadProduct();
    return () => { alive = false; };
  }, [slug, user]);

  useEffect(() => {
    if (!product?.id || String(product.id).startsWith("demo-")) return;
    let active = true;
    const query = new URLSearchParams({ page: String(reviewQuery.page), limit: "10", sort: reviewQuery.sort });
    if (reviewQuery.rating) query.set("rating", reviewQuery.rating);
    Promise.all([api.getProductReviews(product.id, `?${query}`), api.getProductReviewSummary(product.id)])
      .then(([list, summary]) => { if (active) { setReviews(list.data || []); setReviewPagination(list.pagination || { page: 1, limit: 10, total: 0, totalPages: 0 }); setReviewSummary(summary.data); setReviewsMessage(""); } })
      .catch((error) => { if (active) setReviewsMessage(error.message || "Reviews are temporarily unavailable."); });
    return () => { active = false; };
  }, [product?.id, reviewQuery]);

  useEffect(() => {
    if (!user || !product?.id || String(product.id).startsWith("demo-")) { setEligibleReviewItems([]); return; }
    let active = true;
    api.getProductReviewEligibility(product.id).then((result) => { if (active) setEligibleReviewItems(result.data || []); }).catch(() => { if (active) setEligibleReviewItems([]); });
    return () => { active = false; };
  }, [product?.id, user]);

  const variants = useMemo(() => product?.variants || [], [product]);
  const selectedVariant = variants.find((variant) => variant.id === selectedVariantId);
  const colorOptions = useMemo(() => {
    const colors = variants.filter((variant) => variant.color).map((variant) => ({ color: variant.color, variantId: variant.id }));
    return colors.filter((item, index, all) => all.findIndex((next) => next.color === item.color) === index);
  }, [variants]);
  const specItems = useMemo(() => buildSpecItems(product, selectedVariant), [product, selectedVariant]);
  const averageRating = reviewSummary?.averageRating;

  async function toggleHelpful(review) {
    if (!user) return setMessage("Sign in to mark reviews as helpful.");
    try { await (review.hasVoted ? api.removeHelpfulVote(review.id) : api.addHelpfulVote(review.id)); setReviewQuery((q) => ({ ...q })); }
    catch (error) { setReviewsMessage(error.message); }
  }
  async function reportReview(review) {
    if (!user) return setMessage("Sign in to report a review.");
    const explanation = window.prompt("Tell us why this review should be reviewed by our team (optional):");
    if (explanation === null) return;
    try { await api.reportReview(review.id, { reasonCode: "OTHER", explanation }); setMessage("Thank you. Our team will review your report."); }
    catch (error) { setReviewsMessage(error.message); }
  }

  async function addToWishlist() {
    if (!product?.id || String(product.id).startsWith("demo-")) return setMessage("Wishlist needs a live product.");
    try { await api.addToWishlist(product.id); setMessage("Added to wishlist."); }
    catch (error) { setMessage(error.message); }
  }

  async function addToCart() {
    if (!selectedVariant?.id) return setMessage("This product does not have a selectable variant yet.");
    try { await api.addToCart({ productVariantId: selectedVariant.id, quantity: 1 }); setMessage("Added to cart."); }
    catch (error) { setMessage(error.message); }
  }

  if (loading) {
    return <section className="detail-page detail-loading" aria-label="Loading product details"><div className="detail-skeleton-image skeleton" /><div className="detail-skeleton-copy"><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div></section>;
  }

  if (!product) {
    return <section className="detail-page"><div className="detail-error"><h1>Product unavailable</h1><p>{loadError || "This product may have been removed or is not available."}</p><Link to="/">Return to shopping</Link></div></section>;
  }

  return (
    <main className="detail-page">
      <nav className="detail-breadcrumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">/</span><span>{product.category?.name || "Products"}</span><span aria-hidden="true">/</span><span aria-current="page">{product.name}</span></nav>
      {message && <Notice>{message}</Notice>}

      <div className="detail-panel">
        <ProductThumb name={product.name} imageUrl={product.imageUrl} className="detail-visual" />
        <div className="detail-copy">
          <p className="eyebrow">{product.brand?.name || "PhoneHub"} / {product.category?.name || "Technology"}</p>
          <h1>{product.name}</h1>
          <p className="lede">{product.shortDescription || product.description || "Explore the details and features of this product."}</p>
          <strong className="price">{money(selectedVariant?.effectivePrice || selectedVariant?.price || product.minEffectivePrice || product.basePrice)}</strong>

          {colorOptions.length ? <section className="choice-section" aria-label="Choose color"><div className="choice-heading"><strong>Color</strong><span>{selectedVariant?.color || "Choose color"}</span></div><div className="color-choice-list">{colorOptions.map((item) => <button className={selectedVariant?.color === item.color ? "color-choice active" : "color-choice"} type="button" key={item.color} onClick={() => setSelectedVariantId(item.variantId)}><span style={{ backgroundColor: getColorValue(item.color) }} />{item.color}</button>)}</div></section> : null}

          {variants.length ? <div className="variant-list" aria-label="Product variants">{variants.map((variant) => <button type="button" className={variant.id === selectedVariantId ? "variant-option active" : "variant-option"} key={variant.id} onClick={() => setSelectedVariantId(variant.id)}><span>{[variant.color, variant.storage, variant.ram].filter(Boolean).join(" / ") || variant.sku}</span><small>{Number(variant.stockQuantity || 0) > 0 ? `${variant.stockQuantity} in stock` : "Out of stock"}</small></button>)}</div> : <p className="muted">Availability details are not listed for this product.</p>}

          <div className="detail-actions"><Button type="button" onClick={addToCart}><ShoppingCart size={18} /> Add to cart</Button><Button type="button" variant="secondary" onClick={addToWishlist}><Heart size={18} /> Wishlist</Button><Button type="button" variant="secondary" onClick={async () => { const added = await addComparisonItem({ productId: product.id, variantId: selectedVariant?.id || null }); if (added) setMessage("Added to product comparison."); }}><GitCompareArrows size={18}/> Add to compare</Button></div>
          {product.manufacturerUrl ? <a className="manufacturer-reference" href={product.manufacturerUrl} target="_blank" rel="noopener noreferrer">View official manufacturer details <ExternalLink size={14} /></a> : null}
        </div>
      </div>

      <BudgetAssistant product={product} variant={selectedVariant} />

      <nav className="detail-section-nav" aria-label="Product information"><a href="#description">Description</a><a href="#specifications">Specifications</a><a href="#reviews">Reviews</a></nav>

      <section className="detail-content-section" id="description"><p className="eyebrow">Product overview</p><h2>Description</h2><p>{product.description || product.shortDescription || "Detailed product information will be available soon."}</p></section>

      <section className="detail-content-section" id="specifications"><p className="eyebrow">Product information</p><h2>Specifications</h2>{specItems.length ? <div className="spec-grid">{specItems.map((item) => <SpecItem {...item} key={item.label} />)}</div> : <p className="detail-empty-state">Specifications have not been provided for this product yet.</p>}</section>

      <section className="review-section" id="reviews">
        <div className="review-header"><div><p className="eyebrow">Customer feedback</p><h2>Reviews</h2></div><div className="review-score"><Star size={18} fill="currentColor" /><strong>{averageRating !== null && averageRating !== undefined ? Number(averageRating).toFixed(1) : "—"}</strong><span>{reviewSummary?.reviewCount || 0} published {(reviewSummary?.reviewCount || 0) === 1 ? "review" : "reviews"}</span></div>{eligibleReviewItems.some((item) => item.eligible) ? <Link className="button button-primary" to={`/orders/${eligibleReviewItems.find((item) => item.eligible).order_id}#reviews`}>Write a review</Link> : null}</div>
        <div className="review-product-reference"><ProductThumb name={product.name} imageUrl={product.imageUrl} className="review-product-thumb" /><div className="review-product-copy"><span>Reviews for</span><strong>{product.name}</strong><small>{product.brand?.name || "PhoneHub"} · {product.category?.name || "Technology"}</small></div></div>
        {reviewsMessage ? <Notice tone="danger">{reviewsMessage}</Notice> : null}
        <div className="review-summary-layout"><div className="review-distribution"><h3>Rating distribution</h3>{[5,4,3,2,1].map((rating) => { const count=reviewSummary?.ratingDistribution?.[rating]||0; const percent=reviewSummary?.percentages?.[rating]||0; return <div className="review-distribution-row" key={rating}><span>{rating} <Star size={12} fill="currentColor"/></span><div><i style={{width:`${percent}%`}}/></div><small>{count}</small></div>; })}</div></div>
        <div className="review-list-toolbar"><h3>Customer feedback</h3><label>Sort<select value={reviewQuery.sort} onChange={(event)=>setReviewQuery((q)=>({...q,sort:event.target.value,page:1}))}><option value="newest">Most recent</option><option value="highest">Highest rating</option><option value="lowest">Lowest rating</option><option value="helpful">Most helpful</option></select></label><label>Rating<select value={reviewQuery.rating} onChange={(event)=>setReviewQuery((q)=>({...q,rating:event.target.value,page:1}))}><option value="">All ratings</option>{[5,4,3,2,1].map((n)=><option key={n} value={n}>{n} stars</option>)}</select></label></div>
        {reviews.length ? <div className="review-grid">{reviews.map((review) => <article className="review-card" key={review.id}><div className="review-card-top"><div><strong>{review.firstName || "PhoneHub customer"} {review.lastName || ""}</strong>{review.verifiedPurchase ? <small className="verified-purchase-label">✓ Verified purchase</small> : null}</div><time>{new Date(review.createdAt).toLocaleDateString()}</time></div><StarRating value={review.rating} size={16}/>{review.title ? <h4>{review.title}</h4> : null}<p>{review.comment || "No comment."}</p>{review.variant ? <small>Purchased: {review.variant}</small> : null}{review.media?.length ? <div className="review-media-gallery">{review.media.map((media)=><img key={media.id} src={`${import.meta.env.VITE_API_BASE_URL?.replace(/\/api\/v1\/?$/, "") || "http://localhost:5000"}${media.url}`} alt="Customer review" loading="lazy"/>)}</div> : null}{review.adminReply ? <div className="review-store-reply"><strong>PhoneHub Store Response</strong><p>{review.adminReply}</p></div> : null}<div className="review-customer-actions"><button type="button" onClick={()=>toggleHelpful(review)}><ThumbsUp size={14}/>{review.hasVoted?"Helpful":"Helpful"} ({review.helpfulCount})</button><button type="button" onClick={()=>reportReview(review)}><Flag size={14}/>Report</button></div></article>)}</div> : <div className="review-empty"><Star size={22} /><p>No reviews yet. Be the first to share your experience.</p></div>}
        {reviewPagination.totalPages>1 ? <div className="review-pagination"><button type="button" disabled={reviewQuery.page<=1} onClick={()=>setReviewQuery((q)=>({...q,page:q.page-1}))}>Previous</button><span>Page {reviewPagination.page} of {reviewPagination.totalPages}</span><button type="button" disabled={reviewQuery.page>=reviewPagination.totalPages} onClick={()=>setReviewQuery((q)=>({...q,page:q.page+1}))}>Next</button></div> : null}
      </section>

      <RecommendationSection title="Related products" subtitle="Similar picks from our active catalog." products={recommendations.relatedProducts} />
      <RecommendationSection title="Frequently bought together" subtitle="Compatible accessories confirmed for this product." products={recommendations.compatibleAccessories} showActions />
      <RecommendationSection title="Recently viewed" subtitle="Products you explored recently." products={recommendations.recentlyViewed} />
    </main>
  );
}
