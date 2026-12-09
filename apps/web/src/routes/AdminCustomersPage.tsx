import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ArrowRight, Plus, Search, Users, X } from "lucide-react";
import { AdminCustomerCreateInputSchema } from "@habesha/contracts";
import { createAdminCustomer, fetchAdminCustomers } from "@/features/admin/adminApi";
import { BaseSelect } from "@/components/ui/select";

type Filters = { q: string; accountStatus: "" | "active" | "inactive" | "invited"; subscriptionState: "" | "awaiting_payment" | "active" | "grace" | "expired" | "cancelled" | "manually_deactivated"; trialState: "" | "none" | "active" | "expired"; acquisitionType: "" | "admin_created" | "self_service" };
const emptyFilters: Filters = { q: "", accountStatus: "", subscriptionState: "", trialState: "", acquisitionType: "" };
const pageSize = 20;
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
    event.preventDefault(); setCreateError("");
    const parsed = AdminCustomerCreateInputSchema.safeParse({ displayName, email });
    if (!parsed.success) { setCreateError(parsed.error.issues[0]?.message ?? "Enter a valid name and email address."); return; }
    setCreating(true);
    try {
      const result = await createAdminCustomer(parsed.data);
      setCreated(result); setCreateOpen(false); setDisplayName(""); setEmail("");
      setFilters(emptyFilters); setDebouncedQuery(""); setOffset(0); setReload(value => value + 1);
    } catch (cause) { setCreateError(responseError(cause)); }
    finally { setCreating(false); }
  };

  return <div className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-sm font-medium text-primary">Platform</p><h1 className="text-3xl font-semibold tracking-tight">Customers</h1><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Search and manage customer accounts, review their account and subscription status, or invite a new customer.</p></div>
      <button onClick={() => { setCreateError(""); setCreated(undefined); setCreateOpen(true); }} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2.5 font-medium text-primary-foreground hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" type="button"><Plus aria-hidden="true" size={17}/>Add Customer</button>
    </header>

    {created && <section aria-label="Customer created" className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950"><div><p className="font-semibold">Customer account created</p><p className="mt-1 text-sm">{created.customer.displayName} ({created.customer.email}) is set up as an unpaid account with no trial.</p>{created.activation.delivery === "email" ? <p className="mt-1 text-sm">An activation email was sent. The customer can set their password from that invitation.</p> : <><p className="mt-1 text-sm">Share this activation link privately. It expires in 72 hours.</p>{created.activation.invitationUrl && <a className="mt-2 block break-all text-sm font-medium underline" href={created.activation.invitationUrl}>{created.activation.invitationUrl}</a>}</>}</div><button aria-label="Dismiss customer created message" onClick={() => setCreated(undefined)} type="button" className="rounded p-1 hover:bg-emerald-100"><X size={18}/></button></section>}

    <section aria-label="Customer filters" className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1fr)_repeat(4,minmax(145px,190px))]">
      <label className="relative flex min-w-0"><span className="sr-only">Search customers</span><Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-muted-foreground" size={17}/><input aria-label="Search customers" className="admin-search-input min-h-11 min-w-0 w-full rounded-lg border border-input bg-background py-2.5 pl-10 pr-3" placeholder="Name or email" value={filters.q} onChange={event => update("q", event.target.value)}/></label>
      <BaseSelect ariaLabel="Account status filter" value={filters.accountStatus} onValueChange={value => update("accountStatus", value as Filters["accountStatus"])} options={[{ value: "", label: "All account statuses" }, { value: "active", label: "Active" }, { value: "invited", label: "Invited" }, { value: "inactive", label: "Inactive" }]}/>
      <BaseSelect ariaLabel="Subscription status filter" value={filters.subscriptionState} onValueChange={value => update("subscriptionState", value as Filters["subscriptionState"])} options={[{ value: "", label: "All subscription statuses" }, { value: "awaiting_payment", label: "Awaiting payment" }, { value: "active", label: "Active" }, { value: "grace", label: "Grace period" }, { value: "expired", label: "Expired" }, { value: "cancelled", label: "Cancelled" }, { value: "manually_deactivated", label: "Manually deactivated" }]}/>
      <BaseSelect ariaLabel="Trial status filter" value={filters.trialState} onValueChange={value => update("trialState", value as Filters["trialState"])} options={[{ value: "", label: "All trial statuses" }, { value: "none", label: "No trial" }, { value: "active", label: "Active trial" }, { value: "expired", label: "Expired trial" }]}/>
      <BaseSelect ariaLabel="Customer source filter" value={filters.acquisitionType} onValueChange={value => update("acquisitionType", value as Filters["acquisitionType"])} options={[{ value: "", label: "All customer sources" }, { value: "admin_created", label: "Admin-created" }, { value: "self_service", label: "Self-service" }]}/>
      <div className="flex items-center justify-between gap-3 sm:col-span-2 lg:col-span-5"><p className="text-xs text-muted-foreground">Filters combine. Search checks customer name and email.</p><button className="min-h-10 rounded-lg border border-input px-3 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" onClick={resetFilters} type="button" disabled={Object.values(filters).every(value => value === "")}>Reset filters</button></div>
    </section>

    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><span>{error}</span><button className="font-semibold underline" onClick={() => setReload(value => value + 1)} type="button">Retry</button></div>}
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm" aria-label="Customers">
      {loading ? <div role="status" className="p-12 text-center text-sm text-muted-foreground">Loading customers…</div> : !error && data?.customers.length === 0 ? <div className="p-12 text-center"><p className="font-semibold">No customers found</p><p className="mt-1 text-sm text-muted-foreground">Try changing or resetting your filters, or add a customer account.</p></div> : data?.customers.length ? <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm"><thead className="bg-muted/60 text-muted-foreground"><tr>{["Customer", "Websites", "Plan & subscription", "Account / trial", "Registered", ""].map((heading, index) => <th className="px-5 py-3 font-medium" key={heading + index}>{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{data.customers.map(customer => <tr className="transition-colors hover:bg-muted/30" key={customer.id}><td className="px-5 py-4"><Link className="font-semibold text-primary hover:underline" to={"/admin/customers/" + customer.id}>{customer.displayName}</Link><p className="mt-0.5 text-muted-foreground">{customer.email}</p></td><td className="px-5 py-4"><p className="font-medium">{customer.websiteCount} owned</p>{customer.memberWebsiteCount > 0 && <p className="mt-0.5 text-xs text-muted-foreground">Editor/Viewer on {customer.memberWebsiteCount}</p>}{customer.websiteCount > 1 && <p className="mt-0.5 text-xs text-muted-foreground">Subscription is account-wide</p>}</td><td className="px-5 py-4"><p className="font-medium">{customer.planName || "No plan"}</p><p className="mt-0.5 text-muted-foreground">{subscriptionLabel[customer.subscriptionState ?? ""] ?? "No subscription status"}</p></td><td className="px-5 py-4"><span className={"inline-flex rounded-full px-2.5 py-1 text-xs font-medium " + (customer.activationState === "invited" ? "bg-amber-50 text-amber-800" : customer.isActive ? "bg-emerald-50 text-emerald-800" : "bg-muted text-muted-foreground")}>{accountLabel(customer)}</span><p className="mt-1 text-xs text-muted-foreground">{trialLabel[customer.trialState ?? "none"] ?? "Trial status unavailable"}</p></td><td className="px-5 py-4 text-muted-foreground">{new Date(customer.createdAt).toLocaleDateString()}</td><td className="px-5 py-4 text-right"><Link aria-label={"Open " + customer.displayName} className="inline-flex min-h-10 items-center gap-1 font-medium text-primary hover:underline" to={"/admin/customers/" + customer.id}>View<ArrowRight size={15}/></Link></td></tr>)}</tbody></table></div> : null}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 text-sm"><span className="text-muted-foreground">{rangeStart}–{rangeEnd} of {data?.total ?? 0} customers</span><span aria-live="polite" className="text-muted-foreground">Page {data?.total ? Math.floor(offset / pageSize) + 1 : 0} of {data?.total ? Math.ceil(data.total / pageSize) : 0}</span><div className="flex gap-2"><button className="min-h-10 rounded-lg border border-input px-3 py-1.5 disabled:opacity-40" disabled={!offset || loading} onClick={() => setOffset(current => Math.max(0, current - pageSize))} type="button">Previous</button><button className="min-h-10 rounded-lg border border-input px-3 py-1.5 disabled:opacity-40" disabled={!data || offset + pageSize >= data.total || loading} onClick={() => setOffset(current => current + pageSize)} type="button">Next</button></div></footer>
    </section>

    {createOpen && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4" onMouseDown={event => { if (event.target === event.currentTarget) setCreateOpen(false); }}><section aria-labelledby="add-customer-title" aria-modal="true" className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl" role="dialog"><div className="flex items-start justify-between gap-4"><div><p className="text-sm font-medium text-primary">Customer management</p><h2 className="mt-1 text-xl font-semibold" id="add-customer-title">Add Customer</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Create an unpaid account and send an activation invitation. No password, paid subscription, website, or trial will be created automatically.</p></div><button aria-label="Close Add Customer" className="rounded-lg p-2 text-muted-foreground hover:bg-muted" onClick={() => setCreateOpen(false)} type="button"><X size={18}/></button></div><form className="mt-5 space-y-4" onSubmit={event => void submitCreate(event)}><label className="block space-y-1.5 text-sm font-medium">Customer name<input autoComplete="name" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 font-normal" maxLength={120} onChange={event => setDisplayName(event.target.value)} required value={displayName}/></label><label className="block space-y-1.5 text-sm font-medium">Email address<input autoComplete="email" className="min-h-11 w-full rounded-lg border border-input bg-background px-3 font-normal" onChange={event => setEmail(event.target.value)} required type="email" value={email}/></label>{createError && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800" role="alert">{createError}</p>}<div className="flex justify-end gap-3 border-t border-border pt-4"><button className="min-h-11 rounded-lg border border-input px-4 font-medium" disabled={creating} onClick={() => setCreateOpen(false)} type="button">Cancel</button><button className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50" disabled={creating} type="submit"><Users size={16}/>{creating ? "Creating…" : "Create account"}</button></div></form></section></div>}
  </div>;
}
