import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, MoreHorizontal, Pencil, Plus, RefreshCw, RotateCcw, Search, Shield, ShieldCheck, UserRound, UserRoundX, Users } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import { api } from "../api/client";
import { formatDateTime } from "../lib/format";
import { useAuth } from "../hooks/useAuth";

const emptyStats = { totalUsers: 0, activeUsers: 0, inactiveUsers: 0, administrators: 0, customers: 0 };

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [stats, setStats] = useState(emptyStats);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [limit, setLimit] = useState(10);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      const query = new URLSearchParams({ page: String(page), limit: String(limit), sort });
      if (search.trim()) query.set("search", search.trim());
      if (role) query.set("role", role);
      if (status) query.set("status", status);
      if (createdFrom) query.set("createdFrom", createdFrom);
      if (createdTo) query.set("createdTo", createdTo);
      try {
        const [list, summary] = await Promise.all([api.getAdminUsers(`?${query}`), api.getAdminUserStats()]);
        if (!active) return;
        setUsers((list.data || []).map((user, index) => ({ ...user, rowNumber: (page - 1) * limit + index + 1 })));
        setPagination({ ...(list.pagination || {}), page, limit, total: list.pagination?.total ?? 0, totalPages: list.pagination?.totalPages || 1 });
        setStats(summary.data?.stats || emptyStats);
      } catch (requestError) {
        if (active) setError(requestError.message || "Users could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }, search ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [page, limit, search, role, status, createdFrom, createdTo, sort, reload]);

  const setFilter = (setter, value) => { setter(value); setPage(1); };
  const resetFilters = () => {
    setSearch(""); setRole(""); setStatus(""); setCreatedFrom(""); setCreatedTo(""); setSort("newest"); setLimit(10); setPage(1);
  };

  async function changeStatus(user) {
    const next = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    if (next !== "ACTIVE" && !window.confirm(`Suspend ${user.firstName} ${user.lastName}? Their active sessions will be revoked.`)) return;
    try {
      await api.updateAdminUserStatus(user.id, next);
      setNotice(`${user.firstName} ${user.lastName} is now ${next.toLowerCase()}.`);
      setReload((value) => value + 1);
    } catch (requestError) { setError(requestError.message); }
  }

  async function archiveUser(user) {
    if (!window.confirm(`Archive ${user.firstName} ${user.lastName}? Their account will be blocked; orders will be retained.`)) return;
    try {
      await api.archiveAdminUser(user.id);
      setNotice(`${user.firstName} ${user.lastName} was archived.`);
      setReload((value) => value + 1);
    } catch (requestError) { setError(requestError.message); }
  }

  const columns = useMemo(() => [
    { key: "rowNumber", header: "#" },
    { key: "identity", header: "User", render: (user) => <span className="admin-user-identity"><span className="admin-user-avatar" aria-hidden="true">{`${user.firstName?.[0] || ""}${user.lastName?.[0] || ""}`.toUpperCase()}</span><span><strong>{user.firstName} {user.lastName}</strong><small>{user.email}</small></span></span> },
    { key: "phone", header: "Phone", render: (user) => user.phone || "—" },
    { key: "role", header: "Role", render: (user) => <span className={`admin-user-role ${user.role === "ADMIN" ? "is-admin" : ""}`}>{user.role === "ADMIN" ? <ShieldCheck size={14}/> : <UserRound size={14}/>} {user.role}</span> },
    { key: "status", header: "Status", render: (user) => <span className={`admin-user-status status-${user.deletedAt ? "archived" : user.status.toLowerCase()}`}><i/>{user.deletedAt ? "Archived" : user.status}</span> },
    { key: "createdAt", header: "Registered", render: (user) => formatDateTime(user.createdAt) },
    { key: "actions", header: "Actions", render: (user) => <details className="admin-action-menu"><summary aria-label={`Actions for ${user.firstName} ${user.lastName}`}><MoreHorizontal size={18}/></summary><div className="admin-action-menu-list"><Link to={`/admin/users/${user.id}`}><Eye size={15}/> View details</Link><Link to={`/admin/users/${user.id}/edit`}><Pencil size={15}/> Edit user</Link>{user.id !== currentUser?.id ? <button type="button" onClick={() => changeStatus(user)}><RotateCcw size={15}/> {user.status === "ACTIVE" ? "Suspend account" : "Activate account"}</button> : null}{!user.deletedAt ? <Link to={`/admin/users/${user.id}?resetPassword=1`}><Shield size={15}/> Reset password</Link> : null}{!user.deletedAt && user.id !== currentUser?.id ? <button type="button" className="is-danger" onClick={() => archiveUser(user)}><UserRoundX size={15}/> Archive account</button> : null}</div></details> },
  ], [currentUser?.id]);

  return <AdminManagementLayout title="User management" actions={<Button to="/admin/users/create"><Plus size={17}/> Create user</Button>}>
    {notice ? <Notice tone="success">{notice}</Notice> : null}
    {error ? <Notice tone="danger">{error}</Notice> : null}
    <div className="admin-user-stat-grid" aria-label="User statistics">
      <article><Users size={19}/><span>Total users</span><strong>{stats.totalUsers}</strong></article>
      <article><UserRound size={19}/><span>Active users</span><strong>{stats.activeUsers}</strong></article>
      <article><UserRoundX size={19}/><span>Inactive users</span><strong>{stats.inactiveUsers}</strong></article>
      <article><ShieldCheck size={19}/><span>Administrators</span><strong>{stats.administrators}</strong></article>
      <article><UserRound size={19}/><span>Customers</span><strong>{stats.customers}</strong></article>
    </div>
    <section className="admin-user-filters" aria-label="Filter users">
      <label className="admin-user-search"><span>Search users</span><span><Search size={17}/><input value={search} onChange={(event) => setFilter(setSearch, event.target.value)} placeholder="Name, email, or phone"/></span></label>
      <label><span>Role</span><select value={role} onChange={(event) => setFilter(setRole, event.target.value)}><option value="">All roles</option><option value="ADMIN">Administrator</option><option value="CUSTOMER">Customer</option></select></label>
      <label><span>Status</span><select value={status} onChange={(event) => setFilter(setStatus, event.target.value)}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="BLOCKED">Blocked</option><option value="ARCHIVED">Archived</option></select></label>
      <label><span>Registered from</span><input type="date" value={createdFrom} onChange={(event) => setFilter(setCreatedFrom, event.target.value)}/></label>
      <label><span>Registered to</span><input type="date" value={createdTo} onChange={(event) => setFilter(setCreatedTo, event.target.value)}/></label>
      <label><span>Sort by</span><select value={sort} onChange={(event) => setFilter(setSort, event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name_asc">Name A–Z</option><option value="name_desc">Name Z–A</option><option value="email_asc">Email A–Z</option><option value="email_desc">Email Z–A</option></select></label>
      <label><span>Rows per page</span><select value={limit} onChange={(event) => setFilter(setLimit, Number(event.target.value))}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label>
      <div className="admin-user-filter-actions"><Button variant="secondary" size="sm" onClick={resetFilters}>Reset filters</Button><Button variant="secondary" size="sm" onClick={() => setReload((value) => value + 1)} disabled={loading}><RefreshCw size={15}/> Refresh</Button></div>
    </section>
    <section className="admin-panel admin-user-table-panel"><header className="admin-panel-header"><div><h2>Accounts</h2><p>{pagination.total} users found</p></div></header><DataTable columns={columns} rows={users} loading={loading} emptyMessage={error ? "Users could not be loaded." : "No users match the selected filters."} pagination={{ ...pagination, totalItems: pagination.total }} onPageChange={setPage}/></section>
  </AdminManagementLayout>;
}
