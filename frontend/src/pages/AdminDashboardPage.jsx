import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Boxes,
  ClipboardList,
  CreditCard,
  LineChart,
  PackageSearch,
  RefreshCw,
  ShieldCheck,
  Users,
  Warehouse,
} from "lucide-react";
import { api } from "../api/client";
import Button from "../components/Button";
import EmptyState from "../components/EmptyState";
import Notice from "../components/Notice";
import StatusPill from "../components/StatusPill";
import { useAuth } from "../hooks/useAuth";
import { formatDateTime, money } from "../lib/format";
import AdminManagementLayout from "../components/AdminManagementLayout";

const adminRequests = {
  products: () => api.getAdminProducts("?limit=6"),
  variants: () => api.getAdminVariants("?limit=6"),
  orders: () => api.getAdminOrders("?limit=8"),
  payments: () => api.getAdminPayments("?limit=6"),
  inventory: () => api.getAdminInventoryMovements("?limit=6"),
  reviews: () => api.getAdminReviews("?limit=6"),
  userStats: () => api.getAdminUserStats(),
};
function reportRangeQuery() {
  const to = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const fromDate = new Date(Date.now() - 29 * 86400000);
  const from = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric", month: "2-digit", day: "2-digit" }).format(fromDate);
  return `?from=${from}&to=${to}`;
}

function getRows(result) {
  return result.status === "fulfilled" ? result.value.data || [] : [];
}

function getTotal(result, rows) {
  if (result.status !== "fulfilled") return rows.length;
  return result.value.pagination?.totalItems ?? result.value.pagination?.total ?? rows.length;
}

function StatCard({ icon, label, value, hint, href }) {
  const content = (
    <>
      <span className="admin-stat-icon">{icon}</span>
      <span className="admin-stat-copy">
        <small>{label}</small>
        <strong>{value}</strong>
        <em>{hint}</em>
      </span>
    </>
  );

  if (href) return href.startsWith("/") ? <Link className="admin-stat-card" to={href}>{content}</Link> : <a className="admin-stat-card" href={href}>{content}</a>;
  return <div className="admin-stat-card">{content}</div>;
}

function AdminPanel({ title, icon, children, id, action }) {
  return (
    <section className="admin-panel" id={id}>
      <div className="admin-panel-header">
        <div className="section-heading">{icon}<h2>{title}</h2></div>
        {action}
      </div>
      {children}
    </section>
  );
}

