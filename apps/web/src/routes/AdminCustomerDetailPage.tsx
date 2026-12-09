import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowUpRight, Ban, Pencil, RotateCcw, Settings } from "lucide-react";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { cancelAdminCustomerScheduledDowngrade, cancelAdminCustomerSubscription, changeAdminCustomerBillingPeriod, fetchAdminCustomer, fetchAdminCustomerActivationLink, fetchAdminCustomerActivity, fetchAdminCustomerNotifications, fetchAdminCustomerSubscriptionHistory, fetchAdminCustomerSubscriptionSummary, reactivateAdminCustomerSubscription, recordAdminCashPayment, reissueAdminCustomerActivation, scheduleAdminCustomerDowngrade, setAdminBusinessPlusSubscription, transitionAdminCustomerAccount } from "@/features/admin/adminApi";
import { fetchAdminPlanPricing as fetchPricing } from "@/features/customer/subscriptionApi";
import { updateWebsiteStatus } from "@/features/websites/websiteApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { TestPlanStatus } from "@/features/customer/TestPlanStatus";

const sections = [
  { id: "overview", label: "Overview" },
  { id: "websites", label: "Websites" },
  { id: "subscription", label: "Subscription" },
  { id: "payments", label: "Payments" },
  { id: "activity", label: "Activity" },
  { id: "notifications", label: "Notifications" },
] as const;
type Section = typeof sections[number]["id"];
type Detail = Awaited<ReturnType<typeof fetchAdminCustomer>>;
const date = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
const empty = (text: string) => <p className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-sm text-muted-foreground">{text}</p>;
const subscriptionLabel: Record<string, string> = { awaiting_payment: "Awaiting payment", active: "Active", grace: "Grace", expired: "Expired", cancelled: "Cancelled", manually_deactivated: "Manually deactivated" };
const lifecycleLabel: Record<string, string> = { active: "Active", expired: "Expired", suspended: "Suspended" };
const publicationLabel: Record<string, string> = { published: "Published", unpublished: "Unpublished", pending_approval: "Awaiting approval", suspended: "Suspended" };
const planLabels: Record<string, string> = { legacy_free: "Unpaid draft", free: "Essential", basic: "Professional", premium: "Business Plus", test_plan: "Test Plan" };
const sourceLabels: Record<string, string> = { legacy_projection: "Legacy subscription record", canonical_activation: "Canonical subscription", payment: "Online payment", cash: "Cash payment", manual: "Manual record", legacy_inferred: "Legacy inferred period" };
const activityLabels: Record<string, string> = {
  owner_assigned: "Website owner assigned", owner_invitation_accepted: "Owner invitation accepted", owner_invitation_created: "Owner invitation created",
  "website owner_assigned": "Website owner assigned", "website owner_invitation_accepted": "Owner invitation accepted", "website owner_invitation_created": "Owner invitation created",
  owner_invitation_revoked: "Owner invitation revoked", website_created: "Website created", website_published: "Website published",
  subscription_event: "Subscription event", plan_assignment: "Plan assignment", account_created: "Customer account created",
};
function readable(value: string | null | undefined, labels: Record<string, string> = {}) {
  if (!value) return "Not recorded";
  return labels[value] ?? value.replaceAll(/[._]+/gu, " ").replaceAll(/\s+/gu, " ").trim().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}
function planLabel(value: string | null | undefined) { return value ? planLabels[value] ?? readable(value) : "No plan"; }
function sourceLabel(value: string | null | undefined) { return value ? sourceLabels[value] ?? readable(value) : "Not recorded"; }
function activityLabel(value: string) {
  const expanded = value.replaceAll(/\blegacy_free\b/giu, "Unpaid draft").replaceAll(/\bfree\b/giu, "Essential").replaceAll(/\bbasic\b/giu, "Professional").replaceAll(/\bpremium\b/giu, "Business Plus");
  return activityLabels[expanded] ?? activityLabels[value] ?? readable(expanded);
}

