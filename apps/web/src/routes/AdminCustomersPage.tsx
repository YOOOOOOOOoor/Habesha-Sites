import { useEffect, useState, type FormEvent } from "react";
import { notify, reportFormErrors } from "@/lib/notify";
import { Link } from "react-router";
import { ArrowRight, ChevronRight, RotateCcw, UserPlus, Users, X } from "lucide-react";
import { AdminCustomerCreateInputSchema } from "@habesha/contracts";
import { createAdminCustomer, fetchAdminCustomers } from "@/features/admin/adminApi";
import { BaseSelect } from "@/components/ui/select";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";
import { controlClassName } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/panel";
import { AdminEmptyState, AdminPagination, AdminSearchField, AdminStatusBadge, AdminToolbar, adminTableHeadClassName } from "@/components/admin/AdminUI";
import { cx } from "@/lib/cx";

type Filters = { q: string; accountStatus: "" | "active" | "inactive" | "invited"; subscriptionState: "" | "awaiting_payment" | "active" | "grace" | "expired" | "cancelled" | "manually_deactivated"; trialState: "" | "none" | "active" | "expired"; acquisitionType: "" | "admin_created" | "self_service" };
const emptyFilters: Filters = { q: "", accountStatus: "", subscriptionState: "", trialState: "", acquisitionType: "" };
const pageSize = 20;
const toolbarControlClassName = "h-9 min-h-9 py-1.5 pointer-coarse:min-h-11";
const subscriptionLabel: Record<string, string> = { awaiting_payment: "Awaiting payment", active: "Active", grace: "Grace period", expired: "Expired", cancelled: "Cancelled", manually_deactivated: "Manually deactivated" };
const trialLabel: Record<string, string> = { none: "No trial", active: "Trial active", expired: "Trial expired" };

function responseError(cause: unknown) {
  const error = cause as { response?: { data?: { error?: { message?: string } } }; message?: string };
  return error.response?.data?.error?.message ?? error.message ?? "The request could not be completed. Please try again.";
}

