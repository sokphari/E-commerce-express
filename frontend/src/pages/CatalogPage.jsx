import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Notice from "../components/Notice";
import ProductCard from "../components/ProductCard";
import { useComparison } from "../context/ComparisonContext";
import { api, isLocalPersonalizationEnabled } from "../api/client";
import { fallbackProducts } from "../data/fallbackProducts";
import carouselPhones from "../assets/carousel-phones.svg";
import carouselAccessories from "../assets/carousel-accessories.svg";
import carouselShopping from "../assets/carousel-shopping.svg";
import RecommendationHomeSections from "../components/RecommendationHomeSections";

const heroSlides = [
  {
    eyebrow: "New arrival",
    title: "Find your next favorite phone.",
    description: "Discover powerful cameras, vivid displays, and thoughtful details from the brands you trust.",
    action: "Shop phones",
    search: "phone",
    image: carouselPhones,
  },
  {
    eyebrow: "Accessories",
    title: "Make more of every day.",
    description: "Shop reliable chargers, audio, and accessories selected for your everyday setup.",
    action: "Shop accessories",
    search: "accessories",
    image: carouselAccessories,
  },
  {
    eyebrow: "Trusted store",
    title: "Technology that fits your life.",
    description: "Explore new arrivals and find the right device for work, creativity, and everything in between.",
    action: "Browse products",
    search: "",
    image: carouselShopping,
  },
];

function ProductSection({ title, description, products, compact = false }) {
  const scrollerRef = useRef(null);

  if (!products.length) return null;

  function scrollProducts(direction) {
    if (!scrollerRef.current) return;

    const element = scrollerRef.current;
    const firstCard = element.querySelector(".showcase-card");
    if (!firstCard) return;

    const styles = window.getComputedStyle(element);
    const gap = Number.parseFloat(styles.columnGap || styles.gap || "0") || 0;
    const step = firstCard.getBoundingClientRect().width + gap;
    const maxScroll = element.scrollWidth - element.clientWidth;
    const target = Math.max(0, Math.min(maxScroll, element.scrollLeft + direction * step));
    const start = element.scrollLeft;
    const distance = target - start;
    const duration = 420;
    const startedAt = performance.now();

    function animate(now) {
      const progress = Math.min((now - startedAt) / duration, 1);
      const eased = progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2;

      element.scrollLeft = start + distance * eased;

      if (progress < 1) window.requestAnimationFrame(animate);
    }

    window.requestAnimationFrame(animate);
  }

  return (
    <section className={compact ? "product-showcase compact" : "product-showcase"}>
      <div className="showcase-heading">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <div className="showcase-controls" aria-label={title + " controls"}>
          <button type="button" aria-label="Previous products" onClick={() => scrollProducts(-1)}><ChevronLeft size={18} /></button>
          <button type="button" aria-label="Next products" onClick={() => scrollProducts(1)}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="showcase-scroll" ref={scrollerRef} tabIndex={0} aria-label={title + " product list"}>
        {products.map((product) => <ProductCard product={product} key={product.id} />)}
      </div>
    </section>
  );
}