function MiniSalesChart({ orders }) {
  const values = orders.slice(-7).map((order) => Number(order.totalAmount || 0));
  if (!values.length) return null;
  const max = Math.max(...values, 1);

  return (
    <div className="admin-chart" aria-label="Sales chart">
      {values.map((value, index) => (
        <span key={index} style={{ height: String(Math.max(18, (value / max) * 100)) + "%" }}>
          <em>{money(value)}</em>
        </span>
      ))}
    </div>
  );
}

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [dashboard, setDashboard] = useState({
    products: [],
    variants: [],
    orders: [],
    payments: [],
    inventory: [],
    reviews: [],
    userStats: null,
    totals: {},
  });

  const canLoad = user?.role === "ADMIN";

  const loadDashboard = useCallback(async () => {
    if (!canLoad) return;
    const keys = Object.keys(adminRequests);
    const results = await Promise.allSettled([...keys.map((key) => adminRequests[key]()), api.getAdminReports(reportRangeQuery())]);
    const reportResult = results[keys.length];
    const next = { totals: {}, report: reportResult.status === "fulfilled" ? reportResult.value.data?.report || null : null };

    keys.forEach((key, index) => {
      if (key === "userStats") {
        next.userStats = results[index].status === "fulfilled" ? results[index].value.data?.stats || null : null;
        if (results[index].status === "rejected") next.totals[key] = 0;
        return;
      }
      const rows = getRows(results[index]);
      next[key] = rows;
      next.totals[key] = getTotal(results[index], rows);
    });

    const failed = results.filter((result) => result.status === "rejected");
    setDashboard(next);
    setMessage(failed.length ? failed.length + " admin area" + (failed.length > 1 ? "s" : "") + " could not load. Check backend routes or your token." : "");
    setLoading(false);
  }, [canLoad]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const stats = useMemo(() => {
    const report = dashboard.report;
    const activeOrders = (report?.orderStatuses || []).filter(({ order_status }) => !["DELIVERED", "CANCELLED", "REFUNDED"].includes(order_status)).reduce((sum, row) => sum + Number(row.orders), 0);
    return { revenue: report?.sales?.gross_sales, sales: report?.sales?.units_sold, activeOrders, daily: report?.daily || [] };
  }, [dashboard]);

  if (!user) {
    return (
      <section className="simple-page">
        <EmptyState
          icon={<ShieldCheck size={32} />}
          title="Admin dashboard"
          description="Login with an admin account to manage catalog, stock, orders, payments, and reviews."
        >
          <Button to="/login">Login</Button>
        </EmptyState>
      </section>
    );
  }

  if (user.role !== "ADMIN") {
    return (
      <section className="simple-page">
        <EmptyState
          icon={<ShieldCheck size={32} />}
          title="Admin access only"
          description="Your customer account is working, but this page is for staff users with the ADMIN role."
        >
          <Button to="/account" variant="secondary">Back to account</Button>
        </EmptyState>
      </section>
    );
  }

  return (
    <AdminManagementLayout title="Store overview" actions={<button className="icon-button" type="button" title="Notifications" aria-label="Notifications"><Bell size={18}/></button>}>
        {message ? <Notice>{message}</Notice> : null}

        <div className="admin-content" id="admin-overview" aria-busy={loading}>
          <div className="admin-stat-grid">
            <StatCard href="/admin/users" icon={<Users size={22} />} label="Users" value={dashboard.userStats?.totalUsers ?? "-"} hint={dashboard.userStats ? `${dashboard.userStats.activeUsers} active · ${dashboard.userStats.inactiveUsers} inactive` : "Manage user accounts"} />
            <StatCard href="#admin-orders" icon={<ClipboardList size={22} />} label="Orders" value={dashboard.totals.orders ?? "-"} hint={String(stats.activeOrders.length) + " active"} />
            <StatCard href="/admin/reports" icon={<LineChart size={22} />} label="Gross order subtotal" value={stats.revenue === undefined ? "Unavailable" : money(stats.revenue)} hint="Last 30 days · excludes cancelled orders" />
            <StatCard href="/admin/reports/sales" icon={<Boxes size={22} />} label="Units sold" value={stats.sales ?? "-"} hint="Historical order item quantities" />
          </div>

          <div className="admin-dashboard-grid">
            <AdminPanel id="admin-reports" title="Sales chart" icon={<LineChart size={20} className="text-brand" />}>
              {stats.daily.length ? <MiniSalesChart orders={stats.daily.map((row) => ({ totalAmount: row.sales, createdAt: row.day }))} /> : <p className="muted">No sales activity to chart.</p>}
            </AdminPanel>

            <AdminPanel
              id="admin-orders"
              title="Recent orders"
              icon={<ClipboardList size={20} className="text-brand" />}
              action={<Button type="button" variant="secondary" size="sm" onClick={loadDashboard} disabled={loading}><RefreshCw size={16} /> Refresh</Button>}
            >
              <div className="admin-list">
                {dashboard.orders.length ? dashboard.orders.map((order) => (
                  <Link className="admin-row" to={"/orders/" + order.id} key={order.id}>
                    <span className="admin-row-main">
                      <strong>{order.orderNumber || order.id}</strong>
                      <small>{formatDateTime(order.createdAt)}</small>
                    </span>
                    <StatusPill status={order.orderStatus} />
                    <strong>{money(order.totalAmount)}</strong>
                  </Link>
                )) : <p className="muted">No order records found.</p>}
              </div>
            </AdminPanel>
          </div>

          <div className="admin-operations-grid">
            <AdminPanel title="Users" icon={<Users size={20} className="text-brand" />} action={<Button to="/admin/users" size="sm"><Users size={15}/> Manage users</Button>}>
              <div className="admin-workbench">
                <article className="admin-action-card"><strong>{dashboard.userStats?.administrators ?? "-"}</strong><p className="muted">Administrators</p></article>
                <article className="admin-action-card"><strong>{dashboard.userStats?.customers ?? "-"}</strong><p className="muted">Customers</p></article>
              </div>
            </AdminPanel>

            <AdminPanel id="admin-products" title="Products and variants" icon={<PackageSearch size={20} className="text-brand" />} action={<Button to="/admin/products" size="sm"><PackageSearch size={15}/> Manage products</Button>}>
              <div className="admin-workbench">
                {dashboard.products.map((product) => (
                  <article className="admin-action-card" key={product.id}>
                    <strong>{product.name}</strong>
                    <p className="muted">{product.brand?.name || "No brand"} - {product.category?.name || "No category"}</p>
                    <span>{money(product.minEffectivePrice ?? product.basePrice)}</span>
                  </article>
                ))}
                {dashboard.variants.map((variant) => (
                  <article className="admin-action-card" key={variant.id}>
                    <strong>{variant.sku || variant.name || "Variant"}</strong>
                    <p className="muted">{variant.product?.name || "Product variant"}</p>
                    <span>{Number(variant.stockQuantity ?? variant.stock ?? 0)} stock</span>
                  </article>
                ))}
                {!dashboard.products.length && !dashboard.variants.length ? <p className="muted">No catalog records found.</p> : null}
              </div>
            </AdminPanel>

            <AdminPanel id="admin-payments" title="Payments" icon={<CreditCard size={20} className="text-brand" />}>
              <div className="admin-list">
                {dashboard.payments.length ? dashboard.payments.map((payment) => (
                  <div className="admin-row" key={payment.id}>
                    <span className="admin-row-main">
                      <strong>{payment.provider || payment.paymentMethod || "Payment"}</strong>
                      <small>{payment.transactionId || payment.order?.orderNumber || formatDateTime(payment.createdAt)}</small>
                    </span>
                    <StatusPill status={payment.status} />
                    <strong>{money(payment.amount)}</strong>
                  </div>
                )) : <p className="muted">No payment records found.</p>}
              </div>
            </AdminPanel>

            <AdminPanel id="admin-notifications" title="Notifications and reviews" icon={<Bell size={20} className="text-brand" />}>
              <div className="admin-list">
                {dashboard.reviews.length ? dashboard.reviews.map((review) => (
                  <div className="admin-row" key={review.id}>
                    <span className="admin-row-main">
                      <strong>{review.title || review.product?.name || "Customer review"}</strong>
                      <small>{review.user?.email || String(review.rating || 0) + " star review"}</small>
                    </span>
                    <StatusPill status={review.status || "PUBLISHED"} />
                    <strong>{review.rating || "-"}/5</strong>
                  </div>
                )) : <p className="muted">No reviews found.</p>}
              </div>
            </AdminPanel>

            <AdminPanel id="admin-settings" title="Inventory and settings" icon={<Warehouse size={20} className="text-brand" />}>
              <div className="admin-list">
                {dashboard.inventory.length ? dashboard.inventory.map((movement) => (
                  <div className="admin-row" key={movement.id}>
                    <span className="admin-row-main">
                      <strong>{movement.type || movement.reason || "Stock movement"}</strong>
                      <small>{movement.variant?.sku || movement.productVariant?.sku || formatDateTime(movement.createdAt)}</small>
                    </span>
                    <StatusPill status={movement.type || movement.reason || "RECORDED"} />
                    <strong>{Number(movement.quantityChange ?? movement.quantity ?? 0)}</strong>
                  </div>
                )) : <p className="muted">No stock movement records found.</p>}
              </div>
            </AdminPanel>
          </div>
        </div>
    </AdminManagementLayout>
  );
}
