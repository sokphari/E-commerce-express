import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Boxes, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, CreditCard, Flag, FolderTree, LayoutDashboard, LineChart, LogOut, PackageSearch, Tag, UserRound, Users, Warehouse, Star, Truck, PackageCheck, Wallet, Headset, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";
import Button from "./Button";
import EmptyState from "./EmptyState";
import ThemeToggle from "./ThemeToggle";
import { useAuth } from "../hooks/useAuth";

const items = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/admin/users", label: "Users", icon: Users },
];

export default function AdminManagementLayout({ title, actions, children }) {
  const { user, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(() => ["/admin/products", "/admin/brands", "/admin/categories"].some((path) => window.location.pathname.startsWith(path)));
  const [fulfillmentOpen, setFulfillmentOpen] = useState(() => window.location.pathname.startsWith("/admin/fulfillment"));
  const [paymentsOpen, setPaymentsOpen] = useState(() => window.location.pathname.startsWith("/admin/payments"));
  const [afterSalesOpen, setAfterSalesOpen] = useState(() => window.location.pathname.startsWith("/admin/after-sales"));
  const [reviewsOpen, setReviewsOpen] = useState(() => window.location.pathname.startsWith("/admin/reviews"));
  if (!user) return <section className="simple-page"><EmptyState title="Admin sign in required" description="Sign in with an administrator account to manage the catalog."><Button to="/login">Sign in</Button></EmptyState></section>;
  if (user.role !== "ADMIN") return <section className="simple-page"><EmptyState title="Admin access only" description="Your account cannot manage the catalog."><Button to="/account" variant="secondary">Return to account</Button></EmptyState></section>;
  return <section className={`admin-management ${collapsed ? "is-collapsed" : ""}`}>
    <aside className="admin-management-sidebar" aria-label="Admin navigation">
      <Link className="admin-management-brand" to="/admin"><span className="brand-mark-sm"><Boxes size={19}/></span><span>PhoneHub Admin</span></Link>
      <nav>{items.map(({ to, label, icon: Icon, end }) => <NavLink end={end} to={to} key={to} title={collapsed ? label : undefined}><Icon size={18}/><span>{label}</span></NavLink>)}
        <button className={`admin-nav-group-toggle ${catalogOpen ? "is-open" : ""}`} type="button" aria-expanded={catalogOpen} onClick={() => setCatalogOpen((value) => !value)} title={collapsed ? "Catalog" : undefined}><Boxes size={18}/><span>Catalog</span><ChevronDown size={15}/></button>
        {catalogOpen ? <div className="admin-nav-group-items"><NavLink to="/admin/products" title={collapsed ? "Products" : undefined}><PackageSearch size={17}/><span>Products</span></NavLink><NavLink to="/admin/brands" title={collapsed ? "Brands" : undefined}><Tag size={17}/><span>Brands</span></NavLink><NavLink to="/admin/categories" title={collapsed ? "Categories" : undefined}><FolderTree size={17}/><span>Categories</span></NavLink></div> : null}
        {!collapsed ? <span className="admin-nav-section-label">Operations</span> : null}
        <NavLink to="/admin/inventory" title={collapsed ? "Inventory" : undefined}><Warehouse size={18}/><span>Inventory</span></NavLink>
        <div className="admin-nav-group-items"><NavLink to="/admin/inventory/reservations" title={collapsed ? "Reservations" : undefined}><ClipboardList size={17}/><span>Reservations</span></NavLink><NavLink to="/admin/inventory/movements" title={collapsed ? "Movement history" : undefined}><PackageSearch size={17}/><span>Movement history</span></NavLink></div>
        <NavLink to="/admin/orders" title={collapsed ? "Orders" : undefined}><ClipboardList size={18}/><span>Orders</span></NavLink>
        <NavLink to="/admin/recommendations" title={collapsed ? "Recommendations" : undefined}><Sparkles size={18}/><span>Recommendations</span></NavLink>
        <button className={`admin-nav-group-toggle ${fulfillmentOpen ? "is-open" : ""}`} type="button" aria-expanded={fulfillmentOpen} onClick={() => setFulfillmentOpen((value) => !value)} title={collapsed ? "Fulfillment" : undefined}><Truck size={18}/><span>Fulfillment</span><ChevronDown size={15}/></button>
        {fulfillmentOpen ? <div className="admin-nav-group-items"><NavLink to="/admin/fulfillment"><Warehouse size={17}/><span>Overview</span></NavLink><NavLink to="/admin/fulfillment/picking"><PackageSearch size={17}/><span>Picking</span></NavLink><NavLink to="/admin/fulfillment/packing"><PackageCheck size={17}/><span>Packing</span></NavLink><NavLink to="/admin/fulfillment/shipments"><Truck size={17}/><span>Shipments</span></NavLink><NavLink to="/admin/fulfillment/failed-deliveries"><ClipboardList size={17}/><span>Failed deliveries</span></NavLink><NavLink to="/admin/fulfillment/drivers"><Users size={17}/><span>Drivers</span></NavLink><NavLink to="/admin/fulfillment/cod-collections"><Wallet size={17}/><span>COD collections</span></NavLink><NavLink to="/admin/fulfillment/cod-settlements"><CreditCard size={17}/><span>COD settlements</span></NavLink></div> : null}
        <button className={`admin-nav-group-toggle ${paymentsOpen ? "is-open" : ""}`} type="button" aria-expanded={paymentsOpen} onClick={() => setPaymentsOpen((value) => !value)} title={collapsed ? "Payments" : undefined}><CreditCard size={18}/><span>Payments</span><ChevronDown size={15}/></button>
        {paymentsOpen ? <div className="admin-nav-group-items"><NavLink end to="/admin/payments" title={collapsed ? "Overview" : undefined}><LayoutDashboard size={17}/><span>Overview</span></NavLink><NavLink to="/admin/payments/transactions" title={collapsed ? "Transactions" : undefined}><CreditCard size={17}/><span>Transactions</span></NavLink><NavLink to="/admin/payments/verification" title={collapsed ? "Payment verification" : undefined}><ClipboardList size={17}/><span>Payment verification</span></NavLink><NavLink to="/admin/fulfillment/cod-settlements" title={collapsed ? "COD settlements" : undefined}><Wallet size={17}/><span>COD settlements</span></NavLink><NavLink to="/admin/payments/refunds" title={collapsed ? "Refunds" : undefined}><CreditCard size={17}/><span>Refunds</span></NavLink><NavLink to="/admin/payments/reconciliation" title={collapsed ? "Reconciliation" : undefined}><ClipboardList size={17}/><span>Reconciliation</span></NavLink><NavLink to="/admin/payments/methods" title={collapsed ? "Payment methods" : undefined}><CreditCard size={17}/><span>Payment methods</span></NavLink><NavLink to="/admin/payments/methods/khqr" title={collapsed ? "Static KHQR" : undefined}><CreditCard size={17}/><span>Static KHQR</span></NavLink></div> : null}
        <button className={`admin-nav-group-toggle ${afterSalesOpen ? "is-open" : ""}`} type="button" aria-expanded={afterSalesOpen} onClick={() => setAfterSalesOpen(value => !value)} title={collapsed ? "After-Sales Service" : undefined}><Headset size={18}/><span>After-Sales Service</span><ChevronDown size={15}/></button>
        {afterSalesOpen ? <div className="admin-nav-group-items"><NavLink end to="/admin/after-sales"><LayoutDashboard size={17}/><span>Overview</span></NavLink><NavLink to="/admin/after-sales/returns"><RotateCcw size={17}/><span>Return requests</span></NavLink><NavLink to="/admin/after-sales/warranties"><ShieldCheck size={17}/><span>Warranty records</span></NavLink><NavLink to="/admin/after-sales/warranty-claims"><ClipboardList size={17}/><span>Warranty claims</span></NavLink><NavLink to="/admin/after-sales/policies"><RotateCcw size={17}/><span>Return policies</span></NavLink><NavLink to="/admin/after-sales/policies/warranties"><ShieldCheck size={17}/><span>Warranty policies</span></NavLink></div> : null}
        <button className={`admin-nav-group-toggle ${reviewsOpen ? "is-open" : ""}`} type="button" aria-expanded={reviewsOpen} onClick={() => setReviewsOpen(value=>!value)} title={collapsed ? "Reviews" : undefined}><Star size={18}/><span>Reviews</span><ChevronDown size={15}/></button>
        {reviewsOpen ? <div className="admin-nav-group-items"><NavLink end to="/admin/reviews"><LayoutDashboard size={17}/><span>Overview</span></NavLink><NavLink end to="/admin/reviews/list"><Star size={17}/><span>All reviews</span></NavLink><NavLink to="/admin/reviews/moderation"><ClipboardList size={17}/><span>Pending moderation</span></NavLink><NavLink to="/admin/reviews/reported"><Flag size={17}/><span>Reported reviews</span></NavLink><NavLink to="/admin/reviews/settings"><ShieldCheck size={17}/><span>Review settings</span></NavLink></div> : null}
        <NavLink to="/admin/reports" title={collapsed ? "Reports" : undefined}><LineChart size={18}/><span>Reports</span></NavLink>
      </nav>
      <button className="admin-management-logout" type="button" onClick={logout}><LogOut size={18}/><span>Sign out</span></button>
      <button className="admin-management-collapse" type="button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>{collapsed ? <ChevronRight size={18}/> : <ChevronLeft size={18}/>}<span>{collapsed ? "Expand" : "Collapse"}</span></button>
    </aside>
    <div className="admin-management-main"><header className="admin-management-topbar"><div><nav className="admin-breadcrumbs" aria-label="Breadcrumb"><Link to="/admin">Dashboard</Link><span aria-hidden="true">/</span><span aria-current="page">{title}</span></nav><h1>{title}</h1></div><div className="admin-management-actions">{actions}<ThemeToggle/><span className="admin-management-user"><UserRound size={16}/>{user.firstName || user.email}</span></div></header><main className="admin-management-content">{children}</main></div>
  </section>;
}
