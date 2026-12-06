import { GitCompareArrows, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useComparison } from '../context/ComparisonContext';
import { money } from '../lib/format';
import { serializeComparisonItems } from '../lib/comparison';

export default function ComparisonTray() {
  const { items, products, error, updating, removeItem, clearAll } = useComparison();
  if (!items.length) return null;
  const compareUrl = `/compare?items=${encodeURIComponent(serializeComparisonItems(items))}`;

  return <aside className="comparison-tray" aria-label="Product comparison tray">
    <div className="comparison-tray-title"><span className="comparison-tray-icon"><GitCompareArrows size={18}/></span><div><strong>Compare products ({items.length}/4)</strong><small>{items.length < 2 ? 'Add one more product to compare' : 'Selections stay saved on this device'}</small></div></div>
    <div className="comparison-tray-items">{items.map((item, index) => {
      const product = products.find((entry) => entry.id === item.productId && (!item.variantId || entry.variantId === item.variantId));
      return <div className="comparison-tray-item" key={`${item.productId}:${item.variantId || 'default'}`}>
        {product?.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy"/> : <span className="comparison-tray-placeholder" aria-hidden="true">{product?.name?.slice(0, 1) || '…'}</span>}
        <span className="comparison-tray-copy"><strong>{product?.name || 'Loading product…'}</strong><small>{product ? [product.storage, product.color].filter(Boolean).join(' · ') || product.sku || 'Default variant' : 'Refreshing current details'}</small>{product ? <b>{money(product.effectivePrice)}</b> : null}</span>
        <button type="button" aria-label={`Remove ${product?.name || 'product'} from comparison`} onClick={() => removeItem(index)}><X size={16}/></button>
      </div>;
    })}</div>
    <div className="comparison-tray-actions"><Link to="/products" className="comparison-add-more">Add more products</Link><button type="button" className="comparison-clear" onClick={clearAll}>Clear all</button><Link aria-disabled={items.length < 2 || updating} className={`button button-primary comparison-now${items.length < 2 || updating ? ' is-disabled' : ''}`} to={items.length >= 2 ? compareUrl : '/products'} onClick={(event) => { if (items.length < 2 || updating) { event.preventDefault(); return; } }}>{updating ? 'Refreshing…' : 'Compare now'}</Link></div>
    {error ? <p className="comparison-tray-error" role="status">{error}</p> : null}
  </aside>;
}
