import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../api/client';

const STORAGE_KEY = 'phonehub.comparison.v1';
const MAX_ITEMS = 4;
export const ComparisonContext = createContext(null);

function readStoredState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const items = Array.isArray(parsed.items) ? parsed.items.filter((item) => item && typeof item.productId === 'string').slice(0, MAX_ITEMS) : [];
    return { items, budget: typeof parsed.budget === 'string' ? parsed.budget : '' };
  } catch { return { items: [], budget: '' }; }
}

export function ComparisonProvider({ children }) {
  const [state, setState] = useState(readStoredState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const requestId = useRef(0);
  const mutationInFlight = useRef(false);
  const [products, setProducts] = useState([]);
  const [comparisonGroups, setComparisonGroups] = useState([]);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: state.items, budget: state.budget })); } catch { /* Private browsing may disable storage. */ }
  }, [state]);

  const refresh = useCallback(async (items, budget) => {
    const selectedItems = items ?? stateRef.current.items;
    const selectedBudget = budget ?? stateRef.current.budget;
    const thisRequest = ++requestId.current;
    if (!selectedItems.length) { setProducts([]); setComparisonGroups([]); setError(''); return { products: [], comparisonGroups: [], unavailableItems: [] }; }
    setUpdating(true);
    try {
      const response = await api.compareProducts(selectedItems, selectedBudget);
      const result = response.data || {};
      if (thisRequest !== requestId.current) return { ...result, stale: true };
      setProducts(result.products || []);
      setComparisonGroups(result.comparisonGroups || []);
      setError('');
      if (result.unavailableItems?.length) {
        const unavailableKeys = new Set(result.unavailableItems.map((item) => `${item.productId}:${item.variantId || ''}`));
        setState((current) => ({ ...current, items: current.items.filter((item) => !unavailableKeys.has(`${item.productId}:${item.variantId || ''}`)) }));
        setError('Some saved products or variants are no longer available and were removed.');
      }
      return result;
    } catch (requestError) {
      if (thisRequest !== requestId.current) throw requestError;
      setError(requestError.message || 'Comparison could not be loaded.');
      throw requestError;
    } finally { if (thisRequest === requestId.current) setUpdating(false); }
  }, []);

  const itemStateKey = JSON.stringify(state.items);
  useEffect(() => {
    refresh().then((result) => {
      const unavailable = new Set((result.unavailableItems || []).map((item) => `${item.productId}:${item.variantId || ''}`));
      const current = stateRef.current.items;
      const resolved = current.filter((item) => !unavailable.has(`${item.productId}:${item.variantId || ''}`)).map((item) => {
        const product = (result.products || []).find((entry) => entry.id === item.productId && (!item.variantId || entry.variantId === item.variantId));
        return { productId: item.productId, variantId: item.variantId || product?.variantId || null };
      });
      if (JSON.stringify(resolved) !== JSON.stringify(current)) setState((latest) => ({ ...latest, items: resolved }));
    }).catch(() => {});
  }, [itemStateKey, refresh]);

  async function saveItems(items) {
    const next = items.slice(0, MAX_ITEMS);
    try {
      const result = await refresh(next, state.budget);
      if (result.stale) return false;
      const unavailableKeys = new Set((result.unavailableItems || []).map((item) => `${item.productId}:${item.variantId || ''}`));
      const valid = next.filter((item) => !unavailableKeys.has(`${item.productId}:${item.variantId || ''}`));
      const resolved = valid.map((item) => {
        const product = (result.products || []).find((entry) => entry.id === item.productId && (!item.variantId || entry.variantId === item.variantId));
        return { productId: item.productId, variantId: item.variantId || product?.variantId || null };
      });
      setState((current) => ({ ...current, items: resolved }));
      setError(resolved.length !== next.length ? 'Unavailable selections were removed.' : '');
      return resolved.length === next.length;
    } catch { return false; }
  }

  async function addItem(item) {
    if (mutationInFlight.current) { setError('Comparison is updating. Please try again in a moment.'); return false; }
    const key = `${item.productId}:${item.variantId || ''}`;
    if (state.items.some((existing) => `${existing.productId}:${existing.variantId || ''}` === key)) {
      setError('That product and variant are already in your comparison.');
      return false;
    }
    if (state.items.length >= MAX_ITEMS) { setError('Comparison is limited to four items. Replace an item to continue.'); return false; }
    mutationInFlight.current = true;
    try { const saved=await saveItems([...state.items, { productId: item.productId, variantId: item.variantId || null }]); if(saved)api.trackInteraction({interactionType:'PRODUCT_COMPARE',productId:item.productId,variantId:item.variantId||undefined,eventId:crypto.randomUUID()}).catch(()=>{}); return saved; }
    finally { mutationInFlight.current = false; }
  }

  async function replaceItem(index, item) {
    if (mutationInFlight.current) { setError('Comparison is updating. Please try again in a moment.'); return false; }
    if (index < 0 || index >= state.items.length) return false;
    const key = `${item.productId}:${item.variantId || ''}`;
    if (state.items.some((existing, at) => at !== index && `${existing.productId}:${existing.variantId || ''}` === key)) {
      setError('That product and variant are already in your comparison.');
      return false;
    }
    const next = [...state.items];
    next[index] = { productId: item.productId, variantId: item.variantId || null };
    mutationInFlight.current = true;
    try { return await saveItems(next); }
    finally { mutationInFlight.current = false; }
  }

  async function updateVariant(index, variantId) {
    const item = state.items[index];
    return item ? replaceItem(index, { ...item, variantId }) : false;
  }

  const removeItem = useCallback((index) => {
    const next = state.items.filter((_, at) => at !== index);
    setState((current) => ({ ...current, items: next }));
    setProducts((current) => current.filter((product) => next.some((item) => item.productId === product.id && (item.variantId || null) === (product.variantId || null))));
    setError('');
  }, [state.items]);

  const clearAll = useCallback(() => { requestId.current += 1; setState((current) => ({ ...current, items: [] })); setProducts([]); setComparisonGroups([]); setError(''); }, []);
  const setBudget = useCallback((budget) => { setState((current) => ({ ...current, budget: String(budget ?? '') })); }, []);
  const setItems = useCallback((items) => { setState((current) => ({ ...current, items: items.slice(0, MAX_ITEMS) })); }, []);

  return <ComparisonContext.Provider value={{ items: state.items, budget: state.budget, products, comparisonGroups, updating, error, addItem, replaceItem, updateVariant, removeItem, clearAll, setBudget, setItems, refresh, maxItems: MAX_ITEMS }}>{children}</ComparisonContext.Provider>;
}

export function useComparison() {
  const context = useContext(ComparisonContext);
  if (!context) throw new Error('useComparison must be used inside ComparisonProvider');
  return context;
}
