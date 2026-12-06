import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ShieldCheck, UserPlus } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import Notice from "../components/Notice";
import TextField from "../components/TextField";
import { api } from "../api/client";
import { useAuth } from "../hooks/useAuth";

const blankForm = { firstName: "", lastName: "", email: "", phone: "", role: "CUSTOMER", status: "ACTIVE", password: "", passwordConfirmation: "" };

export default function AdminUserFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();
  const editing = Boolean(id);
  const [form, setForm] = useState(blankForm);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [isSelf, setIsSelf] = useState(false);

  useEffect(() => {
    if (!editing) return undefined;
    let active = true;
    api.getAdminUser(id).then((response) => {
      if (!active) return;
      const account = response.data.user;
      setForm({ ...blankForm, ...account, phone: account.phone || "" });
      setIsSelf(account.id === currentUser?.id);
    }).catch((requestError) => {
      if (active) setError(requestError.message || "User could not be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [editing, id, currentUser?.id]);

  function setField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: "" }));
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true); setError(""); setFieldErrors({});
    if (!editing && form.password !== form.passwordConfirmation) {
      setFieldErrors({ passwordConfirmation: "Passwords do not match." });
      setSaving(false);
      return;
    }
    const payload = {
      firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim(),
      phone: form.phone.trim() || null, role: form.role, status: form.status,
    };
    if (!editing) { payload.password = form.password; payload.passwordConfirmation = form.passwordConfirmation; }
    try {
      const response = editing ? await api.updateAdminUser(id, payload) : await api.createAdminUser(payload);
      const saved = response.data.user;
      navigate(editing ? `/admin/users/${id}` : `/admin/users/${saved.id}`, { replace: true });
    } catch (requestError) {
      setError(requestError.message || "User could not be saved.");
      const nextErrors = {};
      for (const item of requestError.errors || []) {
        const field = item.path?.split(".").at(-1);
        if (field) nextErrors[field] = item.message;
      }
      setFieldErrors(nextErrors);
    } finally { setSaving(false); }
  }

  const fieldProps = (name) => ({ "aria-invalid": Boolean(fieldErrors[name]), "aria-describedby": fieldErrors[name] ? `${name}-error` : undefined });
  const renderError = (name) => fieldErrors[name] ? <small className="admin-user-field-error" id={`${name}-error`}>{fieldErrors[name]}</small> : null;

  return <AdminManagementLayout title={editing ? "Edit user" : "Create user"} actions={<Button to={editing ? `/admin/users/${id}` : "/admin/users"} variant="secondary"><ArrowLeft size={16}/> Back to users</Button>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {loading ? <div className="admin-form-skeleton"><span className="skeleton"/><span className="skeleton"/></div> : <form className="admin-user-form" onSubmit={submit}>
      <section className="admin-panel"><header><h2>Account information</h2><p>Enter the user’s contact details and account access.</p></header>
        <div className="admin-form-grid">
          <div><TextField label="First name *" required maxLength={100} autoComplete="given-name" value={form.firstName} onChange={(event) => setField("firstName", event.target.value)} {...fieldProps("firstName")}/>{renderError("firstName")}</div>
          <div><TextField label="Last name *" required maxLength={100} autoComplete="family-name" value={form.lastName} onChange={(event) => setField("lastName", event.target.value)} {...fieldProps("lastName")}/>{renderError("lastName")}</div>
          <div><TextField label="Email address *" type="email" required maxLength={255} autoComplete="email" value={form.email} onChange={(event) => setField("email", event.target.value)} {...fieldProps("email")}/>{renderError("email")}</div>
          <TextField label="Phone number" type="tel" maxLength={30} autoComplete="tel" value={form.phone} onChange={(event) => setField("phone", event.target.value)} placeholder="Optional"/>
          <label><span>Role</span><select value={form.role} disabled={isSelf} onChange={(event) => setField("role", event.target.value)}><option value="CUSTOMER">Customer</option><option value="ADMIN">Administrator</option></select>{isSelf ? <small>Your own administrator role is protected.</small> : null}{renderError("role")}</label>
          <label><span>Account status</span><select value={form.status} disabled={isSelf} onChange={(event) => setField("status", event.target.value)}><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="BLOCKED">Blocked</option></select>{isSelf ? <small>You cannot suspend or block your own account.</small> : null}{renderError("status")}</label>
        </div>
      </section>
      {!editing ? <section className="admin-panel"><header><h2>Initial password</h2><p>Set a temporary sign-in password for the new account.</p></header><div className="admin-form-grid">
        <div><TextField label="Password *" type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={form.password} onChange={(event) => setField("password", event.target.value)} {...fieldProps("password")}/>{renderError("password")}</div>
        <div><TextField label="Confirm password *" type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={form.passwordConfirmation} onChange={(event) => setField("passwordConfirmation", event.target.value)} {...fieldProps("passwordConfirmation")}/>{renderError("passwordConfirmation")}</div>
      </div><p className="admin-user-security-note"><ShieldCheck size={16}/> Passwords are hashed and never returned by the API.</p></section> : null}
      <footer className="admin-form-footer"><Link to={editing ? `/admin/users/${id}` : "/admin/users"}>Cancel</Link><Button type="submit" disabled={saving}>{editing ? <ShieldCheck size={16}/> : <UserPlus size={16}/>} {saving ? "Saving…" : editing ? "Save changes" : "Create user"}</Button></footer>
    </form>}
  </AdminManagementLayout>;
}