export function AdminCustomersPage() {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchAdminCustomers>>>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [createError, setCreateError] = useState("");
  const [createField, setCreateField] = useState<"displayName" | "email" | "">("");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Awaited<ReturnType<typeof createAdminCustomer>>>();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [filters.q]);
  useEffect(() => {
    if (filters.q.trim() !== debouncedQuery) return;
    let live = true;
    setLoading(true); setError("");
    void fetchAdminCustomers({ q: debouncedQuery || undefined, accountStatus: filters.accountStatus || undefined, subscriptionState: filters.subscriptionState || undefined, trialState: filters.trialState || undefined, acquisitionType: filters.acquisitionType || undefined, limit: pageSize, offset })
      .then(result => { if (live) setData(result); })
      .catch(cause => { if (live) setError(responseError(cause)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [filters.q, filters.accountStatus, filters.subscriptionState, filters.trialState, filters.acquisitionType, debouncedQuery, offset, reload]);

  const update = <K extends keyof Filters>(key: K, value: Filters[K]) => { setFilters(old => ({ ...old, [key]: value })); setOffset(0); };
  const resetFilters = () => { setFilters(emptyFilters); setDebouncedQuery(""); setOffset(0); };
  const accountLabel = (customer: NonNullable<typeof data>["customers"][number]) => customer.activationState === "invited" ? "Invited" : customer.isActive ? "Active" : "Inactive";
  const rangeStart = data?.total ? offset + 1 : 0;
  const rangeEnd = Math.min(offset + pageSize, data?.total ?? 0);

  const submitCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setCreateError(""); setCreateField("");
    const parsed = AdminCustomerCreateInputSchema.safeParse({ displayName, email });
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Enter a valid name and email address.";
      const field = parsed.error.issues[0]?.path[0] === "displayName" ? "displayName" : "email";
      setCreateError(message); setCreateField(field);
      reportFormErrors([{ element: document.getElementById(`admin-customer-${field}`), invalid: true }], message);
      return;
    }
    setCreating(true);
    try {
      const result = await createAdminCustomer(parsed.data);
      setCreated(result); setCreateOpen(false); setDisplayName(""); setEmail("");
      setFilters(emptyFilters); setDebouncedQuery(""); setOffset(0); setReload(value => value + 1);
    } catch (cause) { notify.failure(cause, "The request could not be completed. Please try again."); }
    finally { setCreating(false); }
  };

  return <div className="space-y-6">
    <PageHeader title="Customers" description="Search and manage customer accounts, review their account and subscription status, or invite a new customer." actions={<button onClick={() => { setCreateError(""); setCreateField(""); setCreated(undefined); setCreateOpen(true); }} className={buttonClassName({})} type="button"><UserPlus aria-hidden="true" size={16}/>Add Customer</button>}/>

    {created && <section aria-label="Customer created" className="flex flex-wrap items-start justify-between gap-4 rounded-card border border-success/30 bg-success-soft p-4 text-success"><div className="min-w-0"><p className="font-semibold">Customer account created</p><p className="mt-1 text-sm">{created.customer.displayName} ({created.customer.email}) is set up as an unpaid account with no trial.</p>{created.activation.delivery === "email" ? <p className="mt-1 text-sm">An activation email was sent. The customer can set their password from that invitation.</p> : <><p className="mt-1 text-sm">Share this activation link privately. It expires in 72 hours.</p>{created.activation.invitationUrl && <a className="mt-2 block break-all text-sm font-semibold underline underline-offset-2" href={created.activation.invitationUrl}>{created.activation.invitationUrl}</a>}</>}</div><button aria-label="Dismiss customer created message" onClick={() => setCreated(undefined)} type="button" className="rounded-control p-1.5 hover:bg-success/15 focus-visible:outline-2 focus-visible:outline-ring"><X size={18}/></button></section>}

    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger"><span>{error}</span><button className={buttonClassName({ variant: "destructive", size: "sm" })} onClick={() => setReload(value => value + 1)} type="button">Retry</button></div>}
    <section className={cardClassName({ padding: "none", className: "overflow-hidden" })} aria-label="Customers">
      <AdminToolbar label="Customer filters">
        <AdminSearchField className="w-full sm:min-w-56 sm:flex-1" label="Search customers" onChange={value => update("q", value)} placeholder="Name or email" value={filters.q}/>
        <div className="w-[calc(50%-0.25rem)] sm:w-48"><BaseSelect ariaLabel="Account status filter" className={toolbarControlClassName} value={filters.accountStatus} onValueChange={value => update("accountStatus", value as Filters["accountStatus"])} options={[{ value: "", label: "All account statuses" }, { value: "active", label: "Active" }, { value: "invited", label: "Invited" }, { value: "inactive", label: "Inactive" }]}/></div>
        <div className="w-[calc(50%-0.25rem)] sm:w-56"><BaseSelect ariaLabel="Subscription status filter" className={toolbarControlClassName} value={filters.subscriptionState} onValueChange={value => update("subscriptionState", value as Filters["subscriptionState"])} options={[{ value: "", label: "All subscription statuses" }, { value: "awaiting_payment", label: "Awaiting payment" }, { value: "active", label: "Active" }, { value: "grace", label: "Grace period" }, { value: "expired", label: "Expired" }, { value: "cancelled", label: "Cancelled" }, { value: "manually_deactivated", label: "Manually deactivated" }]}/></div>
        <div className="w-[calc(50%-0.25rem)] sm:w-44"><BaseSelect ariaLabel="Trial status filter" className={toolbarControlClassName} value={filters.trialState} onValueChange={value => update("trialState", value as Filters["trialState"])} options={[{ value: "", label: "All trial statuses" }, { value: "none", label: "No trial" }, { value: "active", label: "Active trial" }, { value: "expired", label: "Expired trial" }]}/></div>
        <div className="w-[calc(50%-0.25rem)] sm:w-48"><BaseSelect ariaLabel="Customer source filter" className={toolbarControlClassName} value={filters.acquisitionType} onValueChange={value => update("acquisitionType", value as Filters["acquisitionType"])} options={[{ value: "", label: "All customer sources" }, { value: "admin_created", label: "Admin-created" }, { value: "self_service", label: "Self-service" }]}/></div>
        <button className={buttonClassName({ variant: "ghost", size: "sm" })} onClick={resetFilters} type="button" disabled={Object.values(filters).every(value => value === "")}><RotateCcw aria-hidden="true" size={14}/>Reset filters</button>
        <span className="ml-auto text-[13px] text-muted-foreground max-sm:w-full">Filters combine · {data?.total ?? 0} customers</span>
      </AdminToolbar>
      {loading ? <div role="status" className="p-12 text-center text-sm text-muted-foreground">Loading customers…</div> : !error && data?.customers.length === 0 ? <AdminEmptyState icon={<Users size={18}/>} title="No customers found" description="Try changing or resetting your filters, or add a customer account."/> : data?.customers.length ? <>
        {/* Phones: one card per customer, no sideways scrolling. */}
        <ul aria-label="Customer list" className="grid divide-y divide-border md:hidden">{data.customers.map(customer => <li className="px-4 py-4" key={customer.id}>
          <div className="flex min-w-0 items-start gap-3">
            <CustomerAvatar name={customer.displayName}/>
            <div className="min-w-0 flex-1">
              <Link className="break-words text-sm font-semibold text-foreground hover:text-brass hover:underline" to={"/admin/customers/" + customer.id}>{customer.displayName}</Link>
              <p className="break-all text-[13px] text-muted-foreground">{customer.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5"><AdminStatusBadge tone={accountTone(customer)}>{accountLabel(customer)}</AdminStatusBadge><Badge>{customer.planName || "No plan"}</Badge></div>
            </div>
            <Link aria-label={"Open " + customer.displayName} className="grid size-9 shrink-0 place-items-center rounded-control text-faint-foreground hover:bg-muted hover:text-foreground" to={"/admin/customers/" + customer.id}><ChevronRight aria-hidden="true" size={16}/></Link>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 pl-12 text-[13px]">
            <div><dt className="text-xs text-muted-foreground">Subscription</dt><dd className="font-medium">{subscriptionLabel[customer.subscriptionState ?? ""] ?? "No subscription status"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Trial</dt><dd className="font-medium">{trialLabel[customer.trialState ?? "none"] ?? "Trial status unavailable"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Websites</dt><dd className="font-medium">{customer.websiteCount} owned{customer.memberWebsiteCount > 0 ? ` · member of ${customer.memberWebsiteCount}` : ""}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Registered</dt><dd className="font-medium">{new Date(customer.createdAt).toLocaleDateString()}</dd></div>
          </dl>
        </li>)}</ul>
        {/* Tablets and up: the full table, scrolling sideways only if the column is narrow. */}
        <div className="overflow-x-auto max-md:hidden"><table className="w-full min-w-[820px] text-left text-sm"><thead><tr>{["Customer", "Plan", "Subscription", "Websites", "Registered", "Account", ""].map((heading, index) => <th className={cx(adminTableHeadClassName, "whitespace-nowrap", heading === "Websites" && "text-right")} key={heading + index} scope="col">{heading || <span className="sr-only">Actions</span>}</th>)}</tr></thead><tbody className="divide-y divide-border">{data.customers.map(customer => <tr className="transition-colors hover:bg-surface-secondary" key={customer.id}>
          <td className="px-4 py-3 sm:px-5"><div className="flex min-w-0 items-center gap-3"><CustomerAvatar name={customer.displayName}/><div className="min-w-0"><Link className="font-semibold text-foreground hover:text-brass hover:underline" to={"/admin/customers/" + customer.id}>{customer.displayName}</Link><p className="mt-0.5 truncate text-[13px] text-muted-foreground">{customer.email}</p></div></div></td>
          <td className="px-4 py-3 sm:px-5"><Badge>{customer.planName || "No plan"}</Badge></td>
          <td className="px-4 py-3 sm:px-5"><AdminStatusBadge tone={subscriptionTone(customer.subscriptionState)}>{subscriptionLabel[customer.subscriptionState ?? ""] ?? "No subscription status"}</AdminStatusBadge><p className="mt-1 text-xs text-muted-foreground">{trialLabel[customer.trialState ?? "none"] ?? "Trial status unavailable"}</p></td>
          <td className="px-4 py-3 text-right sm:px-5"><p className="font-semibold tabular-nums">{customer.websiteCount} owned</p>{customer.memberWebsiteCount > 0 && <p className="mt-0.5 text-xs text-muted-foreground">Editor/Viewer on {customer.memberWebsiteCount}</p>}{customer.websiteCount > 1 && <p className="mt-0.5 text-xs text-muted-foreground">Subscription is account-wide</p>}</td>
          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground sm:px-5">{new Date(customer.createdAt).toLocaleDateString()}</td>
          <td className="px-4 py-3 sm:px-5"><AdminStatusBadge tone={accountTone(customer)}>{accountLabel(customer)}</AdminStatusBadge></td>
          <td className="px-4 py-3 text-right sm:px-5"><Link aria-label={"Open " + customer.displayName} className={buttonClassName({ variant: "secondary", size: "sm" })} to={"/admin/customers/" + customer.id}>View<ArrowRight aria-hidden="true" size={14}/></Link></td>
        </tr>)}</tbody></table></div>
      </> : null}
      <AdminPagination summary={<>Showing {rangeStart}–{rangeEnd} of {data?.total ?? 0} customers<span aria-live="polite" className="max-sm:hidden"> · Page {data?.total ? Math.floor(offset / pageSize) + 1 : 0} of {data?.total ? Math.ceil(data.total / pageSize) : 0}</span></>} onPrevious={() => setOffset(current => Math.max(0, current - pageSize))} onNext={() => setOffset(current => current + pageSize)} previousDisabled={!offset || loading} nextDisabled={!data || offset + pageSize >= data.total || loading}/>
    </section>

    {createOpen && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 sm:items-center sm:p-4" onMouseDown={event => { if (event.target === event.currentTarget) setCreateOpen(false); }}><section aria-labelledby="add-customer-title" aria-modal="true" className="max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-t-sheet border border-border bg-card p-5 shadow-overlay sm:rounded-sheet sm:p-6" role="dialog"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Customer management</p><h2 className="mt-1 text-lg font-bold tracking-[-0.01em]" id="add-customer-title">Add Customer</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Create an unpaid account and send an activation invitation. No password, paid subscription, website, or trial will be created automatically.</p></div><button aria-label="Close Add Customer" className="rounded-control p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setCreateOpen(false)} type="button"><X size={18}/></button></div><form className="mt-5 space-y-4" onSubmit={event => void submitCreate(event)}><label className="grid gap-1.5 text-sm font-medium">Customer name<input aria-invalid={createField === "displayName" || undefined} autoComplete="name" className={cx(controlClassName, "min-h-10 font-normal pointer-coarse:min-h-11")} id="admin-customer-displayName" maxLength={120} onChange={event => setDisplayName(event.target.value)} required value={displayName}/></label><label className="grid gap-1.5 text-sm font-medium">Email address<input aria-invalid={createField === "email" || undefined} autoComplete="email" className={cx(controlClassName, "min-h-10 font-normal pointer-coarse:min-h-11")} id="admin-customer-email" onChange={event => setEmail(event.target.value)} required type="email" value={email}/></label>{createError && <p className="rounded-control border border-danger/25 bg-danger-soft p-3 text-sm text-danger" role="alert">{createError}</p>}<div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end"><button className={buttonClassName({ variant: "secondary" })} disabled={creating} onClick={() => setCreateOpen(false)} type="button">Cancel</button><button className={buttonClassName({})} disabled={creating} type="submit"><Users aria-hidden="true" size={16}/>{creating ? "Creating…" : "Create account"}</button></div></form></section></div>}
  </div>;
}

function initials(name: string) {
  return name.split(/\s+/u).filter(Boolean).slice(0, 2).map(part => part[0]!.toUpperCase()).join("") || "?";
}

function CustomerAvatar({ name }: { name: string }) {
  return <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-muted text-xs font-bold text-secondary-foreground">{initials(name)}</span>;
}

function subscriptionTone(state: string | null | undefined): BadgeTone {
  if (state === "active") return "success";
  if (state === "awaiting_payment" || state === "grace") return "warning";
  if (state === "expired" || state === "manually_deactivated") return "danger";
  return "neutral";
}

function accountTone(customer: { activationState?: string | null; isActive: boolean }): BadgeTone {
  return customer.activationState === "invited" ? "warning" : customer.isActive ? "success" : "neutral";
}
