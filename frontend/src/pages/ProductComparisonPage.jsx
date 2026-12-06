import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, GitCompareArrows, Heart, ShoppingCart, X } from 'lucide-react';
import Notice from '../components/Notice';
import ProductThumb from '../components/ProductThumb';
import { useComparison } from '../context/ComparisonContext';
import { useAuth } from '../hooks/useAuth';
import { api } from '../api/client';
import { money } from '../lib/format';
import { parseComparisonItems, serializeComparisonItems } from '../lib/comparison';

function variantName(variant) {
  return [variant.storage, variant.ram, variant.color].filter(Boolean).join(' · ') || variant.sku || 'Standard';
}

function SpecificationCell({ row, product, bestValues }) {
  const key = `${product.id}:${product.variantId || 'base'}`;
  const value = row.values?.[key];
  const best = bestValues?.includes(key);
  const text = value == null || value === '' ? 'Not specified' : row.code === 'price' ? money(value) : `${value}${row.unit && !String(value).toLowerCase().includes(String(row.unit).toLowerCase()) ? ` ${row.unit}` : ''}`;
  return <td className={`${row.isDifferent ? 'comparison-different' : ''}${best ? ' comparison-best' : ''}`}><span>{text}</span>{best ? <small>Best value</small> : null}</td>;
}

