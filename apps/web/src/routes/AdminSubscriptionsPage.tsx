import { useCallback, useEffect, useState, type FormEvent } from "react";
import { notify, reportFormErrors } from "@/lib/notify";
import { calculateFixedPremiumMonthlyPrice, type PlanKey } from "@habesha/contracts";
import { Link, useSearchParams } from "react-router";
import { fetchAdminPaymentAccounts } from "@/features/admin/adminApi";
import { AdminBillingPageHeader } from "@/features/admin/AdminBillingPageHeader";
import { AdminPlanPromotionsPanel } from "./AdminPlanPromotionsPanel";
import { AdminPlanFeaturesPage } from "./AdminPlanFeaturesPage";
import { fetchAdminCustomerPlanHistory, fetchAdminPlanCustomers, fetchAdminPlanPricing, fetchAdminPlanRequests, saveAdminRecurringPlanPrices } from "@/features/customer/subscriptionApi";
import { commercialPlanNames } from "./adminPricingModel.js";
import { AdminPlanPricingCards } from "./AdminPlanPricingCards";
import { AdminCategoryPricingPanel } from "./AdminCategoryPricingPanel";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { ArrowRight, ArrowUpRight, History, Landmark, Receipt, Users } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { AdminCardFoot, AdminEmptyState, AdminFilterChip, AdminSearchField, AdminStatusBadge, AdminToolbar, adminTableHeadClassName } from "@/components/admin/AdminUI";

type Tab = "customers" | "requests" | "plans" | "pricing" | "payments";
const keys: PlanKey[] = ["free", "basic", "premium"];
const card = "rounded-card border border-border/80 bg-card shadow-raised";
const button = buttonClassName({ variant: "secondary", className: "aria-[current=page]:bg-muted aria-[current=page]:font-semibold aria-[current=page]:text-foreground" });
const segment = "inline-flex min-h-8 shrink-0 items-center rounded-[calc(var(--radius-control)-2px)] px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:shadow-raised max-sm:flex-1 max-sm:justify-center pointer-coarse:min-h-10";
const subscriptionTone = (status: string | null | undefined): BadgeTone => status === "active" ? "success" : status === "grace" || status === "awaiting_payment" ? "warning" : status === "expired" || status === "manually_deactivated" ? "danger" : "neutral";
const input = cx(controlClassName, "mt-1.5 block min-h-10 font-normal pointer-coarse:min-h-11");

function calculateMonthlyPrice(yearlyAmount: string, monthlyExtraAmount: string): number | undefined {
  if (!yearlyAmount.trim()) return undefined;
  const yearly = Number(yearlyAmount);
  const extra = monthlyExtraAmount.trim() ? Number(monthlyExtraAmount) : 0;
  if (!Number.isFinite(yearly) || yearly <= 0 || !Number.isInteger(yearly * 100)
    || !Number.isFinite(extra) || extra < 0 || !Number.isInteger(extra * 100)) return undefined;
  return calculateFixedPremiumMonthlyPrice(yearly, extra);
}