export default function CatalogPage() {
  const { budget: comparisonBudget, setBudget: setComparisonBudget } = useComparison();
  const location = useLocation();
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [, setSearch] = useState("");
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("");
  const [activeSlide, setActiveSlide] = useState(0);
  const [brands, setBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [budget, setBudget] = useState("");
  const [budgetCategoryId, setBudgetCategoryId] = useState("");
  const [budgetBrandId, setBudgetBrandId] = useState("");
  const [budgetColor, setBudgetColor] = useState("");
  const [budgetStorage, setBudgetStorage] = useState("");
  const [budgetRam, setBudgetRam] = useState("");

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveSlide((current) => (current + 1) % heroSlides.length);
    }, 5000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    api.getBrands("?limit=12").then((response) => setBrands(response.data || [])).catch(() => setBrands([]));
    api.getCategories("?limit=50").then((response) => setCategories(response.data || [])).catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    if (location.state?.brandId) {
      setSearch(location.state.searchLabel || "");
      loadProducts("", { brandId: location.state.brandId, showLoading: false });
    } else if (location.state?.categoryName && categories.length) {
      const category = categories.find((item) => item.name.toLowerCase() === location.state.categoryName.toLowerCase());
      if (category) loadProducts("", { categoryId: category.id, showLoading: false });
    } else if (location.state?.section === "promotions") {
      loadProducts("", { showLoading: false });
    } else if (location.state?.search) {
      setSearch(location.state.search);
      loadProducts(location.state.search, { showLoading: false });
    }

  }, [location, categories]);

  async function loadProducts(query = "", options = {}) {
    try {
      if (options.showLoading !== false) {
        setStatus("loading");
      }
      const params = new URLSearchParams();
      if (query) params.set("search", query);
      if (options.brandId) params.set("brandId", options.brandId);
      if (options.categoryId) params.set("categoryId", options.categoryId);
      const queryString = params.toString();
      const response = await api.getProducts(queryString ? `?${queryString}` : "");
      setProducts(response.data || []);
      setStatus("ready");
      setMessage("");
    } catch {
      setProducts(fallbackProducts);
      setStatus("fallback");
      setMessage("The live catalog is unavailable right now. Here are a few sample products.");
    }
  }

  useEffect(() => {
    let active = true;

    api.getProducts("")
      .then((response) => {
        if (!active) return;
        setProducts(response.data || []);
        setStatus("ready");
        setMessage("");
      })
      .catch(() => {
        if (!active) return;
        setProducts(fallbackProducts);
        setStatus("fallback");
        setMessage("The live catalog is unavailable right now. Here are a few sample products.");
      });

    return () => {
      active = false;
    };
  }, []);

  const visibleProducts = useMemo(() => products, [products]);
  const featuredProducts = useMemo(() => {
    const featured = visibleProducts.filter((product) => product.isFeatured);
    return (featured.length ? featured : visibleProducts).slice(0, 16);
  }, [visibleProducts]);
  const phoneProducts = useMemo(() => visibleProducts.filter((product) => /phone|smartphone/i.test(product.category?.name || "")), [visibleProducts]);
  const accessoryProducts = useMemo(() => visibleProducts.filter((product) => /accessor/i.test(product.category?.name || "")), [visibleProducts]);
  const promotionProducts = useMemo(() => visibleProducts.filter((product) => Number(product.minEffectivePrice || product.basePrice) < Number(product.basePrice || 0)), [visibleProducts]);
  const productSections = useMemo(() => {
    const groups = new Map();

    visibleProducts.forEach((product) => {
      const key = product.brand?.name || product.category?.name;
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(product);
    });

    return Array.from(groups.entries())
      .filter(([, groupProducts]) => groupProducts.length > 0)
      .slice(0, 4)
      .map(([name, groupProducts]) => ({
        name,
        products: groupProducts.slice(0, 8),
      }));
  }, [visibleProducts]);

  return (
    <section className="catalog-page">
      <div className="catalog-header">
        <div>
          <p className="eyebrow">PhoneHub · Phnom Penh</p>
          <h1 className="catalog-title">Technology, chosen well.</h1>
          <p className="lede">Discover smartphones and everyday accessories from brands you trust.</p>
        </div>
        <p className="catalog-assurance">Curated devices <span>·</span> Secure checkout <span>·</span> Local support</p>
      </div>

      <section className="hero-carousel" aria-label="Store highlights">
        {heroSlides.map((slide, index) => (
          <article className={index === activeSlide ? "hero-slide active" : "hero-slide"} key={slide.title}>
            <div>
              <p className="eyebrow">{slide.eyebrow}</p>
              <h1>{slide.title}</h1>
              <p>{slide.description}</p>
              <button
                type="button"
                onClick={() => {
                  setSearch(slide.search);
                  loadProducts(slide.search, { showLoading: false });
                }}
              >
                {slide.action}
              </button>
            </div>
            <div className="hero-media">
              <img src={slide.image} alt="" aria-hidden="true" />
            </div>
          </article>
        ))}

        <div className="hero-controls">
          <button type="button" aria-label="Previous slide" onClick={() => setActiveSlide((current) => (current - 1 + heroSlides.length) % heroSlides.length)}>
            <ChevronLeft size={20} />
          </button>
          <div>
            {heroSlides.map((slide, index) => (
              <button
                className={index === activeSlide ? "active" : ""}
                type="button"
                aria-label={"Open slide " + (index + 1)}
                key={slide.title}
                onClick={() => setActiveSlide(index)}
              />
            ))}
          </div>
          <button type="button" aria-label="Next slide" onClick={() => setActiveSlide((current) => (current + 1) % heroSlides.length)}>
            <ChevronRight size={20} />
          </button>
        </div>
      </section>

      <section className="brand-section" aria-labelledby="shop-by-brand">
        <div className="section-heading-line"><div><p className="eyebrow">Find your favorite</p><h2 id="shop-by-brand">Shop by brand</h2></div></div>
        <div className="brand-strip">
        {brands.map((brand) => (
          <button
            className="brand-pill"
            type="button"
            key={brand.id}
            onClick={() => {
              if (isLocalPersonalizationEnabled()) api.trackInteraction({ interactionType: "BRAND_VIEW", brandId: brand.id, eventId: crypto.randomUUID() }).catch(() => {});
              setSearch(brand.name);
              loadProducts("", { brandId: brand.id, showLoading: false });
            }}
          >
            {brand.name}
          </button>
        ))}
        {!brands.length ? ["Apple", "Samsung", "Xiaomi", "OPPO"].map((name) => <button className="brand-pill" type="button" key={name} onClick={() => { setSearch(name); loadProducts(name, { showLoading: false }); }}>{name}</button>) : null}
        </div>
      </section>

      <div className="service-benefits" aria-label="Shopping benefits"><div><strong>Authentic selection</strong><span>Carefully sourced devices</span></div><div><strong>Secure checkout</strong><span>Protected customer accounts</span></div><div><strong>Order updates</strong><span>Track every purchase</span></div></div>

      <section className="home-budget-finder" aria-labelledby="budget-finder-title"><div><p className="eyebrow">Shop with confidence</p><h2 id="budget-finder-title">Find products within your budget</h2><p>Set your spending limit to see available products at or below it.</p></div><form onSubmit={(event) => { event.preventDefault(); if (isLocalPersonalizationEnabled()) api.trackInteraction({ interactionType: "BUDGET_SEARCH", categoryId: budgetCategoryId || undefined, brandId: budgetBrandId || undefined, eventId: crypto.randomUUID() }).catch(() => {}); setComparisonBudget(budget); const params = new URLSearchParams({ maxPrice: budget, sort: "price_desc", availability: "in_stock" }); if (budgetCategoryId) params.set("categoryId", budgetCategoryId); if (budgetBrandId) params.set("brandId", budgetBrandId); if (budgetColor.trim()) params.set("color", budgetColor.trim()); if (budgetStorage.trim()) params.set("storage", budgetStorage.trim()); if (budgetRam.trim()) params.set("ram", budgetRam.trim()); navigate(`/products?${params}`); }}><label htmlFor="home-budget">Your budget (USD)</label><div className="budget-amount-control"><span>$</span><input id="home-budget" type="number" min="0" step="0.01" required value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="e.g. 500.00"/><button className="button button-primary" type="submit">Find products</button></div><div className="budget-preference-row"><label>Category<select value={budgetCategoryId} onChange={(event) => setBudgetCategoryId(event.target.value)}><option value="">Any category</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Brand (optional)<select value={budgetBrandId} onChange={(event) => setBudgetBrandId(event.target.value)}><option value="">Any brand</option>{brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Color (optional)<input value={budgetColor} onChange={(event) => setBudgetColor(event.target.value)} placeholder="e.g. Black" /></label><label>Storage (optional)<input value={budgetStorage} onChange={(event) => setBudgetStorage(event.target.value)} placeholder="e.g. 256GB" /></label><label>RAM (optional)<input value={budgetRam} onChange={(event) => setBudgetRam(event.target.value)} placeholder="e.g. 8GB" /></label></div></form></section>

      <RecommendationHomeSections budget={comparisonBudget} />

      {message && <Notice>{message}</Notice>}

      <div aria-live="polite">
        {status === "loading" ? (
          <div className="showcase-scroll">
            {Array.from({ length: 8 }).map((_, index) => <div className="showcase-card skeleton" key={index} />)}
          </div>
        ) : (
          <>
            <ProductSection
              title="Featured products"
              description="Customer favorites, selected by our team."
              products={featuredProducts}
            />

            {phoneProducts.length ? <ProductSection title="Latest smartphones" description="Explore the latest devices available in store." products={phoneProducts.slice(0, 12)} /> : null}
            {promotionProducts.length ? <ProductSection compact title="Special promotions" description="Save on selected phones and accessories." products={promotionProducts.slice(0, 12)} /> : null}
            {accessoryProducts.length ? <ProductSection title="Popular accessories" description="Useful everyday essentials for your devices." products={accessoryProducts.slice(0, 12)} /> : null}

            {productSections.map((section) => (
              <ProductSection
                compact
                title={section.name + " Products"}
                description="Most popular products recommended to you"
                products={section.products}
                key={section.name}
              />
            ))}
          </>
        )}
      </div>
    </section>
  );
}