export default function ProductComparisonPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { items, setItems, products, comparisonGroups, budget, setBudget, updateVariant, removeItem, clearAll, refresh, updating, error } = useComparison();
  const [differencesOnly, setDifferencesOnly] = useState(true);
  const [highlightBest, setHighlightBest] = useState(true);
  const [withinBudget, setWithinBudget] = useState(false);
  const [includeBudget, setIncludeBudget] = useState(false);
  const loadedUrlBudget = useRef(null);
  const loadedUrlItems = useRef('');
  const [feedback, setFeedback] = useState('');
  const [actionKey, setActionKey] = useState('');

  const itemParam = searchParams.get('items') || '';
  const urlItems = useMemo(() => parseComparisonItems(itemParam), [itemParam]);
  const urlItemsKey = serializeComparisonItems(urlItems);
  const stateItemsKey = serializeComparisonItems(items);
  const urlBudget = searchParams.get('budget');

  useEffect(() => {
    if (itemParam && urlItemsKey !== stateItemsKey && loadedUrlItems.current !== urlItemsKey) {
      loadedUrlItems.current = urlItemsKey;
      setItems(urlItems);
    }
    if (!itemParam) loadedUrlItems.current = '';
    if (urlBudget && urlBudget !== loadedUrlBudget.current) {
      loadedUrlBudget.current = urlBudget;
      setBudget(urlBudget);
      setIncludeBudget(true);
    }
  }, [itemParam, urlItems, urlItemsKey, stateItemsKey, urlBudget, setBudget, setItems]);

  useEffect(() => {
    const staleItemsRemoved = Boolean(error && error.includes('no longer available'));
    if (error && !staleItemsRemoved) return;
    const hydrated = items.every((item) => products.some((product) => product.id === item.productId && (!item.variantId || product.variantId === item.variantId)));
    if (!hydrated && items.length && !staleItemsRemoved) return;
    if (urlBudget && urlBudget !== budget) return;
    if (itemParam && stateItemsKey !== urlItemsKey && (!items.length || !hydrated) && !staleItemsRemoved) return;
    const next = new URLSearchParams();
    if (items.length) next.set('items', serializeComparisonItems(items));
    if (includeBudget && budget) next.set('budget', budget);
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [items, products, budget, includeBudget, error, searchParams, setSearchParams, urlBudget, itemParam, stateItemsKey, urlItemsKey]);

  useEffect(() => {
    if (!items.length) return undefined;
    const timer = window.setTimeout(() => refresh(items, budget).catch(() => {}), 300);
    return () => window.clearTimeout(timer);
  }, [budget, items, refresh]);

  useEffect(() => { document.title = 'Compare products | PhoneHub'; }, []);

  const visibleProducts = products.filter((product) => !withinBudget || !budget || product.budgetStatus === 'WITHIN_BUDGET');
  const groups = comparisonGroups;

  function replaceUrl(nextItems, nextBudget = budget) {
    const next = new URLSearchParams();
    if (nextItems.length) next.set('items', serializeComparisonItems(nextItems));
    if (includeBudget && nextBudget) next.set('budget', nextBudget);
    setSearchParams(next, { replace: true });
  }

  async function changeVariant(index, variantId) {
    setFeedback('');
    const changed = await updateVariant(index, variantId);
    if (changed) replaceUrl(items.map((item, at) => at === index ? { ...item, variantId } : item));
  }

  function remove(index) {
    const next = items.filter((_, at) => at !== index);
    removeItem(index);
    replaceUrl(next);
  }

  function clearComparison() {
    clearAll();
    setSearchParams({});
  }

  async function productAction(product, kind) {
    if (!user) { navigate('/login'); return; }
    if (kind === 'cart' && !product.inStock) return;
    setActionKey(`${kind}:${product.id}:${product.variantId}`);
    setFeedback('');
    try {
      if (kind === 'cart') await api.addToCart({ productVariantId: product.variantId, quantity: 1 });
      else await api.addToWishlist(product.id);
      setFeedback(kind === 'cart' ? `${product.name} was added to your cart.` : `${product.name} was added to your wishlist.`);
    } catch (requestError) { setFeedback(requestError.message || 'That action could not be completed.'); }
    finally { setActionKey(''); }
  }

  async function copyShareLink() {
    const url = new URL(window.location.href);
    url.searchParams.set('items', serializeComparisonItems(items));
    url.searchParams.delete('budget');
    if (includeBudget && budget) url.searchParams.set('budget', budget);
    try { await navigator.clipboard.writeText(url.toString()); setFeedback('Comparison link copied.'); }
    catch { setFeedback(url.toString()); }
  }

  function rowIsDifferent(row) {
    const values = visibleProducts.map((product) => {
      const value = row.values?.[`${product.id}:${product.variantId || 'base'}`];
      return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    });
    return new Set(values).size > 1;
  }

  return <section className="comparison-page">
    <nav className="detail-breadcrumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><span>/</span><Link to="/products">Products</Link><span>/</span><span aria-current="page">Compare</span></nav>
    <header className="comparison-page-heading"><div><p className="eyebrow">Product comparison</p><h1>Compare products <span>({items.length}/4)</span></h1><p>Review current prices, availability, ratings, and specifications side by side.</p></div><Link className="button button-secondary" to="/products"><ArrowLeft size={16}/> Add more products</Link></header>

    <section className="comparison-toolbar" aria-label="Comparison options">
      <label className="comparison-budget-control">Your available budget ($)<input type="number" min="0" step="0.01" value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="Optional budget"/></label>
      <div className="comparison-toggles"><label><input type="checkbox" checked={differencesOnly} onChange={(event) => setDifferencesOnly(event.target.checked)}/> Show differences only</label><label><input type="checkbox" checked={highlightBest} onChange={(event) => setHighlightBest(event.target.checked)}/> Highlight best comparable values</label><label><input type="checkbox" checked={withinBudget} onChange={(event) => setWithinBudget(event.target.checked)} disabled={!budget}/> Within my budget only</label><label><input type="checkbox" checked={includeBudget} onChange={(event) => setIncludeBudget(event.target.checked)}/> Include budget in shared link</label></div>
      <div className="comparison-toolbar-actions"><button type="button" onClick={copyShareLink} disabled={items.length < 2}><Copy size={15}/> Share comparison</button><button type="button" onClick={clearComparison}><X size={15}/> Clear all</button></div>
    </section>

    {feedback ? <Notice>{feedback}</Notice> : null}
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {updating && !products.length ? <div className="comparison-loading" role="status"><div className="skeleton"/><div className="skeleton"/></div> : null}
    {!items.length ? <div className="comparison-empty"><GitCompareArrows size={30}/><h2>Choose products to compare</h2><p>Add two to four products from the catalog, search results, wishlist, or a product page.</p><Link className="button button-primary" to="/products">Browse products</Link></div> : null}
    {items.length === 1 && products.length === 1 ? <div className="comparison-empty comparison-one-item"><h2>Add one more product</h2><p>You need at least two products for a side-by-side comparison.</p><Link className="button button-primary" to="/products">Add a product</Link></div> : null}
    {products.length >= 2 ? <div className="comparison-table-scroll" role="region" aria-label="Product comparison table" tabIndex="0">
      <table className="comparison-table"><thead><tr><th className="comparison-label-column" scope="col">Product details</th>{visibleProducts.map((product) => {
        const itemIndex = items.findIndex((item) => item.productId === product.id && (item.variantId || null) === (product.variantId || null));
        return <th className="comparison-product-heading" scope="col" key={`${product.id}:${product.variantId || 'base'}`}><article>
          <div className="comparison-product-image"><ProductThumb name={product.name} imageUrl={product.imageUrl} className="comparison-thumb"/></div>
          <div className="comparison-product-title"><strong>{product.name}</strong><small>{product.brand || 'PhoneHub'} · {product.category || 'Product'}</small></div>
          <label className="comparison-variant-select">Variant<select aria-label={`Choose variant for ${product.name}`} value={product.variantId || ''} onChange={(event) => changeVariant(itemIndex, event.target.value)}><option value="">No selectable variant</option>{product.variants.map((variant) => <option key={variant.id} value={variant.id}>{variantName(variant)} · {money(variant.effectivePrice)}{Number(variant.availableQuantity) > 0 ? '' : ' · Out of stock'}</option>)}</select></label>
          <div className="comparison-current-price"><strong>{money(product.effectivePrice)}</strong>{Number(product.originalPrice) > Number(product.effectivePrice) ? <del>{money(product.originalPrice)}</del> : null}</div>
          {Number(product.discountAmount) > 0 ? <small className="comparison-discount">Save {money(product.discountAmount)} · {product.discountPercent}% off</small> : null}
          {product.budgetStatus ? <p className={product.budgetStatus === 'WITHIN_BUDGET' ? 'comparison-budget-status is-good' : 'comparison-budget-status is-over'}>{product.budgetStatus === 'WITHIN_BUDGET' ? `Within budget · ${money(product.remainingBudget)} remaining` : `${money(product.budgetShortage)} above budget`}</p> : null}
          <Link to={`/products/${product.slug}`}>View details</Link>
          <div className="comparison-product-actions"><button type="button" onClick={() => productAction(product, 'cart')} disabled={!product.inStock || actionKey === `cart:${product.id}:${product.variantId}`}><ShoppingCart size={15}/> {product.inStock ? 'Add to cart' : 'Out of stock'}</button><button type="button" onClick={() => productAction(product, 'wishlist')} disabled={Boolean(actionKey)}><Heart size={15}/> Wishlist</button></div>
          <Link className="comparison-replace-link" to={`/products?replace=${itemIndex}`}>Replace product</Link>
          <button type="button" className="comparison-remove" onClick={() => remove(itemIndex)}><X size={14}/> Remove</button>
        </article></th>;
      })}</tr></thead><tbody>
        <tr className="comparison-section-row"><th colSpan={visibleProducts.length + 1}>Overview</th></tr>
        {[['SKU', (product) => product.sku || 'Not specified'], ['Rating', (product) => product.averageRating ? `${Number(product.averageRating).toFixed(1)} / 5 (${product.reviewCount} reviews)` : `No reviews (${product.reviewCount})`], ['Availability', (product) => product.inStock ? `${product.availableQuantity} available` : 'Out of stock'], ['Warranty', (product) => product.warranty ? `${product.warranty.durationDays} days · ${product.warranty.provider}` : 'Not specified']].map(([label, value]) => <tr key={label}><th className="comparison-label-column" scope="row">{label}</th>{visibleProducts.map((product) => <td key={`${product.id}-${label}`}>{value(product)}</td>)}</tr>)}
        {groups.map((group) => {
          const rows = group.attributes.filter((row) => (!differencesOnly || rowIsDifferent(row)) && visibleProducts.length > 1);
          if (!rows.length) return null;
          return <FragmentGroup key={group.name} name={group.name} rows={rows} products={visibleProducts} highlightBest={highlightBest}/>;
        })}
      </tbody></table>
    </div> : null}
    {items.length > 1 && !updating && products.length < 2 && error ? <div className="comparison-empty"><h2>Comparison needs attention</h2><p>Remove unavailable products or choose compatible products from the same category group.</p><Link className="button button-secondary" to="/products">Browse products</Link></div> : null}
    {withinBudget && budget && visibleProducts.length === 0 && products.length ? <div className="comparison-empty"><h2>No compared products fit this budget</h2><p>Turn off the budget filter to see all selected products.</p><button type="button" className="button button-secondary" onClick={() => setWithinBudget(false)}>Show all products</button></div> : null}
  </section>;
}

function FragmentGroup({ name, rows, products, highlightBest }) {
  return <>
      <tr className="comparison-section-row"><th colSpan={products.length + 1}>{name}</th></tr>
    {rows.map((row) => <tr key={row.code}><th className="comparison-label-column" scope="row">{row.label}{row.unit ? <small>{row.unit}</small> : null}</th>{products.map((product) => {
      const key = `${product.id}:${product.variantId || 'base'}`;
      const bestValues = highlightBest ? row.bestValueItemKeys : [];
      return <SpecificationCell key={key} row={row} product={product} bestValues={bestValues}/>;
    })}</tr>)}
  </>;
}