export function AdminCustomerDetailPage() {
  const { customerId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const [detail, setDetail] = useState<Detail>();
  const [subscriptionHistory, setSubscriptionHistory] = useState<Awaited<ReturnType<typeof fetchAdminCustomerSubscriptionHistory>>>();
  const [subscriptionSummary, setSubscriptionSummary] = useState<Awaited<ReturnType<typeof fetchAdminCustomerSubscriptionSummary>>>();
  const [businessPlusExpiryDate, setBusinessPlusExpiryDate] = useState("");
  const [businessPlusExpiryTime, setBusinessPlusExpiryTime] = useState("");
  const [businessPlusReason, setBusinessPlusReason] = useState("");
  const [activityResult, setActivityResult] = useState<Awaited<ReturnType<typeof fetchAdminCustomerActivity>>>();
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [activityRefresh, setActivityRefresh] = useState(0);
  const [pendingWebsiteId, setPendingWebsiteId] = useState<string>();
  const [historyError, setHistoryError] = useState("");
  const [subscriptionError, setSubscriptionError] = useState("");
  const [pricing, setPricing] = useState<Awaited<ReturnType<typeof fetchPricing>>>();
  const requestedSection = searchParams.get("section");
  const section: Section = sections.some(item => item.id === requestedSection) ? requestedSection as Section : "overview";
  const [notFound, setNotFound] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const [priceId, setPriceId] = useState(""); const [paidAt, setPaidAt] = useState(""); const [reference, setReference] = useState(""); const [note, setNote] = useState(""); const [activationLink, setActivationLink] = useState(""); const [activationExpiresAt, setActivationExpiresAt] = useState<string | null>(null); const [activationLinkStatus, setActivationLinkStatus] = useState<"active" | "expired" | "revoked" | "unavailable" | "used">("unavailable"); const [activationLinkError, setActivationLinkError] = useState(""); const [cashRecorded, setCashRecorded] = useState(false);
  const [activitySearch, setActivitySearch] = useState(""); const [activityCategory, setActivityCategory] = useState("all"); const [activityFrom, setActivityFrom] = useState(""); const [activityTo, setActivityTo] = useState(""); const [activityPage, setActivityPage] = useState(0);
  const cashOperationRef = useRef<{ fingerprint: string; idempotencyKey: string } | null>(null);
  const reload = async () => { const [customer, plans] = await Promise.all([fetchAdminCustomer(customerId), fetchPricing()]); setDetail(customer); setPricing(plans); };
  useEffect(() => { let live = true; setDetail(undefined); setPricing(undefined); setError(""); setNotFound(false); void Promise.all([fetchAdminCustomer(customerId), fetchPricing()]).then(([customer, plans]) => { if (live) { setDetail(customer); setPricing(plans); } }).catch(cause => { if (!live) return; const failure = cause as { response?: { status?: number }; config?: { url?: string } }; if (failure.response?.status === 404 && failure.config?.url?.includes(`/admin/customers/${encodeURIComponent(customerId)}`)) setNotFound(true); else setError(cause instanceof Error ? cause.message : "Customer details could not be loaded."); }); return () => { live = false; }; }, [customerId, loadAttempt]);
  useEffect(() => { let live = true; setActivationLink(""); setActivationExpiresAt(null); setActivationLinkStatus("unavailable"); setActivationLinkError(""); if (!detail?.customer) return () => { live = false; }; void fetchAdminCustomerActivationLink(customerId).then(result => { if (!live) return; setActivationLink(result.invitationUrl ?? ""); setActivationExpiresAt(result.expiresAt); setActivationLinkStatus(result.status); }).catch(cause => { if (live) setActivationLinkError(cause instanceof Error ? cause.message : "Activation link status could not be loaded."); }); return () => { live = false; }; }, [customerId, detail?.customer.activationState, loadAttempt]);
  useEffect(() => { if (activationLinkStatus !== "active") return; const timer = window.setInterval(() => setClockNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [activationLinkStatus]);
  useEffect(() => { let live = true; setSubscriptionHistory(undefined); setSubscriptionSummary(undefined); setHistoryError(""); setSubscriptionError(""); void fetchAdminCustomerSubscriptionHistory(customerId, { limit: 50 }).then(history => { if (live) setSubscriptionHistory(history); }).catch(cause => { if (live) setHistoryError(cause instanceof Error ? cause.message : "Subscription history could not be loaded."); }); void fetchAdminCustomerSubscriptionSummary(customerId).then(summary => { if (live) setSubscriptionSummary(summary); }).catch(cause => { if (live) setSubscriptionError(cause instanceof Error ? cause.message : "Subscription details could not be loaded."); }); return () => { live = false; }; }, [customerId, loadAttempt]);
  const activityFromTime = activityFrom ? new Date(`${activityFrom}T00:00:00`).toISOString() : undefined;
  const activityToTime = activityTo ? (() => { const [year, month, day] = activityTo.split("-").map(Number); return new Date(year!, month! - 1, day! + 1).toISOString(); })() : undefined;
  useEffect(() => { let live = true; setActivityLoading(true); setActivityError(""); const isActivitySection = section === "activity"; void fetchAdminCustomerActivity(customerId, { q: isActivitySection ? activitySearch || undefined : undefined, category: isActivitySection && activityCategory !== "all" ? activityCategory : undefined, from: isActivitySection ? activityFromTime : undefined, to: isActivitySection ? activityToTime : undefined, limit: isActivitySection ? 10 : 5, offset: isActivitySection ? activityPage * 10 : 0 }).then(result => { if (live) setActivityResult(result); }).catch(cause => { if (live) setActivityError(cause instanceof Error ? cause.message : "Customer activity could not be loaded."); }).finally(() => { if (live) setActivityLoading(false); }); return () => { live = false; }; }, [customerId, section, activitySearch, activityCategory, activityFromTime, activityToTime, activityPage, activityRefresh]);
  useEffect(() => { if (section !== "activity" || !activityResult) return; if (activityResult.totalPages === 0 && activityPage > 0) setActivityPage(0); else if (activityResult.totalPages > 0 && activityPage >= activityResult.totalPages) setActivityPage(activityResult.totalPages - 1); }, [section, activityResult, activityPage]);
  const selectedPrice = pricing?.prices.find(price => price.id === priceId);
  const activationRemainingMs = activationExpiresAt ? Math.max(0, new Date(activationExpiresAt).getTime() - clockNow) : 0;
  const activationRemainingText = activationRemainingMs > 0 ? `${Math.floor(activationRemainingMs / 86400000)}d ${Math.floor(activationRemainingMs % 86400000 / 3600000)}h ${Math.floor(activationRemainingMs % 3600000 / 60000)}m ${Math.floor(activationRemainingMs % 60000 / 1000)}s` : "Expired";
  const ownedWebsites = detail?.websites.filter(website => website.membershipRole === "owner") ?? [];
  const memberWebsites = detail?.websites.filter(website => website.membershipRole !== "owner") ?? [];
  if (notFound) return <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-6 text-center"><h1 className="text-xl font-semibold">Customer not found</h1><p className="text-sm text-muted-foreground">This customer account may have been removed or the link may be incorrect.</p><Link to="/admin/customers" className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 font-medium text-primary-foreground">Back to Customers</Link></section>;
  if (error && !detail) return <div className="space-y-4"><Link to="/admin/customers" className="text-primary">← Customers</Link><p role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-800">{error}</p><button className="rounded-lg border border-input px-3 py-2 text-sm font-medium" onClick={() => { setError(""); setLoadAttempt(value => value + 1); }} type="button">Retry</button></div>;
  if (!detail) return <p role="status" className="p-8 text-center text-muted-foreground">Loading customer…</p>;

  const { customer } = detail;
  const accountStatus = customer.activationState === "invited" ? "Invited" : customer.isActive ? "Active" : "Suspended";
  const subscriptionStatus = customer.subscriptionState ? readable(customer.subscriptionState, subscriptionLabel) : "No subscription status";
  const runAction = async (action: () => Promise<unknown>, confirmation: string, success: string, afterSuccess?: () => void | Promise<void>) => {
    if (!window.confirm(confirmation)) return;
    setBusy(true); setError(""); setNotice("");
    try { await action(); await reload(); setActivityRefresh(value => value + 1); await afterSuccess?.(); setNotice(success); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The action could not be completed."); }
    finally { setBusy(false); }
  };
  const refreshSubscriptionSummary = async () => setSubscriptionSummary(await fetchAdminCustomerSubscriptionSummary(customer.id));
  const hasPendingDowngrade = Boolean(subscriptionSummary?.subscription?.scheduledDowngradePlanKey && !subscriptionSummary.subscription.scheduledDowngradeAppliedAt);
  const canControlSubscription = subscriptionSummary?.subscription?.status === "active" && Boolean(subscriptionSummary.subscription.expiresAt);
  const canChangeBillingPeriod = canControlSubscription;
  const canScheduleDowngrade = subscriptionSummary?.subscription?.status === "active" && Boolean(subscriptionSummary.subscription.expiresAt) && subscriptionSummary.subscription.planKey !== "free";
  const resend = async () => {
    if (!window.confirm("Issue a replacement 72-hour activation link? Any earlier link will stop working.")) return;
    setBusy(true); setError(""); setNotice("");
    try { const result = await reissueAdminCustomerActivation(customer.id); const current = await fetchAdminCustomerActivationLink(customer.id); setActivationLink(current.invitationUrl ?? result.invitationUrl ?? ""); setActivationExpiresAt(current.expiresAt); setActivationLinkStatus(current.status); setNotice(result.delivery === "email" ? "Activation email sent. The current link is available below until it expires." : "Email delivery was unavailable. Share this link privately."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Activation link could not be issued."); }
    finally { setBusy(false); }
  };
  const copyActivationLink = async () => { try { await navigator.clipboard.writeText(activationLink); setNotice("Activation link copied."); } catch { setError("Could not copy the activation link. Select and copy it manually."); } };
  const recordCash = async () => {
    if (!selectedPrice) return;
    const payload = { customerId: customer.id, planKey: selectedPrice.planKey, priceId: selectedPrice.id, amount: selectedPrice.amount, currency: selectedPrice.currency, paidAt: paidAt ? new Date(`${paidAt}T12:00:00`).toISOString() : undefined, reference: reference.trim() || undefined, note: note.trim() || undefined };
    const fingerprintPayload = { ...payload, paidAt: payload.paidAt ?? null };
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(fingerprintPayload)));
    const fingerprint = Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
    const storageKey = `admin-cash-payment:${customer.id}`;
    let stored = cashOperationRef.current;
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) stored = JSON.parse(saved) as { fingerprint: string; idempotencyKey: string };
    } catch { /* The in-memory operation key still protects retries in this page. */ }
    if (stored?.fingerprint !== fingerprint) stored = { fingerprint, idempotencyKey: crypto.randomUUID() };
    cashOperationRef.current = stored;
    try { sessionStorage.setItem(storageKey, JSON.stringify(stored)); } catch { /* Keep the in-memory key if storage is unavailable. */ }
    await recordAdminCashPayment({ ...payload, idempotencyKey: stored.idempotencyKey });
  };
  const manageBusinessPlus = async (action: "activate" | "deactivate") => {
    const label = action === "activate" ? "grant" : "deactivate";
    const reason = action === "deactivate" ? window.prompt("Required audit reason for deactivation:")?.trim() ?? "" : businessPlusReason.trim();
    const expiry = action === "activate" && businessPlusExpiryDate && businessPlusExpiryTime
      ? new Date(`${businessPlusExpiryDate}T${businessPlusExpiryTime}`).toISOString() : undefined;
    if (!reason || (action === "activate" && !expiry)) { setError("Select an expiry date and time and enter an audit reason."); return; }
    if (expiry && new Date(expiry).getTime() <= Date.now()) { setError("The Business Plus expiry must be in the future."); return; }
    if (!window.confirm(action === "activate"
      ? `Grant Business Plus through ${new Date(expiry!).toLocaleString()}? The expiry will be permanent and cannot be changed.`
      : "Deactivate this manually granted Business Plus assignment? Its recorded expiry and subscription history will be preserved.")) return;
    setBusy(true); setError(""); setNotice("");
    try { await setAdminBusinessPlusSubscription(customer.id, action, reason, expiry); setBusinessPlusReason(""); await reload(); await refreshSubscriptionSummary(); setNotice(`Business Plus ${action === "activate" ? "granted" : "deactivated"}.`); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Business Plus access could not be updated."); }
    finally { setBusy(false); }
  };
  const businessPlusControls = <BusinessPlusAccountControls
    customer={customer}
    summary={subscriptionSummary}
    summaryError={subscriptionError}
    expiryDate={businessPlusExpiryDate}
    expiryTime={businessPlusExpiryTime}
    reason={businessPlusReason}
    busy={busy}
    onExpiryDateChange={setBusinessPlusExpiryDate}
    onExpiryTimeChange={setBusinessPlusExpiryTime}
    onReasonChange={setBusinessPlusReason}
    onGrant={() => void manageBusinessPlus("activate")}
    onDeactivate={() => void manageBusinessPlus("deactivate")}
  />;
  const toggleOwnedWebsiteStatus = async (website: Detail["websites"][number]) => {
    const next = website.status === "suspended" ? "active" : "suspended";
    const action = next === "suspended" ? "suspend" : "reactivate";
    if (!window.confirm(`${action === "suspend" ? "Suspend" : "Reactivate"} ${website.businessName || website.slug}?`)) return;
    const reason = window.prompt(`Reason for ${action}:`)?.trim();
    if (!reason) return;
    setPendingWebsiteId(website.id); setError(""); setNotice("");
    try {
      await updateWebsiteStatus(website.id, next, reason);
      await reload();
      setActivityRefresh(value => value + 1);
      setNotice(`Website ${action === "suspend" ? "suspended" : "reactivated"}.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Website status could not be changed."); }
    finally { setPendingWebsiteId(undefined); }
  };
  const changeAccountStatus = async (action: "suspend" | "restore") => {
    const isSuspending = action === "suspend";
    const reason = window.prompt(`Required audit reason to ${isSuspending ? "suspend" : "restore"} ${customer.displayName}:`)?.trim();
    if (!reason) { setError("A reason is required to record this account action."); return; }
    const confirmation = isSuspending
      ? `Suspend ${customer.displayName}'s account? Customer dashboard access will be blocked and owned public websites will follow the existing account access rules. Subscription time continues; website and payment records, subscription expiry, and billing preferences will not be changed.`
      : `Restore ${customer.displayName}'s account? Dashboard access will return. Website access will follow current subscription and trial eligibility; websites separately suspended by an administrator will remain suspended. Subscription dates and billing preferences will not change.`;
    if (!window.confirm(confirmation)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await transitionAdminCustomerAccount(customer.id, action, reason);
      setDetail(current => current ? { ...current, customer: { ...current.customer, isActive: result.isActive } } : current);
      setActivityRefresh(value => value + 1);
      setNotice(`Customer account ${isSuspending ? "suspended" : "restored"}.`);
      try {
        const updatedCustomer = await fetchAdminCustomer(customer.id);
        setDetail(updatedCustomer);
      } catch { setError(`Account ${isSuspending ? "suspension" : "restoration"} succeeded, but the latest customer history could not be refreshed.`); }
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : `The customer account could not be ${isSuspending ? "suspended" : "restored"}.`); }
    finally { setBusy(false); }
  };
  const ownerMembershipCount = ownedWebsites.length;
  const acquired = customer.acquisitionType === "admin_created" ? "Created by admin" : customer.acquisitionType === "self_service" ? "Self-service" : "Legacy / not recorded";
  const paymentCounts = { total: detail.payments.length, approved: detail.payments.filter(payment => payment.status === "approved").length, pending: detail.payments.filter(payment => payment.status === "pending").length, rejected: detail.payments.filter(payment => payment.status === "rejected").length, cash: detail.cashPayments.length };

  return <main className="min-w-0 space-y-5">
    <Link to="/admin/customers" className="text-sm font-medium text-primary">← Customers</Link>
    <header className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7"><div className="min-w-0"><p className="text-sm text-primary">{acquired} customer</p><div className="mt-1 flex flex-wrap items-center gap-3"><h1 className="break-words text-3xl font-semibold tracking-tight">{customer.displayName}</h1><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${customer.activationState === "invited" ? "bg-amber-50 text-amber-800" : customer.isActive ? "bg-emerald-50 text-emerald-800" : "bg-rose-100 text-rose-900 ring-1 ring-rose-300"}`}>{accountStatus}</span></div><p className="break-all text-muted-foreground">{customer.email}</p><p className="mt-2 text-xs text-muted-foreground">Created {date(customer.createdAt)}</p></div><div className="flex flex-wrap items-center gap-2">{customer.activationState === "invited" && <button disabled={busy} onClick={() => void resend()} className="min-h-10 rounded-lg border border-input px-3 py-2 text-sm font-medium disabled:opacity-50">Resend activation invitation</button>}<button type="button" disabled={busy} onClick={() => void changeAccountStatus(customer.isActive ? "suspend" : "restore")} className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${customer.isActive ? "border border-rose-300 text-rose-800 hover:bg-rose-50" : "bg-primary text-primary-foreground hover:bg-primary-hover"}`}>{customer.isActive ? "Suspend account" : "Restore account"}</button></div></header>
    <div className="grid min-w-0 gap-5 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start">
      <aside aria-label="Customer summary and sections" className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:self-start">
        <section className="rounded-2xl border border-border bg-card p-4"><h2 className="text-sm font-semibold">Customer summary</h2><dl className="mt-3 grid gap-3"><Info label="Account" value={accountStatus}/><Info label="Plan" value={customer.planName ?? "No plan"}/><Info label="Subscription" value={subscriptionStatus}/><Info label="Owned websites" value={String(ownerMembershipCount)}/><Info label="Payment requests" value={String(paymentCounts.total)}/></dl></section>
        <nav aria-label="Customer detail sections" className="rounded-2xl border border-border bg-card p-2"><ul className="grid gap-1">{sections.map(item => <li key={item.id}><Link aria-current={section === item.id ? "page" : undefined} className={`block rounded-lg px-3 py-2 text-sm font-medium ${section === item.id ? "bg-primary text-primary-foreground" : "text-secondary-foreground hover:bg-muted"}`} to={`/admin/customers/${customer.id}?section=${item.id}`}>{item.label}</Link></li>)}</ul></nav>
      </aside>
      <div className="min-w-0 space-y-5">
    {section === "subscription" && <><header><h2 className="text-2xl font-semibold tracking-tight">Subscription</h2><p className="mt-1 text-sm text-muted-foreground">Manage the customer account plan, lifecycle, and subscription history.</p></header>{businessPlusControls}</>}
    {section === "subscription" && subscriptionSummary?.subscription && subscriptionSummary.subscription.planKey !== "test_plan" && <section aria-label="Subscription management" className="rounded-2xl border border-border bg-card p-5 sm:p-6"><h2 className="text-lg font-semibold">Subscription management</h2><p className="mt-1 text-sm text-muted-foreground">Cancellation stops renewal at the current expiry. Billing changes set the next renewal period without changing current access.</p><div className="mt-4 grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4"><button type="button" disabled={busy || !canControlSubscription || subscriptionSummary.subscription.cancelAtPeriodEnd} onClick={() => void runAction(() => cancelAdminCustomerSubscription(customer.id), "Schedule cancellation at the current paid period end? Access remains through that expiry.", "Subscription cancellation scheduled.", () => void refreshSubscriptionSummary())} className="rounded-lg border border-input px-3 py-2 text-sm disabled:opacity-50">Schedule cancellation</button><button type="button" disabled={busy || !subscriptionSummary.subscription.cancelAtPeriodEnd} onClick={() => void runAction(() => reactivateAdminCustomerSubscription(customer.id), "Reactivate renewal eligibility? A scheduled downgrade remains unchanged.", "Subscription renewal reactivated.", () => void refreshSubscriptionSummary())} className="rounded-lg border border-input px-3 py-2 text-sm disabled:opacity-50">Reactivate renewal</button><label className="grid gap-1 text-xs text-muted-foreground">Next renewal period<select aria-label="Next renewal period" disabled={busy || !canChangeBillingPeriod} value={subscriptionSummary.subscription.renewalBillingPeriod === "annual" ? "yearly" : subscriptionSummary.subscription.renewalBillingPeriod ?? subscriptionSummary.subscription.billingPeriod ?? "monthly"} onChange={event => void runAction(() => changeAdminCustomerBillingPeriod(customer.id,event.target.value as "monthly"|"yearly"), `Set the next renewal to ${event.target.value}? Current expiry and any scheduled downgrade are preserved.`, "Next renewal billing period updated.", () => void refreshSubscriptionSummary())} className="rounded-lg border border-input bg-background px-3 py-2 text-sm"><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>{hasPendingDowngrade ? <button type="button" disabled={busy} onClick={() => void runAction(() => cancelAdminCustomerScheduledDowngrade(customer.id), "Cancel the pending scheduled downgrade?", "Scheduled downgrade cancelled.", () => void refreshSubscriptionSummary())} className="rounded-lg border border-input px-3 py-2 text-sm disabled:opacity-50">Cancel scheduled downgrade</button> : <label className="grid gap-1 text-xs text-muted-foreground">Schedule downgrade<select aria-label="Schedule downgrade" disabled={busy || !canScheduleDowngrade} value="" onChange={event => { const planKey = event.target.value as "free"|"basic"; if (planKey) void runAction(() => scheduleAdminCustomerDowngrade(customer.id,planKey), `Schedule downgrade to ${planLabel(planKey)} at the current expiry?`, "Scheduled downgrade created.", () => void refreshSubscriptionSummary()); }} className="rounded-lg border border-input bg-background px-3 py-2 text-sm"><option value="">Choose lower plan</option>{subscriptionSummary.subscription.planKey === "basic" && <option value="free">Essential</option>}{subscriptionSummary.subscription.planKey === "premium" && <><option value="basic">Professional</option><option value="free">Essential</option></>}</select></label>}</div>{subscriptionSummary.subscription.cancelAtPeriodEnd && <p className="mt-2 text-sm text-muted-foreground">Cancellation and scheduled downgrade are independent settings.</p>}</section>}

    {section === "overview" && <div className="space-y-5">
    {section === "overview" && <section aria-label="Account activation" className="rounded-2xl border border-border bg-card p-5 sm:p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Account activation</h2><p className="mt-1 text-sm text-muted-foreground">{accountStatus} · {customer.activationState === "activated" || activationLinkStatus === "used" ? "Setup complete; link used" : activationLinkStatus === "active" && activationRemainingMs > 0 ? "Activation link active" : activationLinkStatus === "expired" || activationLinkStatus === "active" ? "Activation link expired" : activationLinkStatus === "revoked" ? "Activation link revoked or replaced" : "Activation link unavailable; generate a replacement"}</p></div></div>{activationLinkError && <p role="alert" className="mt-3 text-sm text-rose-700">{activationLinkError}</p>}{activationLink && activationLinkStatus === "active" && activationRemainingMs > 0 && <div className="mt-3 rounded-lg bg-muted/30 p-3"><p className="text-xs font-medium">Current 72-hour setup link</p><a href={activationLink} className="mt-1 block break-all text-sm text-primary underline">{activationLink}</a><p className="mt-2 text-sm text-muted-foreground">Expires {date(activationExpiresAt)} · {activationRemainingText} remaining</p><button type="button" onClick={() => void copyActivationLink()} className="mt-2 rounded-lg border border-input px-3 py-2 text-sm">Copy link</button></div>}{activationExpiresAt && (activationLinkStatus !== "active" || activationRemainingMs <= 0) && <p className="mt-3 text-sm text-muted-foreground">{activationLinkStatus === "used" || customer.activationState === "activated" ? "This link was used" : activationLinkStatus === "revoked" ? "This link was revoked or replaced" : "This link expired"}. Link validity ended {date(activationExpiresAt)}.</p>}</section>}
    {section === "overview" && <section aria-label="Quick account management" className="rounded-2xl border border-border bg-card p-5 sm:p-6"><h2 className="text-lg font-semibold">Quick account management</h2><p className="mt-1 text-sm text-muted-foreground">Test Plan and Business Plus account controls.</p><div className="mt-4 grid gap-3 xl:grid-cols-2"><article className="rounded-xl border border-border p-4"><h3 className="font-semibold">Test Plan · free, ten minutes</h3>{subscriptionSummary?.testPlanGrant ? <><p className="mt-1 text-sm text-muted-foreground">One-time access already used. It cannot be activated again.</p><TestPlanStatus className="mt-3" startedAt={subscriptionSummary.testPlanGrant.grantedAt} expiresAt={subscriptionSummary.testPlanGrant.expiresAt}/></> : <p className="mt-1 text-sm text-muted-foreground">Customer self-activation only. Admins can view its subscription and history but cannot activate or approve it.</p>}</article>{businessPlusControls}</div></section>}

      <section aria-label="Owned websites" className="rounded-2xl border border-border bg-card p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Owned websites</h2><p className="mt-1 text-sm text-muted-foreground">{ownedWebsites.length} owned · {memberWebsites.length} Editor/Viewer memberships</p></div><Link className="text-sm font-medium text-primary hover:underline" to={`/admin/customers/${customer.id}?section=websites`}>Manage all websites <ArrowUpRight className="ml-1 inline" size={14}/></Link></div>{ownedWebsites.length ? <ul className="mt-4 divide-y divide-border">{ownedWebsites.map(website => <li key={website.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-words font-semibold">{website.businessName || website.slug}</p><p className="mt-1 break-all text-sm text-muted-foreground">{website.published && website.lifecycleState === "active" ? <a className="text-primary underline" href={getPublicWebsiteUrl(website.slug)} target="_blank" rel="noreferrer">{website.slug}</a> : `/${website.slug}`} · {publicationLabel[website.publicationState] ?? readable(website.publicationState)} · {lifecycleLabel[website.lifecycleState] ?? readable(website.lifecycleState)}{website.membershipRole !== "owner" ? ` · ${readable(website.membershipRole)}` : " · Owner"}</p></div><div className="flex shrink-0 items-center gap-2"><WebsiteActionLink label="Settings" description="Configure website settings." to={`/admin/websites/${website.id}/settings`}><Settings size={17}/></WebsiteActionLink><WebsiteActionLink label="Preview or edit" description="Open the website editor." to={`/admin/websites/${website.id}/editor`}><Pencil size={17}/></WebsiteActionLink><HoverCard><HoverCardTrigger delay={10} closeDelay={100} render={<button type="button" aria-label={pendingWebsiteId === website.id ? "Updating website status" : website.status === "suspended" ? "Reactivate website" : "Suspend website"} disabled={pendingWebsiteId === website.id} onClick={() => void toggleOwnedWebsiteStatus(website)} className="inline-flex size-9 items-center justify-center rounded-lg border border-border hover:bg-muted disabled:opacity-50">{website.status === "suspended" ? <RotateCcw size={17}/> : <Ban size={17}/>}</button>}/><HoverCardContent><p className="font-semibold">{website.status === "suspended" ? "Reactivate website" : "Suspend website"}</p><p className="text-xs leading-5 text-muted-foreground">{pendingWebsiteId === website.id ? "Updating website status…" : "Requires confirmation and an audit reason."}</p></HoverCardContent></HoverCard></div></li>)}</ul> : <div className="mt-4">{empty("This customer account has no Owner memberships.")}</div>}</section>

      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Recent activity</h2><p className="mt-1 text-sm text-muted-foreground">Five latest events recorded for this customer.</p></div><Link className="text-sm font-medium text-primary hover:underline" to={`/admin/customers/${customer.id}?section=activity`}>View all activity <ArrowUpRight className="ml-1 inline" size={14}/></Link></div>{activityLoading ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading recent activity…</p> : activityError ? <p role="alert" className="mt-4 text-sm text-rose-700">{activityError} <button type="button" onClick={() => setActivityRefresh(value => value + 1)} className="ml-2 underline">Retry</button></p> : activityResult?.events.length ? <ol className="mt-3 divide-y divide-border">{activityResult.events.slice(0,5).map(event => <li key={event.id} className="py-3"><p className="font-medium">{activityLabel(event.label)}</p><p className="mt-1 text-sm text-muted-foreground">{date(event.occurredAt)} · {event.actor ?? "Actor not recorded"}{event.reason ? ` · ${event.reason}` : ""}</p>{event.website && <p className="mt-1 text-sm"><Link className="text-primary hover:underline" to={`/admin/websites/${event.website.id}/settings`}>Website /{event.website.slug}</Link></p>}</li>)}</ol> : <p className="mt-4 text-sm text-muted-foreground">No recorded activity.</p>}</section>
    </div>}

    {section === "websites" && <section className="space-y-5">
      <article className="rounded-2xl border border-border bg-card p-5 sm:p-7"><div><h2 className="text-lg font-semibold">Owned websites</h2><p className="mt-1 text-sm text-muted-foreground">Each site shows its own lifecycle and publication state. Subscription data is account-wide in the current billing model.</p></div>{ownedWebsites.length ? <div className="mt-4 grid gap-3 xl:grid-cols-2">{ownedWebsites.map(website => <WebsiteCard key={website.id} website={website} accountPlan={`${customer.planName} · ${subscriptionStatus}`}/>)}</div> : <div className="mt-4">{empty("No website is currently owned by this customer.")}</div>}</article>
      <article className="rounded-2xl border border-border bg-card p-5 sm:p-7"><h2 className="text-lg font-semibold">Editor and Viewer memberships</h2><p className="mt-1 text-sm text-muted-foreground">These memberships do not make the customer an Owner or assign their subscription to those websites.</p>{memberWebsites.length ? <div className="mt-4 grid gap-3 xl:grid-cols-2">{memberWebsites.map(website => <WebsiteCard key={website.id} website={website}/>)}</div> : <div className="mt-4">{empty("This customer has no Editor or Viewer memberships on other websites.")}</div>}</article>
    </section>}


    {section === "subscription" && <section className="rounded-2xl border border-border bg-card p-5 sm:p-7"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Subscription overview</h2><p className="mt-1 text-sm text-muted-foreground">Current account plan and recorded billing dates.</p></div>{subscriptionSummary?.subscription && <StatusBadge status={subscriptionSummary.subscription.status}/>}</div>{!subscriptionSummary ? <p role={subscriptionError ? "alert" : "status"} className="mt-3 text-sm text-muted-foreground">{subscriptionError || "Loading canonical subscription details…"}</p> : <>{subscriptionSummary.subscription ? <><dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Info label="Canonical status" value={readable(subscriptionSummary.subscription.status, subscriptionLabel)}/><Info label="Current plan" value={subscriptionSummary.subscription.planName}/><Info label="Billing period" value={readable(subscriptionSummary.subscription.billingPeriod) }/><Info label="Period started" value={date(subscriptionSummary.subscription.startedAt)}/><Info label="Period expiry" value={date(subscriptionSummary.subscription.expiresAt)}/><Info label="Renewal preference" value={readable(subscriptionSummary.subscription.renewalBillingPeriod) }/><Info label="Grace period" value={subscriptionSummary.subscription.status === "grace" && subscriptionSummary.subscription.expiresAt ? `Through ${date(new Date(new Date(subscriptionSummary.subscription.expiresAt).getTime() + 7 * 86400000).toISOString())}` : "Not active"}/><Info label="Cancellation" value={subscriptionSummary.subscription.cancelAtPeriodEnd ? `Scheduled${subscriptionSummary.subscription.cancellationRequestedAt ? ` · ${date(subscriptionSummary.subscription.cancellationRequestedAt)}` : ""}` : "Not scheduled"}/><Info label="Scheduled downgrade" value={subscriptionSummary.subscription.scheduledDowngradePlanKey ? subscriptionSummary.subscription.scheduledDowngradeAppliedAt ? `Applied · ${subscriptionSummary.subscription.scheduledDowngradePlanKey} · ${date(subscriptionSummary.subscription.scheduledDowngradeAppliedAt)}` : `Pending · ${subscriptionSummary.subscription.scheduledDowngradePlanKey} · ${date(subscriptionSummary.subscription.scheduledDowngradeAt)}` : "None"}/><Info label="Subscription source" value={sourceLabel(subscriptionSummary.subscription.provenance)}/></dl></> : <p className="mt-3 text-sm text-muted-foreground">No canonical subscription record is available for this account.</p>}{subscriptionSummary.entitlements && <div className="mt-5 border-t border-border pt-4"><h3 className="font-semibold">Effective entitlements · {subscriptionSummary.entitlements.planName}</h3><dl className="mt-3 grid gap-3 sm:grid-cols-2">{subscriptionSummary.entitlements.features.map(feature => <div key={feature.key} className="rounded-lg bg-muted/30 p-3 text-sm"><dt className="font-medium">{readable(feature.key)}</dt><dd className="mt-1 text-muted-foreground">{typeof feature.value === "boolean" ? feature.value ? "Enabled" : "Disabled" : feature.value === null ? "Unlimited" : String(feature.value)} · {sourceLabel(feature.source)}</dd></div>)}</dl></div>}</>}</section>}

    {section === "subscription" && <section className="rounded-2xl border border-border bg-card p-5 sm:p-7"><h2 className="text-lg font-semibold">Subscription periods and lifecycle history</h2><p className="mt-1 text-sm text-muted-foreground">Immutable subscription periods, billing snapshots, and lifecycle events.</p>{!subscriptionHistory && !historyError ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading subscription history…</p> : historyError ? <p role="alert" className="mt-4 text-sm text-rose-700">{historyError}</p> : subscriptionHistory?.events.length ? <ol className="mt-4 divide-y divide-border">{subscriptionHistory.events.map(event => <li key={`${event.source}-${event.id}`} className="py-3"><p className="font-medium">{event.description}{event.planName ? ` · ${event.planName}` : ""}{event.billingPeriod ? ` · ${readable(event.billingPeriod)}` : ""}</p><p className="mt-1 text-sm text-muted-foreground">{date(event.occurredAt)}{event.effectiveAt ? ` · Effective ${date(event.effectiveAt)}` : ""}{event.subscriptionPeriod ? ` · Period ${date(event.subscriptionPeriod.startedAt)} to ${date(event.subscriptionPeriod.endsAt)} · ${sourceLabel(event.subscriptionPeriod.sourceKind)}` : ""}{event.trial ? ` · Trial ${date(event.trial.startedAt)} to ${date(event.trial.expiresAt)}` : ""}</p>{event.detail && <p className="mt-1 text-sm text-muted-foreground">{event.detail}</p>}</li>)}</ol> : <div className="mt-4">{empty("No subscription history has been recorded.")}</div>}{subscriptionHistory?.hasNext && <p className="mt-4 text-sm text-muted-foreground">Showing the 50 most recent events.</p>}</section>}


    {(section === "subscription" || section === "payments") && <section className="space-y-5">
      {section === "subscription" && <><article className="rounded-2xl border border-border bg-card p-5 sm:p-7"><h2 className="text-lg font-semibold">Customer account subscription</h2><p className="mt-1 text-sm text-muted-foreground">One account-level assignment currently governs the customer’s owned websites. Historical payment amounts and terms are shown as recorded.</p><div className="mt-4 grid gap-4 sm:grid-cols-3"><Info label="Plan" value={customer.planName ?? "No assigned plan"}/><Info label="Status" value={subscriptionStatus}/><Info label="Assigned" value={date(customer.assignmentDate)}/></div>{detail.assignmentHistory.length ? <ul className="mt-4 space-y-2 border-t border-border pt-4">{detail.assignmentHistory.map(event => <li key={event.id} className="text-sm">{planLabel(event.previousPlanKey)} → {planLabel(event.newPlanKey)} · {event.admin || "System"} · {date(event.occurredAt)} · {event.reason}</li>)}</ul> : <div className="mt-4">{empty("No plan assignment history.")}</div>}{detail.planChanges.length > 0 && <div className="mt-5"><h3 className="font-semibold">Plan requests</h3><ul className="mt-2 space-y-2">{detail.planChanges.map(request => <li key={request.id} className="rounded-lg bg-muted/30 p-3 text-sm">{planLabel(request.currentPlanKey)} → {planLabel(request.requestedPlanKey)} · {readable(request.status)} · {date(request.createdAt)}{request.reason ? ` · ${request.reason}` : ""}</li>)}</ul></div>}</article>
      </>}{section === "payments" && <><article className="rounded-2xl border border-border bg-card p-5 sm:p-7"><h2 className="text-lg font-semibold">Verified cash payments</h2><p className="mt-1 text-sm text-muted-foreground">Administrative cash entries apply to this customer account.</p>{detail.cashPayments.length ? <ul className="mt-4 divide-y divide-border">{detail.cashPayments.map(payment => <li key={payment.id} className="py-3 text-sm"><p className="font-medium">{planLabel(payment.planKey)} · {payment.currency} {payment.amount} · {date(payment.paidAt)}</p><p className="mt-1 text-muted-foreground">Recorded by {payment.admin}{payment.reference ? ` · Ref ${payment.reference}` : ""}{payment.note ? ` · ${payment.note}` : ""}</p></li>)}</ul> : <div className="mt-4">{empty("No administrative cash payments have been recorded.")}</div>}
        <details className="mt-5 border-t border-border pt-4"><summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold"><span>Record administrative cash payment</span><span className="text-sm font-normal text-muted-foreground">Use a configured plan price and record a verified payment</span></summary><p className="mt-2 text-sm text-muted-foreground">Uses the configured current price and existing activation rules. Historical payment rows remain unchanged.</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><select aria-label="Cash plan and price" className="rounded-lg border border-input bg-background p-2" value={priceId} onChange={event => { setPriceId(event.target.value); setCashRecorded(false); }}><option value="">Select configured plan price</option>{pricing?.prices.filter(price => price.isActive).map(price => <option key={price.id} value={price.id}>{planLabel(price.planKey)} · {price.currency} {price.amount} / {price.billingPeriod}</option>)}</select><input aria-label="Cash payment date" type="date" className="rounded-lg border border-input bg-background p-2" value={paidAt} onChange={event => { setPaidAt(event.target.value); setCashRecorded(false); }}/><input aria-label="Optional cash reference" className="rounded-lg border border-input bg-background p-2" placeholder="Optional reference" value={reference} onChange={event => { setReference(event.target.value); setCashRecorded(false); }}/><input aria-label="Optional administrative note" className="rounded-lg border border-input bg-background p-2 sm:col-span-2" placeholder="Optional note" value={note} onChange={event => { setNote(event.target.value); setCashRecorded(false); }}/></div><button disabled={!selectedPrice || busy} onClick={() => void runAction(recordCash, `Record ${selectedPrice?.currency ?? ""} ${selectedPrice?.amount ?? ""} cash and activate this account subscription?`, "Cash payment recorded and account subscription updated.", () => setCashRecorded(true))} className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">Record verified payment</button>{cashRecorded && <button type="button" onClick={() => { cashOperationRef.current = null; try { sessionStorage.removeItem(`admin-cash-payment:${customer.id}`); } catch { /* A fresh operation will still receive a new in-memory key. */ } setPaidAt(""); setReference(""); setNote(""); setCashRecorded(false); }} className="ml-2 mt-3 rounded-lg border border-input px-4 py-2 text-sm font-medium">Start a new cash payment</button>}</details>
      </article>
      <article className="rounded-2xl border border-border bg-card p-5 sm:p-7"><h2 className="text-lg font-semibold">CBE and Telebirr payment requests</h2><p className="mt-1 text-sm text-muted-foreground">Requests are associated with the customer account; this schema does not associate payment history with an individual website.</p>{detail.payments.length ? <ul className="mt-4 space-y-3">{detail.payments.map(payment => <li key={payment.id} className="grid min-w-0 gap-2 rounded-xl border border-border bg-background/50 p-4 text-sm sm:grid-cols-[minmax(0,1fr)_auto]"><Link className="font-semibold text-primary hover:underline" to={`/admin/payments?paymentId=${payment.id}`}>{planLabel(payment.planKey)} · {readable(payment.billingPeriod)} · {readable(payment.method)} · {payment.currency} {payment.amount} · {readable(payment.status)}<ArrowUpRight className="ml-1 inline" size={14}/></Link><StatusBadge status={payment.status}/><p className="mt-1 text-muted-foreground">Submitted {date(payment.submittedAt)}{payment.reviewedAt ? ` · Reviewed ${date(payment.reviewedAt)}` : ""}{payment.reviewedBy ? ` by ${payment.reviewedBy}` : ""}</p><p className="text-muted-foreground">Transaction reference: {payment.transactionReference}</p><p className="text-muted-foreground">Receipt {payment.hasReceipt === false ? "not attached" : "available in protected payment details"}</p>{payment.rejectionReason && <p className="mt-1 text-rose-700">Rejection reason: {payment.rejectionReason}</p>}</li>)}</ul> : <div className="mt-4">{empty("No digital payment requests.")}</div>}</article>
      </>}</section>}

    {section === "activity" && <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 className="text-lg font-semibold">Customer activity</h2><p className="mt-1 text-sm text-muted-foreground">Chronological activity and audit records available for this customer.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">Search<input aria-label="Search customer activity" value={activitySearch} onChange={event => { setActivitySearch(event.target.value); setActivityPage(0); }} className="min-h-10 rounded-lg border border-input bg-background px-3 text-sm font-normal" placeholder="Description, actor, or reason"/></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">Category<select aria-label="Filter customer activity by category" value={activityCategory} onChange={event => { setActivityCategory(event.target.value); setActivityPage(0); }} className="min-h-10 rounded-lg border border-input bg-background px-3 text-sm font-normal"><option value="all">All categories</option>{(activityResult?.categories ?? []).map(category => <option key={category} value={category}>{readable(category)}</option>)}</select></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">From<input aria-label="Activity from date" type="date" value={activityFrom} onChange={event => { setActivityFrom(event.target.value); setActivityPage(0); }} className="min-h-10 rounded-lg border border-input bg-background px-3 text-sm font-normal"/></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">To<input aria-label="Activity to date" type="date" value={activityTo} onChange={event => { setActivityTo(event.target.value); setActivityPage(0); }} className="min-h-10 rounded-lg border border-input bg-background px-3 text-sm font-normal"/></label>
      </div>
      {activityError && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100">{activityError} <button type="button" className="ml-2 underline" onClick={() => setActivityRefresh(value => value + 1)}>Retry</button></p>}
      {activityLoading ? <p role="status" className="mt-5 text-sm text-muted-foreground">Loading customer activity…</p> : activityError ? null : activityResult?.events.length ? <ol className="mt-5 divide-y divide-border">{activityResult.events.map(event => <li key={event.id} className="grid gap-1.5 py-4"><p className="font-semibold">{activityLabel(event.label)}</p><p className="text-sm text-muted-foreground"><time dateTime={event.occurredAt}>{date(event.occurredAt)}</time><span className="px-1.5">·</span>{event.actor ?? "Actor not recorded"}{event.reason ? <><span className="px-1.5">·</span>{event.reason}</> : null}</p>{event.website && <Link className="w-fit text-sm font-medium text-primary hover:underline" to={`/admin/websites/${event.website.id}/settings`}>Website /{event.website.slug}</Link>}</li>)}</ol> : <div className="mt-4">{empty("There is no activity matching these filters.")}</div>}
      {activityResult && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm"><span className="text-muted-foreground">{activityResult.totalItems} events · Page {activityResult.page} of {Math.max(1, activityResult.totalPages)}</span><div className="flex gap-2"><button type="button" disabled={!activityResult.hasPrevious || activityLoading} onClick={() => setActivityPage(page => Math.max(0, page - 1))} className="min-h-10 rounded-lg border border-input px-3 text-sm font-medium disabled:opacity-50">Previous</button><button type="button" disabled={!activityResult.hasNext || activityLoading} onClick={() => setActivityPage(page => page + 1)} className="min-h-10 rounded-lg border border-input px-3 text-sm font-medium disabled:opacity-50">Next</button></div></div>}
    </section>}
        {section === "notifications" && <AdminCustomerNotifications customerId={customer.id}/>}
      </div></div>
  </main>;
}

type BusinessPlusAccountControlsProps = {
  customer: Detail["customer"];
  summary?: Awaited<ReturnType<typeof fetchAdminCustomerSubscriptionSummary>>;
  summaryError: string;
  expiryDate: string;
  expiryTime: string;
  reason: string;
  busy: boolean;
  onExpiryDateChange: (value: string) => void;
  onExpiryTimeChange: (value: string) => void;
  onReasonChange: (value: string) => void;
  onGrant: () => void;
  onDeactivate: () => void;
};

function BusinessPlusAccountControls({ customer, summary, summaryError, expiryDate, expiryTime, reason, busy, onExpiryDateChange, onExpiryTimeChange, onReasonChange, onGrant, onDeactivate }: BusinessPlusAccountControlsProps) {
  const subscription = summary?.subscription;
  const existingGrant = subscription?.planKey === "premium" && subscription.billingPeriod === null;
  const canDeactivate = ["active", "grace", "expired"].includes(customer.subscriptionState ?? "");
  return <article aria-label="Business Plus account controls" className="rounded-xl border border-border bg-card p-4 sm:p-5">
    <h3 className="font-semibold">Business Plus account controls</h3>
    <p className="mt-1 text-sm text-muted-foreground">Granting assigns Business Plus immediately and records a permanent expiry. Existing subscription and payment history is preserved.</p>
    <p className="mt-3 text-sm">Current plan: <strong>{subscription?.planName ?? customer.planName ?? "No plan"}</strong><span className="px-1.5">·</span>Lifecycle: {readable(customer.subscriptionState ?? subscription?.status, subscriptionLabel)}</p>
    {!summary ? <p className="mt-3 text-sm text-muted-foreground" role={summaryError ? "alert" : "status"}>{summaryError || "Loading subscription details…"}</p> : existingGrant ? <>
      <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-sm font-medium">Manually granted Business Plus</span><StatusBadge status={customer.subscriptionState ?? subscription?.status ?? "active"}/></div>
      <p className="mt-2 text-sm text-muted-foreground">Business Plus expiry (read-only): <strong>{date(subscription?.expiresAt)}</strong></p>
      {canDeactivate && <button disabled={busy} onClick={onDeactivate} className="mt-3 min-h-10 rounded-lg border border-rose-300 px-4 text-sm font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-200 dark:hover:bg-rose-950" type="button">Deactivate Business Plus</button>}
      <p className="mt-2 text-xs text-muted-foreground">This expiry is permanent and cannot be edited or reset. The existing seven-day grace period applies after expiry.</p>
    </> : <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="grid min-w-0 gap-1.5 text-sm font-medium">Expiry date<input aria-label="Business Plus expiry date" type="date" value={expiryDate} onChange={event => onExpiryDateChange(event.target.value)} className="min-h-10 rounded-lg border border-input bg-background px-3" disabled={busy}/></label><label className="grid min-w-0 gap-1.5 text-sm font-medium">Expiry time<input aria-label="Business Plus expiry time" type="time" value={expiryTime} onChange={event => onExpiryTimeChange(event.target.value)} className="min-h-10 rounded-lg border border-input bg-background px-3" disabled={busy}/></label><label className="grid gap-1.5 text-sm font-medium sm:col-span-2">Audit reason<textarea value={reason} onChange={event => onReasonChange(event.target.value)} maxLength={500} required className="min-h-20 rounded-lg border border-input bg-background px-3 py-2" disabled={busy}/></label></div>
      <p className="mt-2 text-xs text-muted-foreground">Expiry is required, must be in the future, and cannot be edited, extended, or reset after the grant. At expiry the existing seven-day grace period applies.</p>
      <button disabled={busy || !expiryDate || !expiryTime || !reason.trim()} onClick={onGrant} className="mt-3 min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" type="button">Grant Business Plus</button>
    </>}
  </article>;
}

function AdminCustomerNotifications({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof fetchAdminCustomerNotifications>>>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  useEffect(() => { setPage(0); },[customerId]);
  useEffect(() => { let live = true; setLoading(true); setError(""); void fetchAdminCustomerNotifications(customerId,{limit:10,offset:page*10}).then(value => { if(live) setResult(value); }).catch(cause => { if(live) setError(cause instanceof Error ? cause.message : "Customer notifications could not be loaded."); }).finally(() => { if(live) setLoading(false); }); return () => { live = false; }; },[customerId,page,reload]);
  return <section aria-label="Customer notification history" className="rounded-2xl border border-border bg-card p-5 sm:p-7">
    <h2 className="text-lg font-semibold">Customer notification history</h2><p className="mt-1 text-sm text-muted-foreground">Read-only in-app notifications for this customer.</p>
    {error && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100" role="alert">{error} <button className="ml-2 underline" onClick={() => setReload(value => value + 1)} type="button">Retry</button></p>}
    {loading ? <p className="mt-4 text-sm text-muted-foreground" role="status">Loading customer notifications…</p> : !error && !result?.notifications.length ? <p className="mt-4 text-sm text-muted-foreground">No notifications recorded.</p> : !error && result && <>
      <ol className="mt-5 divide-y divide-border">{result.notifications.map(item => <li className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start" key={item.id}>
        <div className="flex min-w-0 flex-wrap items-center gap-2"><p className="break-words font-semibold">{item.title}</p><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.readAt ? "bg-muted text-muted-foreground" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"}`}>{item.readAt ? "Read" : "Unread"}</span></div>
        <p className="rounded-lg bg-muted/30 p-3 text-sm leading-6 text-secondary-foreground sm:col-span-2">{item.message}</p>
        <p className="text-xs text-muted-foreground">Created {date(item.createdAt)}{item.readAt ? <> <span className="px-1">·</span>Read {date(item.readAt)}</> : null}</p>
      </li>)}</ol>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm"><span className="text-muted-foreground">{result.total} notifications · Page {page + 1} of {Math.max(1, Math.ceil(result.total / 10))}</span><div className="flex gap-2"><button className="min-h-10 rounded-lg border border-input px-3 text-sm font-medium disabled:opacity-50" disabled={page === 0 || loading} onClick={() => setPage(value => Math.max(0, value - 1))} type="button">Previous</button><button className="min-h-10 rounded-lg border border-input px-3 text-sm font-medium disabled:opacity-50" disabled={(page + 1) * 10 >= result.total || loading} onClick={() => setPage(value => value + 1)} type="button">Next</button></div></div>
    </>}
  </section>;
}

function WebsiteActionLink({ label, description, to, children }: { label: string; description: string; to: string; children: ReactNode }) {
  return <HoverCard><HoverCardTrigger delay={10} closeDelay={100} render={<Link aria-label={label} className="inline-flex size-9 items-center justify-center rounded-lg border border-border hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={to}>{children}</Link>}/><HoverCardContent><p className="font-semibold">{label}</p><p className="text-xs leading-5 text-muted-foreground">{description}</p></HoverCardContent></HoverCard>;
}

function WebsiteCard({ website, accountPlan }: { website: Detail["websites"][number]; accountPlan?: string }) {
  return <article className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="break-words font-semibold">{website.businessName || website.slug}</p><p className="mt-1 break-all text-sm text-muted-foreground">/{website.slug}</p></div>
      <span className="shrink-0 rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium">{readable(website.membershipRole)}</span>
    </div>
    <dl className="mt-4 grid min-w-0 gap-x-4 gap-y-4 sm:grid-cols-2">
      <SummaryMetric label="Website name" value={website.businessName || website.slug}/>
      <SummaryMetric label="Slug" value={`/${website.slug}`}/>
      <SummaryMetric label="Owner role" value={readable(website.membershipRole)}/>
      <SummaryMetric label="Website lifecycle" value={lifecycleLabel[website.lifecycleState] ?? readable(website.lifecycleState)}/>
      <SummaryMetric label="Publication status" value={publicationLabel[website.publicationState] ?? readable(website.publicationState)}/>
      {accountPlan && <SummaryMetric label="Customer account plan" value={accountPlan}/>}
      <SummaryMetric label="Expiry" value={date(website.expiresAt)}/>
    </dl>
    <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
      <Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-input px-3 text-sm font-medium hover:bg-muted" to={`/admin/websites/${website.id}/settings`}>Website details<ArrowUpRight size={14}/></Link>
      <Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-input px-3 text-sm font-medium hover:bg-muted" to={`/admin/websites/${website.id}/editor`}>Admin preview<ArrowUpRight size={14}/></Link>
    </div>
  </article>;
}
function SummaryMetric({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm font-medium text-foreground">{value}</dd></div>; }
function Info({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words font-medium">{value || "—"}</dd></div>; }
function StatusBadge({ status }: { status: string }) { const normalized = status.toLowerCase(); const style = normalized === "active" || normalized === "approved" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : normalized === "pending" || normalized === "grace" || normalized === "awaiting_payment" ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" : normalized === "expired" || normalized === "cancelled" || normalized === "rejected" || normalized === "manually_deactivated" ? "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200" : "bg-muted text-muted-foreground"; return <span className={`inline-flex w-fit items-center rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${style}`}>{readable(status)}</span>; }