export function AdminSubscriptionsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const requested = searchParams.get("tab");
    return requested === "requests" || requested === "plans" || requested === "pricing" || requested === "payments" ? requested : "customers";
  });
  const [customers, setCustomers] = useState<Awaited<ReturnType<typeof fetchAdminPlanCustomers>>>();
  const [requests, setRequests] = useState<Awaited<ReturnType<typeof fetchAdminPlanRequests>>>();
  const [pricing, setPricing] = useState<Awaited<ReturnType<typeof fetchAdminPlanPricing>>>();
  const [history, setHistory] = useState<{ customer: string; events: Awaited<ReturnType<typeof fetchAdminCustomerPlanHistory>>["events"] }>();
  const [query, setQuery] = useState(""); const [plan, setPlan] = useState<PlanKey | "">("");
  const [errors, setErrors] = useState<Partial<Record<Tab | "payments", string>>>({});
  const [loading, setLoading] = useState<Partial<Record<Tab | "payments", boolean>>>({});
  const [note, setNote] = useState(""); const [busy, setBusy] = useState("");
  const [activePaymentMethods, setActivePaymentMethods] = useState<number | null | undefined>(null);
  const [editingPlan, setEditingPlan] = useState<Exclude<PlanKey,"legacy_free"|"test_plan"> | null>(null);
  const [showPricingHistory, setShowPricingHistory] = useState(false);
  const [form, setForm] = useState({ yearlyAmount: "", monthlyExtraAmount: "0", priceActive: true });

  const loadCustomers = useCallback(async () => {
    setLoading(v => ({ ...v, customers: true })); setErrors(v => ({ ...v, customers: undefined }));
    try { setCustomers(await fetchAdminPlanCustomers({ q: query, planKey: plan || undefined, limit: 50, offset: 0 })); }
    catch (e) { setErrors(v => ({ ...v, customers: e instanceof Error ? e.message : "Customer plans could not be loaded." })); }
    finally { setLoading(v => ({ ...v, customers: false })); }
  }, [query, plan]);
  const loadRequests = useCallback(async () => {
    setLoading(v => ({ ...v, requests: true })); setErrors(v => ({ ...v, requests: undefined }));
    try { setRequests(await fetchAdminPlanRequests({ limit: 50, offset: 0 })); }
    catch (e) { setErrors(v => ({ ...v, requests: e instanceof Error ? e.message : "Plan requests could not be loaded." })); }
    finally { setLoading(v => ({ ...v, requests: false })); }
  }, []);
  const loadPricing = useCallback(async () => {
    setLoading(v => ({ ...v, pricing: true })); setErrors(v => ({ ...v, pricing: undefined }));
    try { setPricing(await fetchAdminPlanPricing()); }
    catch (e) { setErrors(v => ({ ...v, pricing: e instanceof Error ? e.message : "Pricing could not be loaded." })); }
    finally { setLoading(v => ({ ...v, pricing: false })); }
  }, []);
  const loadPaymentStatus = useCallback(async () => {
    setLoading(v => ({ ...v, payments: true })); setErrors(v => ({ ...v, payments: undefined }));
    try { setActivePaymentMethods((await fetchAdminPaymentAccounts()).accounts.filter(account => account.isActive).length); }
    catch (e) { setActivePaymentMethods(undefined); setErrors(v => ({ ...v, payments: e instanceof Error ? e.message : "Payment account status could not be checked." })); }
    finally { setLoading(v => ({ ...v, payments: false })); }
  }, []);
  useEffect(() => { void loadCustomers(); }, [loadCustomers]);
  useEffect(() => { if (tab === "requests" && !requests) void loadRequests(); if (tab === "pricing" && !pricing) void loadPricing(); }, [tab, requests, pricing, loadRequests, loadPricing]);
  useEffect(() => { void loadPaymentStatus(); }, [loadPaymentStatus]);

  const openPlanEditor = (planKey:Exclude<PlanKey,"legacy_free"|"test_plan">) => { const active=pricing?.prices.filter(price=>price.planKey===planKey&&price.isActive&&price.currency==="ETB")??[];const yearly=active.find(price=>price.billingPeriod==="annual");const monthly=active.find(price=>price.billingPeriod==="monthly");const baseMonthlyCents=yearly?Math.round(Math.round(yearly.amount*100)/12):0;const monthlyExtraCents=yearly&&monthly?Math.max(0,Math.round(monthly.amount*100)-baseMonthlyCents):0;setEditingPlan(planKey);setForm({yearlyAmount:yearly?String(yearly.amount):"",monthlyExtraAmount:(monthlyExtraCents/100).toFixed(2),priceActive:active.some(price=>price.billingPeriod==="monthly"||price.billingPeriod==="annual")}); };
  const savePlanConfiguration = async (event:FormEvent<HTMLFormElement>) => { event.preventDefault(); if(!editingPlan)return; const monthlyAmount=calculateMonthlyPrice(form.yearlyAmount,form.monthlyExtraAmount);if(monthlyAmount===undefined){const message="Enter a positive yearly price and a non-negative monthly extra amount with at most two decimal places.";setErrors(v=>({...v,pricing:message}));reportFormErrors([{element:event.currentTarget.querySelector<HTMLElement>("input[type='number']"),invalid:true}],message);return;}setBusy("pricing");setErrors(v=>({...v,pricing:undefined}));setNote("");try{await saveAdminRecurringPlanPrices(editingPlan,{yearlyAmount:Number(form.yearlyAmount),monthlyAmount,priceActive:form.priceActive});setNote(`${commercialPlanNames[editingPlan]} monthly and yearly prices saved as new immutable price versions. Existing subscriptions and payment snapshots were preserved.`);setEditingPlan(null);await loadPricing();}catch(e){notify.failure(e,"Plan pricing could not be saved.");}finally{setBusy("");} };
  const showHistory = async (customerId: string, name: string) => { setBusy(customerId); try { const result = await fetchAdminCustomerPlanHistory(customerId); setHistory({ customer: name, events: result.events }); }
    catch (e) { notify.failure(e, "Plan history could not be loaded.", { retry: () => void showHistory(customerId, name) }); } finally { setBusy(""); }
  };
  const errorBox = (key: Tab | "payments", retry: () => void) => errors[key] && <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert"><span>{errors[key]}</span><button className="underline" onClick={retry} type="button">Retry</button></div>;

  const selectTab = (next: Tab) => { setTab(next); setSearchParams(next === "customers" ? {} : { tab: next }); };
  const selectedSection = tab === "customers" || tab === "requests" ? "overview" : tab;

  return <div className="space-y-6 text-foreground">
    <AdminBillingPageHeader title="Subscriptions" description="Manage customer subscriptions, plan configuration, pricing, and payment operations in one workspace. Paid plans activate only after payment verification.">
      {errorBox("payments", loadPaymentStatus)}{activePaymentMethods === 0 && <p className="mt-3 rounded-control bg-warning-soft p-3 text-sm text-warning" role="status">No payment accounts are active, so customers cannot submit payments yet. <Link className="font-semibold underline" to="/admin/payment-accounts">Configure Payment Accounts</Link>.</p>}
      {activePaymentMethods && activePaymentMethods > 0 && <p className="mt-3 text-sm text-muted-foreground" role="status">{activePaymentMethods} manual payment {activePaymentMethods === 1 ? "method is" : "methods are"} active · <Link className="font-semibold text-brass underline underline-offset-2" to="/admin/payment-accounts">Manage destinations</Link></p>}
    </AdminBillingPageHeader>
    {note && <p className="rounded-control border border-success/30 bg-success-soft p-3 text-sm text-success" role="status">{note}</p>}
    <nav aria-label="Subscription sections" className="flex gap-1 overflow-x-auto border-b border-border">{(["overview", "plans", "pricing", "payments"] as const).map(section => <button key={section} aria-current={selectedSection === section ? "page" : undefined} className={`min-h-10 shrink-0 px-3.5 text-sm transition-colors pointer-coarse:min-h-11 ${selectedSection === section ? "font-semibold text-foreground shadow-[inset_0_-2px_0_var(--brass-strong)]" : "font-medium text-muted-foreground hover:text-foreground"}`} onClick={() => selectTab(section === "overview" ? "customers" : section)} type="button">{section === "overview" ? "Overview" : section === "plans" ? "Plans" : section === "pricing" ? "Pricing" : "Payments"}</button>)}</nav>
    {selectedSection === "overview" && <nav aria-label="Overview sections" className="flex w-full gap-1 overflow-x-auto rounded-control bg-muted p-1 sm:w-fit"><button aria-current={tab === "customers" ? "page" : undefined} className={segment} onClick={() => selectTab("customers")} type="button">Customer subscriptions</button><button aria-current={tab === "requests" ? "page" : undefined} className={segment} onClick={() => selectTab("requests")} type="button">Plan assignments and requests</button></nav>}
    {tab === "customers" && <section className={`${card} overflow-hidden`}><div className="border-b border-border px-4 py-3.5 sm:px-5"><h2 className="text-[15px] font-semibold">Customer plan assignments</h2><p className="mt-0.5 text-sm text-muted-foreground">Search current assignments and review administrator-approved history.</p></div>
      <AdminToolbar label="Customer plan filters"><AdminSearchField className="w-full sm:w-72" label="Search" onChange={setQuery} placeholder="Name or email" value={query}/><div aria-label="Plan" className="flex flex-wrap gap-1.5" role="group"><AdminFilterChip pressed={plan === ""} onClick={() => setPlan("")}>All plans</AdminFilterChip>{keys.map(k => <AdminFilterChip key={k} pressed={plan === k} onClick={() => setPlan(plan === k ? "" : k)}>{commercialPlanNames[k as keyof typeof commercialPlanNames] ?? k}</AdminFilterChip>)}</div>{customers && <span className="ml-auto text-[13px] text-muted-foreground max-sm:w-full">Showing {customers.customers.length} of {customers.total} customers</span>}</AdminToolbar>
      {errors.customers && <div className="p-4">{errorBox("customers", loadCustomers)}</div>}{loading.customers && <p role="status" className="p-5 text-sm text-muted-foreground">Loading customer plans…</p>}
      {!loading.customers && customers && <div><ul aria-label="Customer plan assignments" className="divide-y divide-border md:hidden">{customers.customers.map(c => <li className="grid gap-3 p-4" key={c.customerId}><div className="min-w-0"><p className="truncate text-sm font-semibold">{c.customerName}</p><p className="truncate text-[13px] text-muted-foreground">{c.customerEmail}</p></div><dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm"><div className="min-w-0"><dt className="text-xs text-muted-foreground">Current plan</dt><dd className="mt-0.5"><Badge className="capitalize">{c.planName}</Badge></dd></div><div className="min-w-0"><dt className="text-xs text-muted-foreground">Subscription status</dt><dd className="mt-0.5"><AdminStatusBadge className="capitalize" tone={subscriptionTone(c.subscriptionStatus)}>{c.subscriptionStatus?.replaceAll("_", " ") ?? "No subscription"}</AdminStatusBadge></dd></div><div><dt className="text-xs text-muted-foreground">Period ends</dt><dd className="font-medium">{c.subscriptionExpiresAt ? new Date(c.subscriptionExpiresAt).toLocaleDateString() : c.subscriptionStatus === "active" ? "No set expiry" : "—"}</dd></div><div><dt className="text-xs text-muted-foreground">Assigned</dt><dd className="font-medium">{new Date(c.assignedAt).toLocaleDateString()}</dd></div></dl><div className="flex flex-wrap gap-2"><button className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={Boolean(busy)} onClick={() => void showHistory(c.customerId, c.customerName)} type="button">View history</button><Link className={buttonClassName({ variant: "ghost", size: "sm" })} to={`/admin/customers/${c.customerId}?section=subscription`}>Subscription details</Link></div></li>)}</ul>
        <div className="overflow-x-auto max-md:hidden"><table className="w-full min-w-[920px] text-left text-sm"><thead><tr>{["Customer", "Current plan", "Subscription status", "Period ends", "Assigned", "History", "Workspace"].map(heading => <th className={cx(adminTableHeadClassName, "whitespace-nowrap")} key={heading} scope="col">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{customers.customers.map(c => <tr className="hover:bg-surface-secondary" key={c.customerId}><td className="px-4 py-3 sm:px-5"><span className="font-semibold">{c.customerName}</span><span className="block text-[13px] text-muted-foreground">{c.customerEmail}</span></td><td className="px-4 py-3 sm:px-5"><Badge className="capitalize">{c.planName}</Badge><span className="mt-1 block text-xs text-muted-foreground">{c.planKey}</span></td><td className="px-4 py-3 sm:px-5"><AdminStatusBadge className="capitalize" tone={subscriptionTone(c.subscriptionStatus)}>{c.subscriptionStatus?.replaceAll("_", " ") ?? "No subscription"}</AdminStatusBadge>{c.subscriptionStartedAt && <span className="mt-1 block text-xs text-muted-foreground">Started {new Date(c.subscriptionStartedAt).toLocaleDateString()}</span>}</td><td className="whitespace-nowrap px-4 py-3 sm:px-5">{c.subscriptionExpiresAt ? new Date(c.subscriptionExpiresAt).toLocaleDateString() : c.subscriptionStatus === "active" ? "No set expiry" : "—"}</td><td className="whitespace-nowrap px-4 py-3 text-muted-foreground sm:px-5">{new Date(c.assignedAt).toLocaleDateString()}</td><td className="px-4 py-3 sm:px-5"><button className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={Boolean(busy)} onClick={() => void showHistory(c.customerId, c.customerName)} type="button">View history</button></td><td className="px-4 py-3 sm:px-5"><Link className="inline-flex items-center gap-1 font-semibold text-brass underline-offset-4 hover:underline" to={`/admin/customers/${c.customerId}?section=subscription`}>Subscription details<ArrowUpRight aria-hidden="true" size={14}/></Link></td></tr>)}</tbody></table></div>{customers.customers.length === 0 && <AdminEmptyState icon={<Users size={18}/>} title="No matching assignments" description="No customer plan assignments match these filters."/>}</div>}
      {history && <div className="border-t border-border bg-surface-secondary px-4 py-4 sm:px-5"><div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">Plan history · {history.customer}</h3><button className={buttonClassName({ variant: "ghost", size: "sm" })} onClick={() => setHistory(undefined)} type="button">Close</button></div>{history.events.length ? <ol className="mt-2 divide-y divide-border">{history.events.map(e => <li className="py-2 text-sm" key={e.id}><span className="font-medium capitalize">{e.previousPlanKey} → {e.newPlanKey}</span><span className="text-muted-foreground"> · {e.reason} · {new Date(e.occurredAt).toLocaleString()}</span></li>)}</ol> : <p className="mt-2 text-sm text-muted-foreground">No administrator-approved plan changes are recorded.</p>}</div>}
    </section>}
    {tab === "requests" && <section className={`${card} overflow-hidden`}><div className="border-b border-border px-4 py-3.5 sm:px-5"><h2 className="text-[15px] font-semibold">Plan request history</h2><p className="mt-0.5 text-sm text-muted-foreground">Requests move directly to payment when payment is due. Review and verify submitted payments in <Link className="font-semibold text-brass underline underline-offset-2" to="/admin/payments">Payments</Link>.</p></div>{errors.requests && <div className="p-4">{errorBox("requests", loadRequests)}</div>}{loading.requests && <p className="p-5 text-sm text-muted-foreground" role="status">Loading plan requests…</p>}{!loading.requests && requests && (requests.requests.length === 0 ? <AdminEmptyState icon={<History size={18}/>} title="No plan-change requests." description="Requests to upgrade or change plan appear here."/> : <div className="divide-y divide-border">{requests.requests.map(r => <article className="space-y-3 px-4 py-4 sm:px-5" key={r.id}><div className="flex flex-wrap justify-between gap-4"><div className="min-w-0"><h3 className="text-sm font-semibold">{r.customerName} <span className="font-normal text-muted-foreground">· {r.customerEmail}</span></h3><p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm"><Badge className="capitalize">{r.currentPlanKey}</Badge><ArrowRight aria-hidden="true" className="text-muted-foreground" size={14}/><Badge className="capitalize" tone="accent">{r.requestedPlanKey}</Badge></p><p className="mt-1.5 text-xs text-muted-foreground">Submitted {new Date(r.createdAt).toLocaleString()}{r.message ? ` · ${r.message}` : ""}</p>{r.decisionReason && <p className="mt-1 text-xs text-muted-foreground">Historical note: {r.decisionReason}</p>}</div><AdminStatusBadge className="h-fit capitalize" tone={r.status === "awaiting_payment" ? "warning" : "neutral"}>{r.status === "awaiting_payment" ? "Awaiting customer payment" : r.status.replaceAll("_", " ")}</AdminStatusBadge></div>{r.status === "awaiting_payment" && <p className="rounded-control border border-warning/25 bg-warning-soft p-3 text-sm text-warning">The customer’s plan stays unchanged until a submitted payment is verified.</p>}</article>)}</div>)}{requests && <AdminCardFoot><span>Showing {requests.requests.length} of {requests.total} requests.</span></AdminCardFoot>}</section>}
    {tab === "plans" && <AdminPlanFeaturesPage />}
    {tab === "payments" && <section className="grid gap-4 md:grid-cols-2"><article className={`${card} flex flex-col p-5 sm:p-6`}><span aria-hidden="true" className="grid size-10 place-items-center rounded-control border border-brass/20 bg-brass-soft text-brass"><Landmark size={18}/></span><h2 className="mt-4 text-[15px] font-semibold">Payment accounts</h2><p className="mt-1 text-sm text-muted-foreground">Configure CBE and Telebirr destinations customers use to pay.</p><Link className={buttonClassName({ variant: "secondary", className: "mt-4 w-fit" })} to="/admin/payment-accounts">Manage payment accounts<ArrowRight aria-hidden="true" size={14}/></Link></article><article className={`${card} flex flex-col p-5 sm:p-6`}><span aria-hidden="true" className="grid size-10 place-items-center rounded-control border border-brass/20 bg-brass-soft text-brass"><Receipt size={18}/></span><h2 className="mt-4 text-[15px] font-semibold">Submitted customer payments</h2><p className="mt-1 text-sm text-muted-foreground">Review receipts and transaction references, then verify or reject submissions.</p><Link className={buttonClassName({ className: "mt-4 w-fit" })} to="/admin/payments">Review payments<ArrowRight aria-hidden="true" size={14}/></Link></article></section>}
    {tab === "pricing" && <div className="space-y-7">
      {errorBox("pricing", loadPricing)}
      {loading.pricing && <p role="status" className={`${card} p-6 text-sm text-muted-foreground`}>Loading pricing…</p>}
      {!loading.pricing && pricing && <>
        <AdminPlanPricingCards pricing={pricing} onEdit={openPlanEditor} showHistory={showPricingHistory} onToggleHistory={() => setShowPricingHistory(value => !value)} />
        <AdminCategoryPricingPanel pricing={pricing} />
        <AdminPlanPromotionsPanel />
        {editingPlan && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setEditingPlan(null);}}><section aria-labelledby="plan-config-title" aria-modal="true" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-sheet border border-border bg-card p-5 text-foreground shadow-overlay sm:p-7" role="dialog">
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Pricing configuration</p><h2 className="mt-1 text-xl font-bold tracking-[-0.02em]" id="plan-config-title">{editingPlan === "premium" ? "Business Plus pricing" : `Edit ${commercialPlanNames[editingPlan]}`}</h2></div><button className={button} onClick={()=>setEditingPlan(null)} type="button">Close</button></div>
          <>
            <p className="mt-3 max-w-xl text-sm text-muted-foreground">Set the yearly price and monthly extra amount. The monthly price is calculated as yearly price divided by 12, plus the monthly extra amount. Saving creates new immutable price versions; existing subscriptions, payment snapshots, and historic prices remain unchanged.</p>
            <form className="mt-5 space-y-4" onSubmit={event=>void savePlanConfiguration(event)}>
              <label className="block text-sm font-medium">Yearly price (ETB)<input autoFocus className={input} min="0.01" required step="0.01" type="number" value={form.yearlyAmount} onChange={event=>setForm({...form,yearlyAmount:event.target.value})}/></label>
              <label className="block text-sm font-medium">Monthly extra amount (ETB)<input className={input} min="0" max="9999999999.99" step="0.01" type="number" value={form.monthlyExtraAmount} onChange={event=>setForm({...form,monthlyExtraAmount:event.target.value})}/></label>
              <div aria-live="polite" className="rounded-control border border-border bg-surface-secondary p-4"><p className="text-sm font-medium">Calculated monthly price</p>{calculateMonthlyPrice(form.yearlyAmount,form.monthlyExtraAmount) !== undefined ? <p className="mt-1 text-xl font-semibold">{new Intl.NumberFormat(undefined,{style:"currency",currency:"ETB"}).format(calculateMonthlyPrice(form.yearlyAmount,form.monthlyExtraAmount)!)}</p> : <p className="mt-1 text-sm text-muted-foreground">Enter a yearly price and monthly extra amount to see the calculated price.</p>}<p className="mt-1 text-xs text-muted-foreground">Yearly price ÷ 12 + monthly extra amount.</p></div>
              <label className="flex items-start gap-3 rounded-control bg-surface-secondary p-4 text-sm"><input className="mt-1" checked={form.priceActive} onChange={event=>setForm({...form,priceActive:event.target.checked})} type="checkbox"/><span><strong className="block">Make configured prices active</strong><span className="text-muted-foreground">Only configured periods are available at checkout.</span></span></label>
              <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4"><button className={button} onClick={()=>setEditingPlan(null)} type="button">Cancel</button><button className="min-h-10 rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={busy==="pricing"} type="submit">{busy==="pricing"?"Saving…":"Save pricing"}</button></div>
            </form>
          </>
        </section></div>}
      </>}
    </div>}
  </div>;
}
