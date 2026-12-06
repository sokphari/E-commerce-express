import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, GitCompareArrows, Heart, Menu, Search, ShoppingBag, Smartphone, UserRound, X } from "lucide-react";
import Button from "./Button";
import ThemeToggle from "./ThemeToggle";
import { api } from "../api/client";
import { useAuth } from "../hooks/useAuth";
import ComparisonTray from "./ComparisonTray";
import { useComparison } from "../context/ComparisonContext";

function navItems(user) {
  const items = [
    { to: "/", label: "Home", end: true },
    { to: "/products", label: "Brands", end: false, hasMenu: true },
    { to: "/products", label: "Smartphones", end: false, hasMenu: true },
    { to: "/products", label: "Accessories", end: false, hasMenu: true },
    { to: "/products?discountedOnly=true", label: "Promotions", end: false, hasMenu: true },
  ];

  if (user) items.push({ to: "/orders", label: "Orders", end: false });
  if (user?.role === "ADMIN") items.push({ to: "/admin", label: "Admin", end: false });
  return items;
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const { items: comparisonItems } = useComparison();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdminPath = location.pathname.startsWith("/admin");
  const [menuOpen, setMenuOpen] = useState(false);
  const [brands, setBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;
    api.getBrands("?limit=30")
      .then((response) => { if (active) setBrands(response.data || []); })
      .catch(() => { if (active) setBrands([]); });
    api.getCategories("?limit=30")
      .then((response) => { if (active) setCategories(response.data || []); })
      .catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, []);

  const items = navItems(user);
  const closeMenu = () => setMenuOpen(false);
  const submitSearch = (event) => {
    event.preventDefault();
    const query = new URLSearchParams();
    if (search.trim()) query.set("search", search.trim());
    navigate(`/products${query.size ? `?${query}` : ""}`);
    closeMenu();
  };
  const navClass = "inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-ink-muted no-underline transition hover:text-ink";

  return (
    <div className="app-shell">
      {!isAdminPath ? <><header className="site-header">
        <div className="header-main">
          <Link className="brand" to="/" aria-label="PhoneHub home">
            <span className="brand-mark"><Smartphone size={21} /></span>
            <span>PhoneHub</span>
          </Link>
          <form className="header-search" onSubmit={submitSearch} role="search">
            <Search size={18} aria-hidden="true" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search phones, brands, accessories" aria-label="Search products" />
            <button type="submit" aria-label="Submit product search"><Search size={17} /></button>
          </form>
          <div className="header-actions">
            <ThemeToggle />
            <Link className="icon-button" to="/wishlist" title="Wishlist" aria-label="Open wishlist"><Heart size={19} /></Link>
            <Link className="icon-button comparison-header-link" to="/compare" title="Compare products" aria-label={`Compare products, ${comparisonItems.length} selected`}><GitCompareArrows size={19}/>{comparisonItems.length ? <span>{comparisonItems.length}</span> : null}</Link>
            <Link className="icon-button" to="/cart" title="Shopping cart" aria-label="Open shopping cart"><ShoppingBag size={19} /></Link>
            {user ? (
              <Link className="icon-button account-icon" to="/account" title="My account" aria-label="Open account"><UserRound size={19} /></Link>
            ) : (
              <Link className="icon-button account-icon" to="/login" title="Sign in" aria-label="Sign in"><UserRound size={19} /></Link>
            )}
            <button className="icon-button mobile-only" type="button" title="Menu" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={19} /></button>
          </div>
        </div>

        <nav className="desktop-nav" aria-label="Main navigation">
          {items.map((item) => item.label === "Brands" ? (
            <div className="nav-dropdown" key={item.label}>
              <Link className={navClass} to={item.to}>{item.label}<ChevronDown size={14} /></Link>
              {brands.length ? <div className="nav-dropdown-menu" aria-label="Shop by brand">{brands.map((brand) => <Link key={brand.id} to={`/products?brandId=${encodeURIComponent(brand.id)}`}>{brand.name}</Link>)}</div> : null}
            </div>
          ) : item.hasMenu ? (
            <div className="nav-dropdown" key={item.label}><Link className={navClass} to={item.to}>{item.label}<ChevronDown size={14} /></Link><div className="nav-dropdown-menu">{(item.label === "Smartphones" ? categories.filter((category) => /phone|smartphone/i.test(category.name)) : item.label === "Accessories" ? categories.filter((category) => /accessor/i.test(category.name)) : [{ name: "On sale", id: "promotions" }]).map((category) => <Link key={category.id} to={category.id === "promotions" ? "/products?discountedOnly=true" : `/products?categoryId=${encodeURIComponent(category.id)}`}>{category.name}</Link>)}</div></div>
          ) : <NavLink className={navClass} key={item.label} to={item.to} end={item.end}>{item.label}</NavLink>)}
        </nav>
      </header>

      {menuOpen ? <>
        <button className="mobile-backdrop" type="button" aria-label="Close menu" onClick={closeMenu} />
        <aside className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Site navigation">
          <div className="drawer-heading"><Link className="brand" to="/" onClick={closeMenu}><span className="brand-mark"><Smartphone size={20} /></span><span>PhoneHub</span></Link><button className="icon-button" type="button" aria-label="Close menu" onClick={closeMenu}><X size={19} /></button></div>
          <form className="header-search" onSubmit={submitSearch} role="search"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search products" aria-label="Search products" /><button type="submit" aria-label="Submit product search"><Search size={17} /></button></form>
          <nav className="drawer-nav" aria-label="Mobile navigation">
            {items.map((item) => item.label === "Brands" ? <section key={item.label}><Link className={navClass} to="/products" onClick={closeMenu}>Brands <ChevronDown size={14} /></Link><div className="drawer-brands">{brands.slice(0, 12).map((brand) => <Link key={brand.id} to={`/products?brandId=${encodeURIComponent(brand.id)}`} onClick={closeMenu}>{brand.name}</Link>)}</div></section> : <Link className={navClass} key={item.label} to={item.to} onClick={closeMenu}>{item.label}</Link>)}
            <Link className={navClass} to="/wishlist" onClick={closeMenu}>Wishlist</Link>
            <Link className={navClass} to="/compare" onClick={closeMenu}>Compare products ({comparisonItems.length}/4)</Link>
            <Link className={navClass} to="/account" onClick={closeMenu}>My account</Link>
          </nav>
          {user ? <Button variant="secondary" onClick={() => { logout(); closeMenu(); }}>Sign out</Button> : <Button to="/login" onClick={closeMenu}>Sign in</Button>}
        </aside>
      </> : null}</> : null}

      <main><Outlet /></main>
      {!isAdminPath && location.pathname !== "/compare" ? <ComparisonTray/> : null}
      {!isAdminPath ? <footer className="site-footer">
        <div className="footer-main"><Link className="brand" to="/"><span className="brand-mark"><Smartphone size={20} /></span><span>PhoneHub</span></Link><p>Phones and everyday tech, selected for you.</p><nav aria-label="Customer service"><Link to="/orders">Track your orders</Link><Link to="/account">My account</Link><Link to="/">Shop all products</Link></nav></div>
        <div className="footer-bottom"><span>© {new Date().getFullYear()} PhoneHub</span><span>Secure shopping · Customer support</span></div>
      </footer> : null}
    </div>
  );
}
