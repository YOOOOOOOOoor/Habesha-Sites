import { useCallback, useEffect, useState, type FormEvent } from "react";
import { calculateFixedPremiumMonthlyPrice, type PlanKey } from "@habesha/contracts";
import { Link, useSearchParams } from "react-router";
import { fetchAdminPaymentAccounts } from "@/features/admin/adminApi";
import { AdminBillingPageHeader } from "@/features/admin/AdminBillingPageHeader";
import { AdminPlanPromotionsPanel } from "./AdminPlanPromotionsPanel";
import { AdminPlanFeaturesPage } from "./AdminPlanFeaturesPage";
import { fetchAdminCustomerPlanHistory, fetchAdminPlanCustomers, fetchAdminPlanPricing, fetchAdminPlanRequests, saveAdminRecurringPlanPrices } from "@/features/customer/subscriptionApi";
import { commercialPlanNames } from "./adminPricingModel.js";
import { AdminPlanPricingCards } from "./AdminPlanPricingCards";

type Tab = "customers" | "requests" | "plans" | "pricing" | "payments";
const keys: PlanKey[] = ["free", "basic", "premium"];
const card = "rounded-2xl border border-border/80 bg-card shadow-sm";
const button = "inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium transition hover:bg-muted disabled:opacity-50";
const input = "mt-1 block min-h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";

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
  const savePlanConfiguration = async (event:FormEvent<HTMLFormElement>) => { event.preventDefault(); if(!editingPlan)return; const monthlyAmount=calculateMonthlyPrice(form.yearlyAmount,form.monthlyExtraAmount);if(monthlyAmount===undefined){setErrors(v=>({...v,pricing:"Enter a positive yearly price and a non-negative monthly extra amount with at most two decimal places."}));return;}setBusy("pricing");setErrors(v=>({...v,pricing:undefined}));setNote("");try{await saveAdminRecurringPlanPrices(editingPlan,{yearlyAmount:Number(form.yearlyAmount),monthlyAmount,priceActive:form.priceActive});setNote(`${commercialPlanNames[editingPlan]} monthly and yearly prices saved as new immutable price versions. Existing subscriptions and payment snapshots were preserved.`);setEditingPlan(null);await loadPricing();}catch(e){setErrors(v=>({...v,pricing:e instanceof Error?e.message:"Plan pricing could not be saved."}));}finally{setBusy("");} };
  const showHistory = async (customerId: string, name: string) => { setBusy(customerId); setErrors(v => ({ ...v, customers: undefined })); try { const result = await fetchAdminCustomerPlanHistory(customerId); setHistory({ customer: name, events: result.events }); }
    catch (e) { setErrors(v => ({ ...v, customers: e instanceof Error ? e.message : "Plan history could not be loaded." })); } finally { setBusy(""); }
  };
  const errorBox = (key: Tab | "payments", retry: () => void) => errors[key] && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900" role="alert"><span>{errors[key]}</span><button className="underline" onClick={retry} type="button">Retry</button></div>;

  const selectTab = (next: Tab) => { setTab(next); setSearchParams(next === "customers" ? {} : { tab: next }); };
  const selectedSection = tab === "customers" || tab === "requests" ? "overview" : tab;

  return <div className="space-y-6 text-foreground">
    <AdminBillingPageHeader title="Subscriptions" description="Manage customer subscriptions, plan configuration, pricing, and payment operations in one workspace. Paid plans activate only after payment verification.">
      {errorBox("payments", loadPaymentStatus)}{activePaymentMethods === 0 && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">No payment accounts are active, so customers cannot submit payments yet. <Link className="font-semibold underline" to="/admin/payment-accounts">Configure Payment Accounts</Link>.</p>}
      {activePaymentMethods && activePaymentMethods > 0 && <p className="mt-3 text-sm text-muted-foreground" role="status">{activePaymentMethods} manual payment {activePaymentMethods === 1 ? "method is" : "methods are"} active · <Link className="text-primary underline" to="/admin/payment-accounts">Manage destinations</Link></p>}
    </AdminBillingPageHeader>
    {note && <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{note}</p>}
    <nav aria-label="Subscription sections" className="flex flex-wrap gap-2 border-b border-border pb-3">{(["overview", "plans", "pricing", "payments"] as const).map(section => <button key={section} aria-current={selectedSection === section ? "page" : undefined} className={`min-h-10 rounded-lg px-4 text-sm font-medium ${selectedSection === section ? "bg-primary text-primary-foreground shadow-sm" : "border border-border bg-card hover:bg-muted"}`} onClick={() => selectTab(section === "overview" ? "customers" : section)} type="button">{section === "overview" ? "Overview" : section === "plans" ? "Plans" : section === "pricing" ? "Pricing" : "Payments"}</button>)}</nav>
    {selectedSection === "overview" && <nav aria-label="Overview sections" className="flex gap-2"><button aria-current={tab === "customers" ? "page" : undefined} className={button} onClick={() => selectTab("customers")} type="button">Customer subscriptions</button><button aria-current={tab === "requests" ? "page" : undefined} className={button} onClick={() => selectTab("requests")} type="button">Plan assignments and requests</button></nav>}
    {tab === "customers" && <section className={`${card} p-4 sm:p-6`}><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Customer plan assignments</h2><p className="mt-1 text-sm text-muted-foreground">Search current assignments and review administrator-approved history.</p></div><div className="grid w-full gap-3 sm:w-auto sm:grid-cols-[minmax(14rem,1fr)_10rem]"><label className="text-sm font-medium">Search<input className={input} value={query} onChange={e => setQuery(e.target.value)} placeholder="Name or email" /></label><label className="text-sm font-medium">Plan<select className={input} value={plan} onChange={e => setPlan(e.target.value as PlanKey | "")}><option value="">All plans</option>{keys.map(k => <option key={k} value={k}>{k}</option>)}</select></label></div></div>
      {errorBox("customers", loadCustomers)}{loading.customers && <p role="status" className="py-6 text-sm text-muted-foreground">Loading customer plans…</p>}
      {!loading.customers && customers && <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[920px] text-left text-sm"><thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground"><th className="py-3">Customer</th><th>Current plan</th><th>Subscription status</th><th>Period ends</th><th>Assigned</th><th>History</th><th>Workspace</th></tr></thead><tbody className="divide-y">{customers.customers.map(c => <tr className="hover:bg-muted/70" key={c.customerId}><td className="py-3 font-medium">{c.customerName}<span className="block font-normal text-muted-foreground">{c.customerEmail}</span></td><td className="capitalize">{c.planName} <span className="text-muted-foreground">({c.planKey})</span></td><td><span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium capitalize">{c.subscriptionStatus?.replaceAll("_", " ") ?? "No subscription"}</span>{c.subscriptionStartedAt && <span className="mt-1 block text-xs text-muted-foreground">Started {new Date(c.subscriptionStartedAt).toLocaleDateString()}</span>}</td><td>{c.subscriptionExpiresAt ? new Date(c.subscriptionExpiresAt).toLocaleDateString() : c.subscriptionStatus === "active" ? "No set expiry" : "—"}</td><td>{new Date(c.assignedAt).toLocaleDateString()}</td><td><button className={button} disabled={Boolean(busy)} onClick={() => void showHistory(c.customerId, c.customerName)} type="button">View history</button></td><td><Link className="font-semibold text-primary underline-offset-4 hover:underline" to={`/admin/customers/${c.customerId}?section=subscription`}>Subscription details</Link></td></tr>)}</tbody></table>{customers.customers.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No customer plan assignments match these filters.</p>}<p className="mt-3 text-xs text-muted-foreground">Showing {customers.customers.length} of {customers.total} customers.</p></div>}
      {history && <div className="mt-5 rounded-xl bg-muted/50 p-4"><div className="flex justify-between"><h3 className="font-semibold">Plan history · {history.customer}</h3><button className="text-sm underline" onClick={() => setHistory(undefined)} type="button">Close</button></div>{history.events.length ? history.events.map(e => <p className="mt-2 text-sm" key={e.id}>{e.previousPlanKey} → {e.newPlanKey} · {e.reason} · {new Date(e.occurredAt).toLocaleString()}</p>) : <p className="mt-2 text-sm text-muted-foreground">No administrator-approved plan changes are recorded.</p>}</div>}
    </section>}
    {tab === "requests" && <section className={`${card} overflow-hidden`}><div className="border-b p-5"><h2 className="text-lg font-semibold">Plan request history</h2><p className="mt-1 text-sm text-muted-foreground">Requests move directly to payment when payment is due. Review and verify submitted payments in <Link className="font-semibold underline" to="/admin/payments">Payments</Link>.</p></div>{errorBox("requests", loadRequests)}{loading.requests && <p className="p-6 text-sm text-muted-foreground" role="status">Loading plan requests…</p>}{!loading.requests && requests && (requests.requests.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No plan-change requests.</p> : <div className="divide-y">{requests.requests.map(r => <article className="space-y-3 p-5" key={r.id}><div className="flex flex-wrap justify-between gap-4"><div className="min-w-0"><h3 className="font-semibold">{r.customerName} <span className="font-normal text-muted-foreground">· {r.customerEmail}</span></h3><p className="mt-1 text-sm"><span className="capitalize">{r.currentPlanKey}</span> <span aria-hidden="true">→</span> <span className="font-semibold capitalize">{r.requestedPlanKey}</span></p><p className="mt-1 text-xs text-muted-foreground">Submitted {new Date(r.createdAt).toLocaleString()}{r.message ? ` · ${r.message}` : ""}</p>{r.decisionReason && <p className="mt-1 text-xs text-muted-foreground">Historical note: {r.decisionReason}</p>}</div><span className="h-fit rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">{r.status === "awaiting_payment" ? "Awaiting customer payment" : r.status.replaceAll("_", " ")}</span></div>{r.status === "awaiting_payment" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">The customer’s plan stays unchanged until a submitted payment is verified.</p>}</article>)}</div>)}{requests && <p className="border-t p-3 text-xs text-muted-foreground">Showing {requests.requests.length} of {requests.total} requests.</p>}</section>}
    {tab === "plans" && <AdminPlanFeaturesPage />}
    {tab === "payments" && <section className={`${card} grid gap-4 p-5 md:grid-cols-2`}><article><h2 className="text-lg font-semibold">Payment accounts</h2><p className="mt-1 text-sm text-muted-foreground">Configure CBE and Telebirr destinations customers use to pay.</p><Link className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" to="/admin/payment-accounts">Manage payment accounts</Link></article><article><h2 className="text-lg font-semibold">Submitted customer payments</h2><p className="mt-1 text-sm text-muted-foreground">Review receipts and transaction references, then verify or reject submissions.</p><Link className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" to="/admin/payments">Review payments</Link></article></section>}
    {tab === "pricing" && <div className="space-y-7">
      {errorBox("pricing", loadPricing)}
      {loading.pricing && <p role="status" className={`${card} p-6 text-sm text-muted-foreground`}>Loading pricing…</p>}
      {!loading.pricing && pricing && <>
        <AdminPlanPricingCards pricing={pricing} onEdit={openPlanEditor} showHistory={showPricingHistory} onToggleHistory={() => setShowPricingHistory(value => !value)} />
        <AdminPlanPromotionsPanel />
        {editingPlan && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setEditingPlan(null);}}><section aria-labelledby="plan-config-title" aria-modal="true" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-5 text-foreground shadow-2xl sm:p-7" role="dialog">
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Pricing configuration</p><h2 className="mt-1 text-2xl font-semibold" id="plan-config-title">{editingPlan === "premium" ? "Business Plus pricing" : `Edit ${commercialPlanNames[editingPlan]}`}</h2></div><button className={button} onClick={()=>setEditingPlan(null)} type="button">Close</button></div>
          <>
            <p className="mt-3 max-w-xl text-sm text-muted-foreground">Set the yearly price and monthly extra amount. The monthly price is calculated as yearly price divided by 12, plus the monthly extra amount. Saving creates new immutable price versions; existing subscriptions, payment snapshots, and historic prices remain unchanged.</p>
            <form className="mt-5 space-y-4" onSubmit={event=>void savePlanConfiguration(event)}>
              <label className="block text-sm font-medium">Yearly price (ETB)<input autoFocus className={input} min="0.01" required step="0.01" type="number" value={form.yearlyAmount} onChange={event=>setForm({...form,yearlyAmount:event.target.value})}/></label>
              <label className="block text-sm font-medium">Monthly extra amount (ETB)<input className={input} min="0" max="9999999999.99" step="0.01" type="number" value={form.monthlyExtraAmount} onChange={event=>setForm({...form,monthlyExtraAmount:event.target.value})}/></label>
              <div aria-live="polite" className="rounded-xl border border-border bg-muted/50 p-4"><p className="text-sm font-medium">Calculated monthly price</p>{calculateMonthlyPrice(form.yearlyAmount,form.monthlyExtraAmount) !== undefined ? <p className="mt-1 text-xl font-semibold">{new Intl.NumberFormat(undefined,{style:"currency",currency:"ETB"}).format(calculateMonthlyPrice(form.yearlyAmount,form.monthlyExtraAmount)!)}</p> : <p className="mt-1 text-sm text-muted-foreground">Enter a yearly price and monthly extra amount to see the calculated price.</p>}<p className="mt-1 text-xs text-muted-foreground">Yearly price ÷ 12 + monthly extra amount.</p></div>
              <label className="flex items-start gap-3 rounded-xl bg-muted/50 p-4 text-sm"><input className="mt-1" checked={form.priceActive} onChange={event=>setForm({...form,priceActive:event.target.checked})} type="checkbox"/><span><strong className="block">Make configured prices active</strong><span className="text-muted-foreground">Only configured periods are available at checkout.</span></span></label>
              <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4"><button className={button} onClick={()=>setEditingPlan(null)} type="button">Cancel</button><button className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={busy==="pricing"} type="submit">{busy==="pricing"?"Saving…":"Save pricing"}</button></div>
            </form>
          </>
        </section></div>}
      </>}
    </div>}
  </div>;
}
