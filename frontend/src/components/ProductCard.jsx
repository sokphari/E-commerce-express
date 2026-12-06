import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { GitCompareArrows, Heart, ShoppingCart, Star } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../hooks/useAuth";
import { money } from "../lib/format";
import ProductThumb from "./ProductThumb";
import { useComparison } from "../context/ComparisonContext";

export default function ProductCard({ product, showActions = true }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { addItem, replaceItem } = useComparison();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const price = Number(product.effectivePrice || product.minEffectivePrice || product.basePrice || 0);
  const original = Number(product.originalPrice || product.basePrice || 0);

  async function addToWishlist() {
    if (!user) return navigate("/login");
    if (String(product.id).startsWith("demo-")) return setFeedback("Demo products cannot be saved yet.");
    try {
      setSaving(true);
      await api.addToWishlist(product.id);
      setFeedback("Added to wishlist.");
    } catch (error) { setFeedback(error.message); }
    finally { setSaving(false); }
  }

  async function addToCart() {
    if (!user) return navigate("/login");
    if (String(product.id).startsWith("demo-")) return setFeedback("Demo products cannot be added to cart.");
    try {
      setSaving(true);
      const response = await api.getProduct(product.slug);
      const detail = response.data.product || response.data;
      const variant = detail.variants?.find((item) => Number(item.stockQuantity) > 0) || detail.variants?.[0];
      if (!variant?.id) throw new Error("This product is currently unavailable.");
      await api.addToCart({ productVariantId: variant.id, quantity: 1 });
      setFeedback("Added to cart.");
    } catch (error) { setFeedback(error.message); }
    finally { setSaving(false); }
  }

  async function addToCompare() {
    if (String(product.id).startsWith("demo-")) return setFeedback("This sample item cannot be compared yet.");
    setSaving(true);
    const replaceIndex = Number(searchParams.get("replace"));
    const replacing = searchParams.has("replace") && Number.isInteger(replaceIndex) && replaceIndex >= 0;
    const saved = replacing ? await replaceItem(replaceIndex, { productId: product.id }) : await addItem({ productId: product.id });
    if (saved) {
      setFeedback(replacing ? "Comparison item replaced." : "Added to comparison.");
      if (replacing) { const next = new URLSearchParams(searchParams); next.delete("replace"); setSearchParams(next, { replace: true }); }
    }
    setSaving(false);
  }

  return (
    <article className="showcase-card">
      <div className="product-card-media">
        <ProductThumb name={product.name} imageUrl={product.imageUrl} to={`/products/${product.slug}`} className="showcase-thumb" />
        {showActions ? <button type="button" className="product-heart" onClick={addToWishlist} disabled={saving} aria-label={`Save ${product.name} to wishlist`} title="Add to wishlist"><Heart size={17} /></button> : null}
        {original > price ? <span className="sale-label">Special price</span> : null}
      </div>
      <div className="product-card-copy">
        <p className="product-meta-line">{product.brand?.name || "PhoneHub"} <span>·</span> {product.category?.name || "Technology"}</p>
        <Link className="product-card-name" to={`/products/${product.slug}`}>{product.name}</Link>
        <div className="product-rating-summary" aria-label={product.reviewCount ? `${product.averageRating} out of 5 from ${product.reviewCount} reviews` : "No reviews yet"}><Star size={14} fill={product.reviewCount ? "currentColor" : "none"}/>{product.reviewCount ? <><strong>{Number(product.averageRating).toFixed(1)}</strong><span>({product.reviewCount})</span></> : <span>No reviews yet</span>}</div>
        <p className="product-spec-line">{product.shortDescription || "Quality technology, selected for you."}</p>
        <div className="product-price-line"><strong>{money(price)}</strong>{original > price ? <del>{money(original)}</del> : null}</div>
        <p className="stock-line">{Number(product.totalStockQuantity) > 0 ? `${product.totalStockQuantity} available` : "Check availability"}</p>
        {showActions ? <div className="product-card-actions"><button type="button" onClick={addToCart} disabled={saving}><ShoppingCart size={16} /> Add to cart</button><Link to={`/products/${product.slug}`}>Details</Link></div> : <Link className="product-card-link" to={`/products/${product.slug}`}>View details →</Link>}
        <button className="product-compare-action" type="button" onClick={addToCompare} disabled={saving} aria-label={`Add ${product.name} to product comparison`}><GitCompareArrows size={15}/>{searchParams.has("replace") ? "Replace in comparison" : "Add to compare"}</button>
        {feedback ? <p className="product-feedback" role="status">{feedback}</p> : null}
      </div>
    </article>
  );
}
