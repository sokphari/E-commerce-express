import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, KeyRound, Mail, Pencil, Phone, ShoppingBag, UserRoundX } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import Notice from "../components/Notice";
import TextField from "../components/TextField";
import { api } from "../api/client";
import { formatDateTime, money } from "../lib/format";
import { useAuth } from "../hooks/useAuth";

export default function AdminUserDetailPage() {
  const { id } = useParams();
  const { user: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const showReset = searchParams.get("resetPassword") === "1";
  const isSelf = account?.id === currentUser?.id;

  const loadUser = useCallback(async () => {
    try {
      const response = await api.getAdminUser(id);
      setAccount(response.data.user);
      setError("");
    } catch (requestError) { setError(requestError.message || "User could not be loaded."); }
    finally { setLoading(false); }
  }, [id]);

  useEffect(() => { loadUser(); }, [loadUser, reload]);

  async function updateStatus() {
    const nextStatus = account.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    if (nextStatus !== "ACTIVE" && !window.confirm(`Suspend ${account.firstName} ${account.lastName}? They will be signed out.`)) return;
    setSaving(true); setError("");
    try {
      await api.updateAdminUserStatus(id, nextStatus);
      setNotice(`Account ${nextStatus.toLowerCase()}.`); setReload((value) => value + 1);
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function archiveAccount() {
    if (!window.confirm(`Archive ${account.firstName} ${account.lastName}? This blocks sign-in and retains orders.`)) return;
    setSaving(true); setError("");
    try { await api.archiveAdminUser(id); setNotice("Account archived; order history is retained."); setReload((value) => value + 1); }
    catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function resetPassword(event) {
    event.preventDefault(); setPasswordError(""); setError("");
    if (password.length < 8 || password.length > 100) { setPasswordError("Use a password between 8 and 100 characters."); return; }
    if (password !== passwordConfirmation) { setPasswordError("Passwords do not match."); return; }
    setSaving(true);
    try {
      await api.resetAdminUserPassword(id, { password, passwordConfirmation });
      setPassword(""); setPasswordConfirmation(""); setSearchParams({});
      setNotice("Password reset. Existing sessions were revoked.");
    } catch (requestError) { setPasswordError(requestError.message); }
    finally { setSaving(false); }
  }

  return <AdminManagementLayout title="User details" actions={<><Button to={`/admin/users/${id}/edit`} variant="secondary"><Pencil size={16}/> Edit user</Button><Button to="/admin/users" variant="ghost"><ArrowLeft size={16}/> Users</Button></>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}{notice ? <Notice tone="success">{notice}</Notice> : null}
    {loading ? <div className="admin-form-skeleton"><span className="skeleton"/><span className="skeleton"/></div> : account ? <>
      <section className="admin-panel admin-user-profile-panel">
        <div className="admin-user-profile-avatar">{`${account.firstName?.[0] || ""}${account.lastName?.[0] || ""}`.toUpperCase()}</div>
        <div className="admin-user-profile-main">
          <div className="admin-user-profile-heading"><div><p className="eyebrow">{account.role === "ADMIN" ? "Administrator account" : "Customer account"}</p><h2>{account.firstName} {account.lastName}</h2></div><span className={`admin-user-status status-${account.deletedAt ? "archived" : account.status.toLowerCase()}`}><i/>{account.deletedAt ? "Archived" : account.status}</span></div>
          <div className="admin-user-contact-grid"><span><Mail size={16}/>{account.email}</span><span><Phone size={16}/>{account.phone || "No phone number"}</span><span><CalendarDays size={16}/>Registered {formatDateTime(account.createdAt)}</span></div>
          <div className="admin-user-detail-actions">
            {!isSelf ? <Button variant="secondary" size="sm" onClick={updateStatus} disabled={saving}><UserRoundX size={15}/>{account.status === "ACTIVE" ? "Suspend account" : "Activate account"}</Button> : <span className="muted">Your own account is protected.</span>}
            {!account.deletedAt && !isSelf ? <Button variant="dangerGhost" size="sm" onClick={archiveAccount} disabled={saving}><UserRoundX size={15}/> Archive</Button> : null}
            {!account.deletedAt ? <Button variant="secondary" size="sm" onClick={() => setSearchParams(showReset ? {} : { resetPassword: "1" })}><KeyRound size={15}/>{showReset ? "Close password reset" : "Reset password"}</Button> : null}
          </div>
        </div>
      </section>
      <div className="admin-user-detail-grid">
        <section className="admin-panel"><header><h2>Account summary</h2><p>Role, status, and registration.</p></header><dl className="admin-user-description-list"><div><dt>Role</dt><dd>{account.role}</dd></div><div><dt>Account status</dt><dd>{account.deletedAt ? "Archived" : account.status}</dd></div><div><dt>Email verified</dt><dd>{account.emailVerifiedAt ? formatDateTime(account.emailVerifiedAt) : "Not verified"}</dd></div><div><dt>Last updated</dt><dd>{formatDateTime(account.updatedAt)}</dd></div></dl></section>
        <section className="admin-panel"><header><h2>Order activity</h2><p>Historical orders stay connected to this account.</p></header><div className="admin-user-order-stats"><span><ShoppingBag size={18}/><small>Orders</small><strong>{account.orderCount}</strong></span><span><ShoppingBag size={18}/><small>Total spent</small><strong>{money(account.totalSpent)}</strong></span></div></section>
      </div>
      {showReset ? <section className="admin-panel"><header><h2>Set a new password</h2><p>The password is hashed. Active refresh sessions are revoked and existing access tokens become invalid.</p></header><form className="admin-user-form" onSubmit={resetPassword}><div className="admin-form-grid"><TextField label="New password *" type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)}/><TextField label="Confirm new password *" type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)}/></div>{passwordError ? <p className="admin-user-field-error" role="alert">{passwordError}</p> : null}<div className="admin-form-footer"><button type="button" onClick={() => setSearchParams({})}>Cancel</button><Button type="submit" disabled={saving}>{saving ? "Resetting…" : "Reset password"}</Button></div></form></section> : null}
    </> : <Notice tone="danger">User not found.</Notice>}
  </AdminManagementLayout>;
}
