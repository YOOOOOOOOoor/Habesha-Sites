import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, ArrowUpRight, Ban, CalendarDays, Check, Clock3, Copy, Crown, ExternalLink, FlaskConical, Globe2, LoaderCircle, Mail, MoreHorizontal, Pencil, Plus, RotateCcw, Send, Settings, UserRound, type LucideIcon } from "lucide-react";
import { Menu } from "@base-ui/react/menu";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { cancelAdminCustomerScheduledDowngrade, cancelAdminCustomerSubscription, changeAdminCustomerBillingPeriod, fetchAdminCustomer, fetchAdminCustomerActivationLink, fetchAdminCustomerActivity, fetchAdminCustomerNotifications, fetchAdminCustomerSubscriptionHistory, fetchAdminCustomerSubscriptionSummary, reactivateAdminCustomerSubscription, recordAdminCashPayment, reissueAdminCustomerActivation, scheduleAdminCustomerDowngrade, setAdminBusinessPlusSubscription, transitionAdminCustomerAccount } from "@/features/admin/adminApi";
import { fetchAdminPlanPricing as fetchPricing } from "@/features/customer/subscriptionApi";
import { updateWebsiteStatus } from "@/features/websites/websiteApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { TestPlanStatus } from "@/features/customer/TestPlanStatus";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { AdminStatusBadge } from "@/components/admin/AdminUI";
import { IconTile } from "@/components/ui/panel";
import { getAdminActivityIcon } from "./adminDashboardModel";
import { AdminCustomerWebsiteType } from "./AdminCustomerWebsiteType";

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
const card = "min-w-0 overflow-hidden rounded-card border border-border bg-card shadow-raised";
const websiteActionClass = "inline-flex size-8 items-center justify-center rounded-control text-secondary-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 pointer-coarse:size-11";
const date = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
const shortDate = (value?: string | null) => value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Not recorded";
const innerCard = "min-w-0 overflow-hidden rounded-control border border-border bg-card";
const empty = (text: string) => <p className="rounded-control border border-dashed border-border-strong bg-surface-secondary px-5 py-6 text-center text-sm text-muted-foreground">{text}</p>;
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
type SubscriptionSummary = Awaited<ReturnType<typeof fetchAdminCustomerSubscriptionSummary>>;
/** Entitlement rows and enabled feature chips, built only from the resolved entitlements the page already loads. */
function entitlementDisplay(entitlements: NonNullable<SubscriptionSummary["entitlements"]>, ownedCount: number) {
  const values = new Map(entitlements.features.map(feature => [feature.key, feature.value]));
  const limit = (value: unknown) => value === null ? "no limit" : String(value);
  const websites = values.has("website_limit") ? `${ownedCount} owned · ${values.get("website_limit") === null ? "no limit" : `limit ${String(values.get("website_limit"))}`}` : `${ownedCount} owned`;
  const contentLimits = ([["menu_item_limit", "Menu items"], ["menu_category_limit", "Menu categories"], ["gallery_image_limit", "Gallery images"], ["team_member_limit", "Team members"]] as const).filter(([key]) => values.has(key));
  const contentLimitText = !contentLimits.length ? undefined : contentLimits.every(([key]) => values.get(key) === null) ? "No limits" : contentLimits.map(([key, label]) => `${label} ${limit(values.get(key))}`).join(" · ");
  const enabled = PLAN_ENTITLEMENT_FEATURES.filter(feature => feature.valueType === "boolean" && values.get(feature.key) === true).map(feature => feature.label);
  return { websites, contentLimitText, enabled };
}
type ActivityEvent = Awaited<ReturnType<typeof fetchAdminCustomerActivity>>["events"][number];
const publicationTone: Record<string, BadgeTone> = { published: "success", pending_approval: "warning", suspended: "danger", unpublished: "neutral" };
const paymentMethodLabels: Record<string, string> = { cbe: "CBE transfer", telebirr: "Telebirr" };
function sentenceLabel(value: string) {
  const text = value.replaceAll(/[._]+/gu, " ").replaceAll(/\s+/gu, " ").trim().toLocaleLowerCase();
  const sentence = text ? text[0]!.toLocaleUpperCase() + text.slice(1) : "Activity recorded";
  return sentence.replaceAll(/\blegacy free\b/giu, "Unpaid draft").replaceAll(/\bfree\b/giu, "Essential").replaceAll(/\bbasic\b/giu, "Professional").replaceAll(/\bpremium\b/giu, "Business Plus");
}
/** Readable label, optional detail and icon for a Recent activity row, for example "cbe payment approved" -> "Payment approved" · "CBE transfer". */
function activityDisplay(event: ActivityEvent): { label: string; detail?: string; icon: LucideIcon } {
  const label = event.label.trim();
  const paymentIcon = getAdminActivityIcon("payment", "payment");
  const planIcon = getAdminActivityIcon("plan", "plan_change");
  const customerIcon = getAdminActivityIcon("customer", "customer");
  if (event.source === "payment_submission" || event.source === "payment_review") {
    const [method = "", , ...outcome] = label.split(/\s+/u);
    return { label: event.source === "payment_submission" ? "Payment submitted" : sentenceLabel(`payment ${outcome.join(" ")}`), detail: paymentMethodLabels[method.toLowerCase()] ?? (method ? sentenceLabel(method) : undefined), icon: paymentIcon };
  }
  if (event.source === "cash_payment") return { label: "Cash payment recorded", detail: label.replace(/^Cash payment recorded:\s*/u, "") || undefined, icon: paymentIcon };
  if (event.source === "plan_request") { const match = /^Plan request: (\S+) to (\S+)$/u.exec(label); return { label: "Plan change requested", detail: match ? `${planLabel(match[1])} → ${planLabel(match[2])}` : undefined, icon: planIcon }; }
  if (event.source === "plan_decision") return { label: sentenceLabel(label), icon: planIcon };
  if (event.source === "account_audit") { const match = / account (\S+)$/u.exec(label); return { label: sentenceLabel(match ? `account ${match[1]}` : label), icon: customerIcon }; }
  if (event.source === "account_created") return { label, icon: customerIcon };
  if (event.source === "editing_access") return { label, icon: getAdminActivityIcon("team", "") };
  if (event.source === "trial_audit") return { label, icon: getAdminActivityIcon("trial", "") };
  if (event.source === "subscription_event" || event.source === "plan_assignment" || event.source === "subscription_period") return { label: label.includes("_") ? sentenceLabel(label) : label, icon: /^trial/iu.test(label) ? getAdminActivityIcon("trial", "") : planIcon };
  return { label: activityLabels[label] ?? sentenceLabel(label), icon: getAdminActivityIcon(label.replace(/\s+/u, "."), /^publication/iu.test(label) ? "publication_approval" : event.website ? "website" : "") };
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
  if (notFound) return <section className="mx-auto max-w-xl space-y-4 rounded-card border border-border bg-card shadow-raised p-6 text-center"><h1 className="text-xl font-semibold">Customer not found</h1><p className="text-sm text-muted-foreground">This customer account may have been removed or the link may be incorrect.</p><Link to="/admin/customers" className={buttonClassName({})}>Back to Customers</Link></section>;
  if (error && !detail) return <div className="space-y-4"><Link to="/admin/customers" className="font-semibold text-brass underline-offset-2 hover:underline">← Customers</Link><p role="alert" className="rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger">{error}</p><button className={buttonClassName({ variant: "secondary" })} onClick={() => { setError(""); setLoadAttempt(value => value + 1); }} type="button">Retry</button></div>;
  if (!detail) return <p role="status" className="rounded-card border border-border bg-card p-8 text-center text-sm text-muted-foreground shadow-raised">Loading customer…</p>;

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
  const businessPlusControls = (compact = false) => <BusinessPlusAccountControls
    compact={compact}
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
    <Link to="/admin/customers" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" size={15}/>Customers</Link>
    <header className="flex flex-wrap items-start justify-between gap-4 rounded-card border border-border bg-card p-5 shadow-raised sm:p-6">
      <div className="flex min-w-0 items-start gap-4">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-muted text-sm font-bold text-secondary-foreground sm:size-12">{customer.displayName.split(/\s+/u).filter(Boolean).slice(0, 2).map(part => part[0]!.toUpperCase()).join("") || <UserRound size={18}/>}</span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h1 className="break-words text-[22px] font-bold leading-tight tracking-[-0.02em]">{customer.displayName}</h1><AdminStatusBadge tone={customer.activationState === "invited" ? "warning" : customer.isActive ? "success" : "danger"}>{accountStatus}</AdminStatusBadge><Badge>{customer.planName ?? "No plan"}</Badge></div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground"><span className="inline-flex min-w-0 items-center gap-1.5 break-all"><Mail aria-hidden="true" className="shrink-0" size={14}/>{customer.email}</span><span className="inline-flex items-center gap-1.5"><UserRound aria-hidden="true" size={14}/>{acquired} customer</span><span className="inline-flex items-center gap-1.5"><CalendarDays aria-hidden="true" size={14}/>Created {date(customer.createdAt)}</span></p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{customer.activationState === "invited" && section !== "overview" && <button type="button" disabled={busy} onClick={() => void resend()} className={buttonClassName({ variant: "secondary" })}>Resend activation invitation</button>}<button type="button" disabled={busy} onClick={() => void changeAccountStatus(customer.isActive ? "suspend" : "restore")} className={buttonClassName({ variant: customer.isActive ? "destructive" : "primary" })}>{customer.isActive ? "Suspend account" : "Restore account"}</button></div>
    </header>
    <nav aria-label="Customer detail sections" className="border-b border-border"><ul className="flex gap-1 overflow-x-auto [scrollbar-width:none]">{sections.map(item => <li key={item.id} className="shrink-0"><Link aria-current={section === item.id ? "page" : undefined} className={cx("inline-flex items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", section === item.id ? "font-semibold text-foreground shadow-[inset_0_-2px_0_var(--foreground)]" : "font-medium text-muted-foreground hover:text-foreground")} to={`/admin/customers/${customer.id}?section=${item.id}`}>{item.label}{item.id === "websites" && <span aria-label={`${ownedWebsites.length} owned`} className="rounded-full bg-muted px-1.5 text-xs font-semibold tabular-nums text-secondary-foreground">{ownedWebsites.length}</span>}</Link></li>)}</ul></nav>
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="min-w-0 space-y-5">
    {section === "subscription" && <><header><h2 className="text-lg font-semibold tracking-[-0.01em]">Subscription</h2><p className="mt-1 text-sm text-muted-foreground">Manage the customer account plan, lifecycle, and subscription history.</p></header>{businessPlusControls()}</>}
    {section === "subscription" && subscriptionSummary?.subscription && subscriptionSummary.subscription.planKey !== "test_plan" && <section aria-label="Subscription management" className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><h2 className="text-[15px] font-semibold">Subscription management</h2><p className="mt-1 text-sm text-muted-foreground">Cancellation stops renewal at the current expiry. Billing changes set the next renewal period without changing current access.</p><div className="mt-4 grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4"><button type="button" disabled={busy || !canControlSubscription || subscriptionSummary.subscription.cancelAtPeriodEnd} onClick={() => void runAction(() => cancelAdminCustomerSubscription(customer.id), "Schedule cancellation at the current paid period end? Access remains through that expiry.", "Subscription cancellation scheduled.", () => void refreshSubscriptionSummary())} className={buttonClassName({ variant: "secondary", size: "sm" })}>Schedule cancellation</button><button type="button" disabled={busy || !subscriptionSummary.subscription.cancelAtPeriodEnd} onClick={() => void runAction(() => reactivateAdminCustomerSubscription(customer.id), "Reactivate renewal eligibility? A scheduled downgrade remains unchanged.", "Subscription renewal reactivated.", () => void refreshSubscriptionSummary())} className={buttonClassName({ variant: "secondary", size: "sm" })}>Reactivate renewal</button><label className="grid gap-1 text-xs text-muted-foreground">Next renewal period<select aria-label="Next renewal period" disabled={busy || !canChangeBillingPeriod} value={subscriptionSummary.subscription.renewalBillingPeriod === "annual" ? "yearly" : subscriptionSummary.subscription.renewalBillingPeriod ?? subscriptionSummary.subscription.billingPeriod ?? "monthly"} onChange={event => void runAction(() => changeAdminCustomerBillingPeriod(customer.id,event.target.value as "monthly"|"yearly"), `Set the next renewal to ${event.target.value}? Current expiry and any scheduled downgrade are preserved.`, "Next renewal billing period updated.", () => void refreshSubscriptionSummary())} className={cx(controlClassName, "min-h-9 py-2")}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>{hasPendingDowngrade ? <button type="button" disabled={busy} onClick={() => void runAction(() => cancelAdminCustomerScheduledDowngrade(customer.id), "Cancel the pending scheduled downgrade?", "Scheduled downgrade cancelled.", () => void refreshSubscriptionSummary())} className={buttonClassName({ variant: "secondary", size: "sm" })}>Cancel scheduled downgrade</button> : <label className="grid gap-1 text-xs text-muted-foreground">Schedule downgrade<select aria-label="Schedule downgrade" disabled={busy || !canScheduleDowngrade} value="" onChange={event => { const planKey = event.target.value as "free"|"basic"; if (planKey) void runAction(() => scheduleAdminCustomerDowngrade(customer.id,planKey), `Schedule downgrade to ${planLabel(planKey)} at the current expiry?`, "Scheduled downgrade created.", () => void refreshSubscriptionSummary()); }} className={cx(controlClassName, "min-h-9 py-2")}><option value="">Choose lower plan</option>{subscriptionSummary.subscription.planKey === "basic" && <option value="free">Essential</option>}{subscriptionSummary.subscription.planKey === "premium" && <><option value="basic">Professional</option><option value="free">Essential</option></>}</select></label>}</div>{subscriptionSummary.subscription.cancelAtPeriodEnd && <p className="mt-2 text-sm text-muted-foreground">Cancellation and scheduled downgrade are independent settings.</p>}</section>}

    {section === "overview" && <div className="space-y-4">
      {customer.activationState === "invited" && <section aria-label="Account activation" className={card}>
        <CardHead title="Account activation" description={<>{accountStatus} · {activationLinkStatus === "used" ? "Setup complete; link used" : activationLinkStatus === "active" && activationRemainingMs > 0 ? "Activation link active" : activationLinkStatus === "expired" || activationLinkStatus === "active" ? "Activation link expired" : activationLinkStatus === "revoked" ? "Activation link revoked or replaced" : "Activation link unavailable; generate a replacement"}</>} actions={<button type="button" disabled={busy} onClick={() => void resend()} className={buttonClassName({ variant: "secondary", size: "sm" })}><Send aria-hidden="true" size={14}/>Resend invitation</button>}/>
        <div className="space-y-2 px-4 py-3.5 sm:px-5">
          {activationLinkError && <p role="alert" className="text-sm text-danger">{activationLinkError}</p>}
          {activationLink && activationLinkStatus === "active" && activationRemainingMs > 0 && <>
            <p className="text-xs font-medium text-muted-foreground">Current 72-hour setup link</p>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center"><a href={activationLink} className="min-w-0 flex-1 truncate rounded-control border border-border bg-surface-secondary px-3 py-2 font-mono text-xs text-brass underline-offset-2 hover:underline">{activationLink}</a><button type="button" onClick={() => void copyActivationLink()} className={buttonClassName({ variant: "secondary", size: "sm", className: "shrink-0 self-start sm:self-auto" })}><Copy aria-hidden="true" size={14}/>Copy link</button></div>
            <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground"><Clock3 aria-hidden="true" size={14}/>Expires {date(activationExpiresAt)} · <span className="font-semibold tabular-nums text-foreground">{activationRemainingText}</span> remaining</p>
          </>}
          {activationExpiresAt && (activationLinkStatus !== "active" || activationRemainingMs <= 0) && <p className="text-sm text-muted-foreground">{activationLinkStatus === "used" ? "This link was used" : activationLinkStatus === "revoked" ? "This link was revoked or replaced" : "This link expired"}. Link validity ended {date(activationExpiresAt)}.</p>}
          {!activationLinkError && !activationExpiresAt && activationLinkStatus !== "active" && <p className="text-sm text-muted-foreground">Resend the invitation to issue a new 72-hour setup link.</p>}
        </div>
      </section>}

      <section aria-label="Subscription" className={card}>
        <CardHead title="Subscription" description="Current plan and lifecycle" actions={subscriptionSummary?.subscription && <StatusBadge status={subscriptionSummary.subscription.status}/>}/>
        {!subscriptionSummary ? <p role={subscriptionError ? "alert" : "status"} className="px-4 py-4 text-sm text-muted-foreground sm:px-5">{subscriptionError || "Loading subscription details…"}</p> : <div className="px-4 py-4 sm:px-5">
          {subscriptionSummary.subscription ? <dl className="grid gap-y-2.5"><SummaryRow label="Plan" value={subscriptionSummary.subscription.planName}/><SummaryRow label="Billing period" value={readable(subscriptionSummary.subscription.billingPeriod)}/><SummaryRow label="Renews or expires" value={`${shortDate(subscriptionSummary.subscription.expiresAt)}${subscriptionSummary.subscription.cancelAtPeriodEnd ? " · cancellation scheduled" : ""}`}/><SummaryRow label="Started" value={shortDate(subscriptionSummary.subscription.startedAt)}/></dl> : <p className="text-sm text-muted-foreground">No canonical subscription record is available for this account.</p>}
          {subscriptionSummary.entitlements && (() => { const entitlements = entitlementDisplay(subscriptionSummary.entitlements, ownedWebsites.length); return <div className="mt-4 border-t border-border pt-4"><h3 className="text-[13px] font-semibold">Effective entitlements</h3><dl className="mt-3 grid gap-y-2.5"><SummaryRow label="Websites" value={entitlements.websites}/>{entitlements.contentLimitText && <SummaryRow label="Menu, gallery, team" value={entitlements.contentLimitText}/>}</dl>{entitlements.enabled.length ? <ul aria-label="Enabled features" className="mt-3 flex flex-wrap gap-2">{entitlements.enabled.map(label => <li key={label} className="inline-flex items-center gap-1.5 rounded-control border border-border bg-card px-2 py-1 text-xs font-medium text-secondary-foreground"><Check aria-hidden="true" className="text-success" size={13}/>{label}</li>)}</ul> : <p className="mt-3 text-xs text-muted-foreground">No additional features enabled.</p>}</div>; })()}
        </div>}
      </section>

      <section aria-label="Quick account management" className={card}>
        <CardHead title="Quick account management" description="Test Plan status and Business Plus controls"/>
        <div className="grid min-w-0 gap-3 p-4 sm:p-5">
        <article aria-label="Test Plan account status" className={innerCard}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5"><div className="flex min-w-0 items-center gap-3"><IconTile size="sm"><FlaskConical size={15}/></IconTile><h3 className="text-[15px] font-semibold">Test Plan · free, ten minutes</h3></div>{subscriptionSummary?.testPlanGrant ? <AdminStatusBadge tone="neutral">Used</AdminStatusBadge> : <AdminStatusBadge dot={false} tone="neutral">Self-activation only</AdminStatusBadge>}</div>
          <div className="px-4 py-2.5">{subscriptionSummary?.testPlanGrant ? <><p className="text-[13px] leading-5 text-muted-foreground">One-time access already used. It cannot be activated again.</p><TestPlanStatus className="mt-3" startedAt={subscriptionSummary.testPlanGrant.grantedAt} expiresAt={subscriptionSummary.testPlanGrant.expiresAt}/></> : <p className="text-[13px] leading-5 text-muted-foreground">Customer self-activation only. Admins can view its subscription and history but cannot activate or approve it.</p>}</div>
        </article>
        {businessPlusControls(true)}
        </div>
      </section>

      <section aria-label="Owned websites" className={card}>
        <CardHead title="Owned websites" description={`Websites where ${customer.displayName} is the Owner`} actions={<><Link className={buttonClassName({ variant: "ghost", size: "sm" })} to={`/admin/customers/${customer.id}?section=websites`}>Manage all<ArrowUpRight aria-hidden="true" size={14}/></Link><Link className={buttonClassName({ variant: "secondary", size: "sm" })} to="/admin/websites/new"><Plus aria-hidden="true" size={14}/>Create website</Link></>}/>
        {ownedWebsites.length ? <ul>{ownedWebsites.map(website => { const live = website.published && website.lifecycleState === "active"; return <li key={website.id} className="flex min-w-0 items-center gap-3 border-t border-border px-4 py-3 first:border-t-0 sm:px-5">
          <IconTile><Globe2 size={16}/></IconTile>
          <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-semibold">{website.businessName || website.slug}</p><p className="mt-0.5 flex min-w-0 items-center gap-x-1.5 text-xs text-muted-foreground"><span className="truncate">{live ? getPublicWebsiteUrl(website.slug).replace(/^https?:\/\//u, "") : `/${website.slug}`}</span>{website.lifecycleState !== "active" && <><span aria-hidden="true">·</span><span className="shrink-0">{lifecycleLabel[website.lifecycleState] ?? readable(website.lifecycleState)}</span></>}<span className="sr-only">{website.membershipRole !== "owner" ? ` · ${readable(website.membershipRole)}` : " · Owner"}</span></p></div>
          <AdminStatusBadge className="shrink-0" tone={publicationTone[website.publicationState] ?? "neutral"}>{publicationLabel[website.publicationState] ?? readable(website.publicationState)}</AdminStatusBadge>
          <OwnedWebsiteMenu website={website} pending={pendingWebsiteId === website.id} onStatusChange={() => void toggleOwnedWebsiteStatus(website)}/>
        </li>; })}</ul> : <div className="p-4 sm:p-5">{empty("This customer account has no Owner memberships.")}</div>}
      </section>

      <section aria-label="Recent activity" className={card}>
        <CardHead title="Recent activity" description="Five latest events recorded for this customer." actions={<Link className={buttonClassName({ variant: "secondary", size: "sm" })} to={`/admin/customers/${customer.id}?section=activity`}>View all activity<ArrowUpRight aria-hidden="true" size={14}/></Link>}/>
        {activityLoading ? <p role="status" className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Loading recent activity…</p> : activityError ? <p role="alert" className="px-4 py-4 text-sm text-danger sm:px-5">{activityError} <button type="button" onClick={() => setActivityRefresh(value => value + 1)} className="ml-2 underline">Retry</button></p> : activityResult?.events.length ? <ol>{activityResult.events.slice(0,5).map(event => { const display = activityDisplay(event); const EventIcon = display.icon; return <li key={event.id} className="flex min-w-0 items-start gap-3 border-t border-border px-4 py-3 first:border-t-0 sm:px-5"><IconTile size="sm"><EventIcon size={15}/></IconTile><div className="min-w-0 flex-1"><p className="text-[13px] leading-5 text-foreground"><span className="font-semibold">{display.label}</span>{display.detail && <span className="text-muted-foreground"> · {display.detail}</span>}</p><p className="mt-0.5 text-xs leading-5 text-muted-foreground"><time dateTime={event.occurredAt}>{date(event.occurredAt)}</time> · {event.actor ?? "Actor not recorded"}{event.reason ? ` · ${event.reason}` : ""}{event.website && <> · <Link className="font-semibold text-brass underline-offset-2 hover:underline" to={`/admin/websites/${event.website.id}/settings`}>Website /{event.website.slug}</Link></>}</p></div></li>; })}</ol> : <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">No recorded activity.</p>}
      </section>
    </div>}

    {section === "websites" && <section className="space-y-5">
      <article className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><div><h2 className="text-[15px] font-semibold">Owned websites</h2><p className="mt-1 text-sm text-muted-foreground">Each site shows its own lifecycle and publication state. Subscription data is account-wide in the current billing model.</p></div>{ownedWebsites.length ? <div className="mt-4 grid gap-3 xl:grid-cols-2">{ownedWebsites.map(website => <WebsiteCard key={website.id} website={website} accountPlan={`${customer.planName} · ${subscriptionStatus}`}/>)}</div> : <div className="mt-4">{empty("No website is currently owned by this customer.")}</div>}</article>
      <article className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><h2 className="text-[15px] font-semibold">Editor and Viewer memberships</h2><p className="mt-1 text-sm text-muted-foreground">These memberships do not make the customer an Owner or assign their subscription to those websites.</p>{memberWebsites.length ? <div className="mt-4 grid gap-3 xl:grid-cols-2">{memberWebsites.map(website => <WebsiteCard key={website.id} website={website}/>)}</div> : <div className="mt-4">{empty("This customer has no Editor or Viewer memberships on other websites.")}</div>}</article>
    </section>}


    {section === "subscription" && <section className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-[15px] font-semibold">Subscription overview</h2><p className="mt-1 text-sm text-muted-foreground">Current account plan and recorded billing dates.</p></div>{subscriptionSummary?.subscription && <StatusBadge status={subscriptionSummary.subscription.status}/>}</div>{!subscriptionSummary ? <p role={subscriptionError ? "alert" : "status"} className="mt-3 text-sm text-muted-foreground">{subscriptionError || "Loading canonical subscription details…"}</p> : <>{subscriptionSummary.subscription ? <><dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Info label="Canonical status" value={readable(subscriptionSummary.subscription.status, subscriptionLabel)}/><Info label="Current plan" value={subscriptionSummary.subscription.planName}/><Info label="Billing period" value={readable(subscriptionSummary.subscription.billingPeriod) }/><Info label="Period started" value={date(subscriptionSummary.subscription.startedAt)}/><Info label="Period expiry" value={date(subscriptionSummary.subscription.expiresAt)}/><Info label="Renewal preference" value={readable(subscriptionSummary.subscription.renewalBillingPeriod) }/><Info label="Grace period" value={subscriptionSummary.subscription.status === "grace" && subscriptionSummary.subscription.expiresAt ? `Through ${date(new Date(new Date(subscriptionSummary.subscription.expiresAt).getTime() + 7 * 86400000).toISOString())}` : "Not active"}/><Info label="Cancellation" value={subscriptionSummary.subscription.cancelAtPeriodEnd ? `Scheduled${subscriptionSummary.subscription.cancellationRequestedAt ? ` · ${date(subscriptionSummary.subscription.cancellationRequestedAt)}` : ""}` : "Not scheduled"}/><Info label="Scheduled downgrade" value={subscriptionSummary.subscription.scheduledDowngradePlanKey ? subscriptionSummary.subscription.scheduledDowngradeAppliedAt ? `Applied · ${subscriptionSummary.subscription.scheduledDowngradePlanKey} · ${date(subscriptionSummary.subscription.scheduledDowngradeAppliedAt)}` : `Pending · ${subscriptionSummary.subscription.scheduledDowngradePlanKey} · ${date(subscriptionSummary.subscription.scheduledDowngradeAt)}` : "None"}/><Info label="Subscription source" value={sourceLabel(subscriptionSummary.subscription.provenance)}/></dl></> : <p className="mt-3 text-sm text-muted-foreground">No canonical subscription record is available for this account.</p>}{subscriptionSummary.entitlements && <div className="mt-5 border-t border-border pt-4"><h3 className="text-sm font-semibold">Effective entitlements · {subscriptionSummary.entitlements.planName}</h3><dl className="mt-3 grid gap-3 sm:grid-cols-2">{subscriptionSummary.entitlements.features.map(feature => <div key={feature.key} className="rounded-control bg-surface-secondary p-3 text-sm"><dt className="font-medium">{readable(feature.key)}</dt><dd className="mt-1 text-muted-foreground">{typeof feature.value === "boolean" ? feature.value ? "Enabled" : "Disabled" : feature.value === null ? "Unlimited" : String(feature.value)} · {sourceLabel(feature.source)}</dd></div>)}</dl></div>}</>}</section>}

    {section === "subscription" && <section className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><h2 className="text-[15px] font-semibold">Subscription periods and lifecycle history</h2><p className="mt-1 text-sm text-muted-foreground">Immutable subscription periods, billing snapshots, and lifecycle events.</p>{!subscriptionHistory && !historyError ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading subscription history…</p> : historyError ? <p role="alert" className="mt-4 text-sm text-danger">{historyError}</p> : subscriptionHistory?.events.length ? <ol className="mt-4 divide-y divide-border">{subscriptionHistory.events.map(event => <li key={`${event.source}-${event.id}`} className="py-3"><p className="font-medium">{event.description}{event.planName ? ` · ${event.planName}` : ""}{event.billingPeriod ? ` · ${readable(event.billingPeriod)}` : ""}</p><p className="mt-1 text-sm text-muted-foreground">{date(event.occurredAt)}{event.effectiveAt ? ` · Effective ${date(event.effectiveAt)}` : ""}{event.subscriptionPeriod ? ` · Period ${date(event.subscriptionPeriod.startedAt)} to ${date(event.subscriptionPeriod.endsAt)} · ${sourceLabel(event.subscriptionPeriod.sourceKind)}` : ""}{event.trial ? ` · Trial ${date(event.trial.startedAt)} to ${date(event.trial.expiresAt)}` : ""}</p>{event.detail && <p className="mt-1 text-sm text-muted-foreground">{event.detail}</p>}</li>)}</ol> : <div className="mt-4">{empty("No subscription history has been recorded.")}</div>}{subscriptionHistory?.hasNext && <p className="mt-4 text-sm text-muted-foreground">Showing the 50 most recent events.</p>}</section>}


    {(section === "subscription" || section === "payments") && <section className="space-y-5">
      {section === "subscription" && <><article className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><h2 className="text-[15px] font-semibold">Customer account subscription</h2><p className="mt-1 text-sm text-muted-foreground">One account-level assignment currently governs the customer’s owned websites. Historical payment amounts and terms are shown as recorded.</p><div className="mt-4 grid gap-4 sm:grid-cols-3"><Info label="Plan" value={customer.planName ?? "No assigned plan"}/><Info label="Status" value={subscriptionStatus}/><Info label="Assigned" value={date(customer.assignmentDate)}/></div>{detail.assignmentHistory.length ? <ul className="mt-4 space-y-2 border-t border-border pt-4">{detail.assignmentHistory.map(event => <li key={event.id} className="text-sm">{planLabel(event.previousPlanKey)} → {planLabel(event.newPlanKey)} · {event.admin || "System"} · {date(event.occurredAt)} · {event.reason}</li>)}</ul> : <div className="mt-4">{empty("No plan assignment history.")}</div>}{detail.planChanges.length > 0 && <div className="mt-5"><h3 className="text-sm font-semibold">Plan requests</h3><ul className="mt-2 space-y-2">{detail.planChanges.map(request => <li key={request.id} className="rounded-control bg-surface-secondary p-3 text-sm">{planLabel(request.currentPlanKey)} → {planLabel(request.requestedPlanKey)} · {readable(request.status)} · {date(request.createdAt)}{request.reason ? ` · ${request.reason}` : ""}</li>)}</ul></div>}</article>
      </>}{section === "payments" && <><article className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><h2 className="text-[15px] font-semibold">Verified cash payments</h2><p className="mt-1 text-sm text-muted-foreground">Administrative cash entries apply to this customer account.</p>{detail.cashPayments.length ? <ul className="mt-4 divide-y divide-border">{detail.cashPayments.map(payment => <li key={payment.id} className="py-3 text-sm"><p className="font-medium">{planLabel(payment.planKey)} · {payment.currency} {payment.amount} · {date(payment.paidAt)}</p><p className="mt-1 text-muted-foreground">Recorded by {payment.admin}{payment.reference ? ` · Ref ${payment.reference}` : ""}{payment.note ? ` · ${payment.note}` : ""}</p></li>)}</ul> : <div className="mt-4">{empty("No administrative cash payments have been recorded.")}</div>}
        <details className="mt-5 border-t border-border pt-4"><summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold"><span>Record administrative cash payment</span><span className="text-sm font-normal text-muted-foreground">Use a configured plan price and record a verified payment</span></summary><p className="mt-2 text-sm text-muted-foreground">Uses the configured current price and existing activation rules. Historical payment rows remain unchanged.</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><select aria-label="Cash plan and price" className={cx(controlClassName, "min-h-9")} value={priceId} onChange={event => { setPriceId(event.target.value); setCashRecorded(false); }}><option value="">Select configured plan price</option>{pricing?.prices.filter(price => price.isActive).map(price => <option key={price.id} value={price.id}>{planLabel(price.planKey)} · {price.currency} {price.amount} / {price.billingPeriod}</option>)}</select><input aria-label="Cash payment date" type="date" className={cx(controlClassName, "min-h-9")} value={paidAt} onChange={event => { setPaidAt(event.target.value); setCashRecorded(false); }}/><input aria-label="Optional cash reference" className={cx(controlClassName, "min-h-9")} placeholder="Optional reference" value={reference} onChange={event => { setReference(event.target.value); setCashRecorded(false); }}/><input aria-label="Optional administrative note" className={cx(controlClassName, "min-h-9 sm:col-span-2")} placeholder="Optional note" value={note} onChange={event => { setNote(event.target.value); setCashRecorded(false); }}/></div><button disabled={!selectedPrice || busy} onClick={() => void runAction(recordCash, `Record ${selectedPrice?.currency ?? ""} ${selectedPrice?.amount ?? ""} cash and activate this account subscription?`, "Cash payment recorded and account subscription updated.", () => setCashRecorded(true))} className={buttonClassName({ className: "mt-3" })}>Record verified payment</button>{cashRecorded && <button type="button" onClick={() => { cashOperationRef.current = null; try { sessionStorage.removeItem(`admin-cash-payment:${customer.id}`); } catch { /* A fresh operation will still receive a new in-memory key. */ } setPaidAt(""); setReference(""); setNote(""); setCashRecorded(false); }} className={buttonClassName({ variant: "secondary", className: "ml-2 mt-3" })}>Start a new cash payment</button>}</details>
      </article>
      <article className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6"><h2 className="text-[15px] font-semibold">CBE and Telebirr payment requests</h2><p className="mt-1 text-sm text-muted-foreground">Requests are associated with the customer account; this schema does not associate payment history with an individual website.</p>{detail.payments.length ? <ul className="mt-4 divide-y divide-border border-t border-border">{detail.payments.map(payment => <li key={payment.id} className="grid min-w-0 gap-1.5 py-3.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto]"><Link className="font-semibold text-brass underline-offset-2 hover:underline" to={`/admin/payments?paymentId=${payment.id}`}>{planLabel(payment.planKey)} · {readable(payment.billingPeriod)} · {readable(payment.method)} · {payment.currency} {payment.amount} · {readable(payment.status)}<ArrowUpRight className="ml-1 inline" size={14}/></Link><StatusBadge status={payment.status}/><p className="mt-1 text-muted-foreground">Submitted {date(payment.submittedAt)}{payment.reviewedAt ? ` · Reviewed ${date(payment.reviewedAt)}` : ""}{payment.reviewedBy ? ` by ${payment.reviewedBy}` : ""}</p><p className="text-muted-foreground">Transaction reference: {payment.transactionReference}</p><p className="text-muted-foreground">Receipt {payment.hasReceipt === false ? "not attached" : "available in protected payment details"}</p>{payment.rejectionReason && <p className="mt-1 text-danger">Rejection reason: {payment.rejectionReason}</p>}</li>)}</ul> : <div className="mt-4">{empty("No digital payment requests.")}</div>}</article>
      </>}</section>}

    {section === "activity" && <section className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6">
      <h2 className="text-[15px] font-semibold">Customer activity</h2><p className="mt-1 text-sm text-muted-foreground">Chronological activity and audit records available for this customer.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">Search<input aria-label="Search customer activity" value={activitySearch} onChange={event => { setActivitySearch(event.target.value); setActivityPage(0); }} className={cx(controlClassName, "min-h-9")} placeholder="Description, actor, or reason"/></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">Category<select aria-label="Filter customer activity by category" value={activityCategory} onChange={event => { setActivityCategory(event.target.value); setActivityPage(0); }} className={cx(controlClassName, "min-h-9")}><option value="all">All categories</option>{(activityResult?.categories ?? []).map(category => <option key={category} value={category}>{readable(category)}</option>)}</select></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">From<input aria-label="Activity from date" type="date" value={activityFrom} onChange={event => { setActivityFrom(event.target.value); setActivityPage(0); }} className={cx(controlClassName, "min-h-9")}/></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">To<input aria-label="Activity to date" type="date" value={activityTo} onChange={event => { setActivityTo(event.target.value); setActivityPage(0); }} className={cx(controlClassName, "min-h-9")}/></label>
      </div>
      {activityError && <p role="alert" className="mt-4 rounded-control border border-danger/25 bg-danger-soft p-3 text-sm text-danger">{activityError} <button type="button" className="ml-2 underline" onClick={() => setActivityRefresh(value => value + 1)}>Retry</button></p>}
      {activityLoading ? <p role="status" className="mt-5 text-sm text-muted-foreground">Loading customer activity…</p> : activityError ? null : activityResult?.events.length ? <ol className="mt-5 divide-y divide-border">{activityResult.events.map(event => <li key={event.id} className="grid gap-1.5 py-4"><p className="text-sm font-semibold">{(() => { const display = activityDisplay(event); return <>{display.label}{display.detail && <span className="font-normal text-muted-foreground"> · {display.detail}</span>}</>; })()}</p><p className="text-sm text-muted-foreground"><time dateTime={event.occurredAt}>{date(event.occurredAt)}</time><span className="px-1.5">·</span>{event.actor ?? "Actor not recorded"}{event.reason ? <><span className="px-1.5">·</span>{event.reason}</> : null}</p>{event.website && <Link className="w-fit text-sm font-semibold text-brass underline-offset-2 hover:underline" to={`/admin/websites/${event.website.id}/settings`}>Website /{event.website.slug}</Link>}</li>)}</ol> : <div className="mt-4">{empty("There is no activity matching these filters.")}</div>}
      {activityResult && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm"><span className="text-muted-foreground">{activityResult.totalItems} events · Page {activityResult.page} of {Math.max(1, activityResult.totalPages)}</span><div className="flex gap-2"><button type="button" disabled={!activityResult.hasPrevious || activityLoading} onClick={() => setActivityPage(page => Math.max(0, page - 1))} className={buttonClassName({ variant: "secondary" })}>Previous</button><button type="button" disabled={!activityResult.hasNext || activityLoading} onClick={() => setActivityPage(page => page + 1)} className={buttonClassName({ variant: "secondary" })}>Next</button></div></div>}
    </section>}
        {section === "notifications" && <AdminCustomerNotifications customerId={customer.id}/>}
      </div>
      <aside aria-label="Customer summary and sections" className="min-w-0 space-y-5 lg:sticky lg:top-20 lg:self-start">
        {(section === "overview" || section === "subscription") && <AdminCustomerWebsiteType customerId={customer.id}/>}
        <section aria-label="Customer summary" className={card}><CardHead title="Customer summary"/><dl className="grid gap-y-2.5 px-4 py-4 sm:px-5"><SummaryRow label="Account" value={accountStatus}/><SummaryRow label="Plan" value={customer.planName ?? "No plan"}/><SummaryRow label="Subscription" value={subscriptionStatus}/><SummaryRow label="Source" value={acquired}/><SummaryRow label="Owned websites" value={String(ownerMembershipCount)}/><SummaryRow label="Payment requests" value={String(paymentCounts.total)}/><SummaryRow label="Customer since" value={shortDate(customer.createdAt)}/></dl></section>
        {section === "overview" && <section aria-label="Editor and Viewer memberships" className={card}>
          <CardHead title="Editor and Viewer memberships" description="Websites owned by others"/>
          {memberWebsites.length ? <ul>{memberWebsites.map(website => <li key={website.id} className="flex min-w-0 items-center gap-3 border-t border-border px-4 py-3 first:border-t-0 sm:px-5"><IconTile size="sm"><Globe2 size={15}/></IconTile><div className="min-w-0 flex-1"><p className="truncate text-[13px] font-semibold">{website.businessName || website.slug}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">/{website.slug}</p></div><AdminStatusBadge className="shrink-0" dot={false} tone="neutral">{readable(website.membershipRole)}</AdminStatusBadge></li>)}</ul> : <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">No memberships</p>}
        </section>}
      </aside>
    </div>
  </main>;
}

type BusinessPlusAccountControlsProps = {
  compact?: boolean;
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

function BusinessPlusAccountControls({ compact = false, customer, summary, summaryError, expiryDate, expiryTime, reason, busy, onExpiryDateChange, onExpiryTimeChange, onReasonChange, onGrant, onDeactivate }: BusinessPlusAccountControlsProps) {
  const subscription = summary?.subscription;
  const existingGrant = subscription?.planKey === "premium" && subscription.billingPeriod === null;
  const canDeactivate = ["active", "grace", "expired"].includes(customer.subscriptionState ?? "");
  return <article aria-label="Business Plus account controls" className={cx(compact ? innerCard : card, "@container")}>
    <div className={cx("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border", compact ? "px-4 py-2.5" : "px-4 py-3 sm:px-5")}>
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-3"><IconTile size="sm" tone="accent"><Crown size={15}/></IconTile><div className="min-w-0"><h3 className="text-[15px] font-semibold">Business Plus account controls</h3><p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">Granting assigns Business Plus immediately and records a permanent expiry. Existing subscription and payment history is preserved.</p></div></div>
      <p className="shrink-0 pt-0.5 text-[13px] text-muted-foreground">Current plan: <strong className="font-semibold text-foreground">{subscription?.planName ?? customer.planName ?? "No plan"}</strong><span className="px-1.5">·</span>Lifecycle: {readable(customer.subscriptionState ?? subscription?.status, subscriptionLabel)}</p>
    </div>
    <div className={compact ? "px-4 py-3" : "px-4 py-3.5 sm:px-5"}>
    {!summary ? <p className="text-sm text-muted-foreground" role={summaryError ? "alert" : "status"}>{summaryError || "Loading subscription details…"}</p> : existingGrant ? <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="text-[13px] font-semibold">Manually granted Business Plus</span><StatusBadge status={customer.subscriptionState ?? subscription?.status ?? "active"}/></div><p className="mt-1 text-[13px] text-muted-foreground">Business Plus expiry (read-only): <strong className="font-semibold text-foreground">{date(subscription?.expiresAt)}</strong></p></div>
      {canDeactivate && <button disabled={busy} onClick={onDeactivate} className={buttonClassName({ variant: "destructive", size: "sm", className: "shrink-0" })} type="button">Deactivate Business Plus</button>}</div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">This expiry is permanent and cannot be edited or reset. The existing seven-day grace period applies after expiry.</p>
    </> : <>
      <div className="grid gap-3 @md:grid-cols-2 @2xl:grid-cols-[minmax(0,10rem)_minmax(0,8rem)_minmax(0,1fr)_auto] @2xl:items-end"><label className="grid min-w-0 gap-1.5 text-xs font-semibold text-secondary-foreground">Expiry date<input aria-label="Business Plus expiry date" type="date" value={expiryDate} onChange={event => onExpiryDateChange(event.target.value)} className={cx(controlClassName, "min-h-9")} disabled={busy}/></label><label className="grid min-w-0 gap-1.5 text-xs font-semibold text-secondary-foreground">Expiry time<input aria-label="Business Plus expiry time" type="time" value={expiryTime} onChange={event => onExpiryTimeChange(event.target.value)} className={cx(controlClassName, "min-h-9")} disabled={busy}/></label><label className="grid min-w-0 gap-1.5 text-xs font-semibold text-secondary-foreground @md:col-span-2 @2xl:col-span-1">Audit reason<input type="text" value={reason} onChange={event => onReasonChange(event.target.value)} maxLength={500} required className={cx(controlClassName, "min-h-9")} disabled={busy}/></label><button disabled={busy || !expiryDate || !expiryTime || !reason.trim()} onClick={onGrant} className={buttonClassName({ className: "w-full @md:col-span-2 @md:w-auto @md:justify-self-end @2xl:col-span-1" })} type="button">Grant Business Plus</button></div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">Expiry is required, must be in the future, and cannot be edited, extended, or reset after the grant. At expiry the existing seven-day grace period applies.</p>
    </>}
    </div>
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
  return <section aria-label="Customer notification history" className="rounded-card border border-border bg-card shadow-raised p-5 sm:p-6">
    <h2 className="text-[15px] font-semibold">Customer notification history</h2><p className="mt-1 text-sm text-muted-foreground">Read-only in-app notifications for this customer.</p>
    {error && <p className="mt-4 rounded-control border border-danger/25 bg-danger-soft p-3 text-sm text-danger" role="alert">{error} <button className="ml-2 underline" onClick={() => setReload(value => value + 1)} type="button">Retry</button></p>}
    {loading ? <p className="mt-4 text-sm text-muted-foreground" role="status">Loading customer notifications…</p> : !error && !result?.notifications.length ? <p className="mt-4 text-sm text-muted-foreground">No notifications recorded.</p> : !error && result && <>
      <ol className="mt-5 divide-y divide-border">{result.notifications.map(item => <li className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start" key={item.id}>
        <div className="flex min-w-0 flex-wrap items-center gap-2"><p className="break-words font-semibold">{item.title}</p><span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${item.readAt ? "bg-muted text-muted-foreground" : "bg-warning-soft text-warning"}`}>{item.readAt ? "Read" : "Unread"}</span></div>
        <p className="rounded-control bg-surface-secondary p-3 text-sm leading-6 text-secondary-foreground sm:col-span-2">{item.message}</p>
        <p className="text-xs text-muted-foreground">Created {date(item.createdAt)}{item.readAt ? <> <span className="px-1">·</span>Read {date(item.readAt)}</> : null}</p>
      </li>)}</ol>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm"><span className="text-muted-foreground">{result.total} notifications · Page {page + 1} of {Math.max(1, Math.ceil(result.total / 10))}</span><div className="flex gap-2"><button className={buttonClassName({ variant: "secondary" })} disabled={page === 0 || loading} onClick={() => setPage(value => Math.max(0, value - 1))} type="button">Previous</button><button className={buttonClassName({ variant: "secondary" })} disabled={(page + 1) * 10 >= result.total || loading} onClick={() => setPage(value => value + 1)} type="button">Next</button></div></div>
    </>}
  </section>;
}

const menuItemClass = "flex min-h-9 w-full cursor-default select-none items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm text-foreground outline-none data-[highlighted]:bg-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 pointer-coarse:min-h-11";
/** One "…" menu per owned website, holding the row's existing actions. Suspending still asks for confirmation and an audit reason. */
function OwnedWebsiteMenu({ website, pending, onStatusChange }: { website: Detail["websites"][number]; pending: boolean; onStatusChange: () => void }) {
  const live = website.published && website.lifecycleState === "active";
  const suspended = website.status === "suspended";
  return <Menu.Root>
    <Menu.Trigger aria-label={`Actions for ${website.businessName || website.slug}`} className={cx(websiteActionClass, "shrink-0 data-[popup-open]:bg-muted")}>{pending ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={16}/> : <MoreHorizontal aria-hidden="true" size={16}/>}</Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner align="end" className="z-50 outline-none" sideOffset={4}>
        <Menu.Popup className="min-w-56 rounded-control border border-border bg-popover p-1 text-popover-foreground shadow-overlay outline-none">
          {live
            ? <Menu.LinkItem className={menuItemClass} href={getPublicWebsiteUrl(website.slug)} rel="noreferrer" target="_blank"><ExternalLink aria-hidden="true" className="text-muted-foreground" size={15}/>Open public site</Menu.LinkItem>
            : <Menu.Item className={menuItemClass} disabled><ExternalLink aria-hidden="true" className="text-muted-foreground" size={15}/><span className="grid">Open public site<span className="text-xs text-muted-foreground">{website.published ? "Site unavailable" : "Not published"}</span></span></Menu.Item>}
          <Menu.LinkItem className={menuItemClass} closeOnClick render={<Link to={`/admin/websites/${website.id}/settings`}/>}><Settings aria-hidden="true" className="text-muted-foreground" size={15}/><span className="grid">Settings<span className="text-xs text-muted-foreground">Configure website settings</span></span></Menu.LinkItem>
          <Menu.LinkItem className={menuItemClass} closeOnClick render={<Link to={`/admin/websites/${website.id}/editor`}/>}><Pencil aria-hidden="true" className="text-muted-foreground" size={15}/><span className="grid">Preview or edit<span className="text-xs text-muted-foreground">Open the website editor</span></span></Menu.LinkItem>
          <Menu.Separator className="my-1 h-px bg-border"/>
          <Menu.Item className={cx(menuItemClass, !suspended && "text-danger data-[highlighted]:bg-danger-soft")} disabled={pending} onClick={onStatusChange}>{suspended ? <RotateCcw aria-hidden="true" size={15}/> : <Ban aria-hidden="true" size={15}/>}<span className="grid">{pending ? "Updating website status…" : suspended ? "Reactivate website" : "Suspend website"}<span className="text-xs text-muted-foreground">Requires confirmation and an audit reason</span></span></Menu.Item>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}

function WebsiteCard({ website, accountPlan }: { website: Detail["websites"][number]; accountPlan?: string }) {
  return <article className="min-w-0 rounded-card border border-border bg-card p-4 sm:p-5">
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="break-words text-sm font-semibold">{website.businessName || website.slug}</p><p className="mt-1 break-all text-sm text-muted-foreground">/{website.slug}</p></div>
      <span className="shrink-0 rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-semibold">{readable(website.membershipRole)}</span>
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
      <Link className={buttonClassName({ variant: "secondary" })} to={`/admin/websites/${website.id}/settings`}>Website details<ArrowUpRight size={14}/></Link>
      <Link className={buttonClassName({ variant: "secondary" })} to={`/admin/websites/${website.id}/editor`}>Admin preview<ArrowUpRight size={14}/></Link>
    </div>
  </article>;
}
function CardHead({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) { return <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-3.5 sm:px-5"><div className="min-w-0"><h2 className="text-[15px] font-semibold">{title}</h2>{description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}</div>{actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}</div>; }
function SummaryRow({ label, value, className }: { label: string; value: string; className?: string }) { return <div className={cx("grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] items-baseline gap-3", className)}><dt className="text-[13px] text-muted-foreground">{label}</dt><dd className="min-w-0 break-words text-[13px] font-medium text-foreground">{value || "—"}</dd></div>; }
function SummaryMetric({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm font-medium text-foreground">{value}</dd></div>; }
function Info({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm font-medium">{value || "—"}</dd></div>; }
function StatusBadge({ status }: { status: string }) { const normalized = status.toLowerCase(); const tone: BadgeTone = normalized === "active" || normalized === "approved" ? "success" : normalized === "pending" || normalized === "grace" || normalized === "awaiting_payment" ? "warning" : normalized === "expired" || normalized === "cancelled" || normalized === "rejected" || normalized === "manually_deactivated" ? "danger" : "neutral"; return <AdminStatusBadge className="capitalize" tone={tone}>{readable(status)}</AdminStatusBadge>; }
