import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp, CircleMinus, LifeBuoy, Receipt } from "lucide-react";
import { ACCOUNT_CATEGORY_LABELS, AccountCategoryKeySchema, type AccountCategoryKey, type CustomerAccountCategory, type CustomerSubscriptionHistoryResponse, type CustomerSubscriptionSummary, type CustomerTemporaryLimit, type CustomerWebsiteTypes, type PaymentRequest, type PlanChangeRequest, type PlanKey, type PublicPlanInformation } from "@habesha/contracts";
import { fetchCustomerWebsiteTypes } from "@/features/customer/websiteTypes";
import { accountPricing, accountTypeBadge, bestYearlySaving, paymentWebsiteType, planYearlySaving, renewalPriceChange, temporaryLimitTag, temporaryLimitText, websiteTypePricing, type CatalogPeriod } from "@/features/customer/billingPresentation";
import {
  cancelCustomerPlanRequest,
  cancelCustomerScheduledDowngrade,
  fetchCustomerPaymentMethods,
  fetchCustomerPaymentPrices,
  fetchCustomerPayments,
  fetchCustomerPlanRequests,
  fetchCustomerSubscription,
  activateCustomerTestPlan,
  fetchCustomerSubscriptionHistory,
  fetchCustomerTemporaryLimits,
  fetchPublicPlanInformation,
  requestCustomerPlanChange,
  reactivateCustomerSubscription,
  scheduleCustomerDowngrade,
  updateCustomerRenewalBillingPeriod,
} from "@/features/customer/subscriptionApi";
import { availableRenewalBillingPeriods, canCancelScheduledDowngrade, canReactivateSubscription, canScheduleDowngrade, eligibleDowngradePlanKeys, hasPendingScheduledDowngrade, renewalBillingPrice, runRenewalBillingPeriodAction, runScheduledDowngradeAction, runSingleFlightAction, runSubscriptionLifecycleAction, selectedRenewalBillingPeriod, type RenewalBillingPeriod } from "@/features/customer/subscriptionLifecycleControls";
import { CustomerPaymentReceipt } from "@/features/customer/CustomerPaymentReceipt";
import { TestPlanStatus } from "@/features/customer/TestPlanStatus";
import { CustomerPaymentConfirmation, CustomerPaymentSubmission, PaymentQuoteSummary } from "@/features/customer/CustomerPaymentSubmission";
import { customerBillingPeriodLabel, paymentMethodLabel, paymentStatusLabel, renewalApprovedMessage, renewalPendingMessage, safePlanOperationError } from "@/features/customer/paymentExperience";
import { CustomerPortalButton, CustomerPortalCard, CustomerPortalCardHead, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { alertClassName } from "@/components/ui/alert";
import { notify, retryable } from "@/lib/notify";

/** A red toast for a failed billing action, keeping the page's own reassurance that nothing changed. */
function notifyPlanFailure(cause: unknown, fallback: string, retry?: () => void) {
  notify.error(safePlanOperationError(cause, fallback), { retry: retry && retryable(cause) ? retry : undefined });
}
import { buttonClassName } from "@/components/ui/button";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";

type BillingPeriodSelection = "monthly" | "yearly";
const planNames: Record<PlanKey, string> = { legacy_free: "Unpaid draft", free: "Essential", basic: "Professional", premium: "Business Plus", test_plan: "Test Plan" };
const statusLabel: Record<NonNullable<CustomerSubscriptionSummary["subscription"]>["status"], string> = {
  awaiting_payment: "Awaiting payment", active: "Active", grace: "Grace period", expired: "Expired", cancelled: "Cancelled", manually_deactivated: "Manually deactivated",
};
const statusTone: Record<NonNullable<CustomerSubscriptionSummary["subscription"]>["status"], "success" | "warning" | "error" | "neutral" | "info"> = {
  awaiting_payment: "info", active: "success", grace: "warning", expired: "error", cancelled: "neutral", manually_deactivated: "error",
};

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

function graceEndDateLabel(periodExpiry: string) {
  // Paid grace is exactly 168 hours after the canonical paid-period expiry.
  return dateLabel(new Date(new Date(periodExpiry).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString());
}

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount); }
  catch { return `${amount.toFixed(2)} ${currency}`; }
}

export function pricesForBillingPeriod(information: PublicPlanInformation, planKey: PlanKey, period: BillingPeriodSelection) {
  const catalogPeriod = period === "yearly" ? "annual" : "monthly";
  return (information.pricing ?? []).filter((price) => price.planKey === planKey && price.billingPeriod === catalogPeriod);
}

function planRequestLabel(status: PlanChangeRequest["status"]) {
  const labels: Record<PlanChangeRequest["status"], string> = { awaiting_payment: "Payment needed", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled", closed: "Closed" };
  return labels[status];
}

function toneForPayment(status: PaymentRequest["status"]): "success" | "warning" | "error" | "info" {
  if (status === "approved") return "success";
  if (status === "rejected") return "error";
  return status === "pending" ? "info" : "warning";
}

function DetailsToggle({ expanded, onClick, controlsId }: { expanded: boolean; onClick(): void; controlsId: string }) {
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <button aria-controls={controlsId} aria-expanded={expanded} className="inline-flex min-h-8 items-center gap-1 text-[13px] font-semibold text-secondary-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11" onClick={onClick} type="button">
    See {expanded ? "less" : "more"}<Chevron aria-hidden="true" size={15} />
  </button>;
}

export function PlanChangeRequestHistory({ requests, busy, onCancel }: { requests: PlanChangeRequest[]; busy?: string; onCancel(id: string): void }) {
  const activeRequest = requests.find((request) => request.status === "awaiting_payment");
  return <CustomerPortalCard aria-labelledby="plan-requests-heading" padding="none">
    <CustomerPortalCardHead title="Plan-change requests" titleId="plan-requests-heading" actions={<span className="text-[13px] text-muted-foreground">{requests.length} {requests.length === 1 ? "request" : "requests"}</span>}/>
    {requests.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">No plan-change requests yet.</p> : <ul className="divide-y divide-border">{requests.map((request) => <li className="flex flex-wrap items-start justify-between gap-4 px-4 py-3.5 sm:px-5" key={request.id}>
      <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{planNames[request.currentPlanKey]} <span aria-label="to">→</span> {planNames[request.requestedPlanKey]}</p><CustomerPortalStatusBadge tone={request.status === "rejected" ? "error" : request.status === "awaiting_payment" ? "info" : "neutral"}>{planRequestLabel(request.status)}</CustomerPortalStatusBadge></div><p className="mt-1 text-xs text-muted-foreground">Submitted {dateLabel(request.createdAt)}</p>{request.status === "rejected" && request.decisionReason && <p className="mt-2 max-w-2xl rounded-control bg-danger-soft p-3 text-sm text-danger"><strong>Decision:</strong> {request.decisionReason}</p>}{request.status === "awaiting_payment" && <p className="mt-2 text-sm text-secondary-foreground">Payment is still required. Your plan and access change only after an administrator verifies the payment and approves this request.</p>}</div>
      {request.status === "awaiting_payment" && <CustomerPortalButton disabled={Boolean(busy)} onClick={() => onCancel(request.id)} type="button" variant="outline">{busy === request.id ? "Cancelling…" : "Cancel request"}</CustomerPortalButton>}
    </li>)}</ul>}
    {activeRequest && <p className="border-t border-border px-4 py-3 text-[13px] text-muted-foreground sm:px-5">You can submit another request after this request is completed or cancelled. Once payment is submitted, it must be reviewed by an administrator.</p>}
  </CustomerPortalCard>;
}

export function PaymentHistory({ payments, requests = [], subscription, activeRequest = false, recoveringId, onRecover }: { payments: PaymentRequest[]; requests?: PlanChangeRequest[]; subscription?: CustomerSubscriptionSummary["subscription"]; activeRequest?: boolean; recoveringId?: string; onRecover?(request: PlanChangeRequest): void }) {
  const [expandedPayments, setExpandedPayments] = useState<Set<string>>(() => new Set());
  return <CustomerPortalCard aria-labelledby="payment-history-heading" padding="none">
    <CustomerPortalCardHead title="Payment requests" titleId="payment-history-heading" description="Manual payment history" actions={<span className="text-[13px] text-muted-foreground">{payments.length} {payments.length === 1 ? "request" : "requests"}</span>}/>
    {payments.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">You have no payment requests. Payment is available for a plan change when payment is due.</p>
      : <><div aria-hidden="true" className="hidden gap-x-4 border-b border-border bg-surface-secondary px-5 py-2 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,10rem)_6rem]"><span>Plan · amount</span><span>Billing</span><span>Submitted</span><span>Status</span><span/></div><ul className="divide-y divide-border">{payments.map((payment) => {
        const originalRequest = requests.find((request) => request.id === payment.planChangeRequestId);
        const expanded = expandedPayments.has(payment.id);
        const detailsId = `payment-details-${payment.id}`;
        const hasMore = Boolean(payment.transactionReference || payment.pricingSnapshot || payment.subscriptionPeriod || payment.reviewedAt || payment.rejectionReason || payment.receiptId || payment.status === "pending" || payment.status === "approved" || originalRequest?.decisionReason);
        return <li className="px-4 py-3 sm:px-5" key={payment.id}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,10rem)_6rem]"><h3 className="min-w-0 text-sm font-semibold text-foreground">{planNames[payment.planKey]} plan · <span className="tabular-nums">{money(payment.amount, payment.currency)}</span></h3><p className="text-[13px] text-secondary-foreground max-md:col-start-1 max-md:row-start-2">{customerBillingPeriodLabel(payment.billingPeriod)} billing <span className="text-muted-foreground md:hidden">· Submitted {dateLabel(payment.submittedAt)}</span></p><p className="hidden text-[13px] text-muted-foreground md:block">Submitted {dateLabel(payment.submittedAt)}</p><span className="max-md:col-start-2 max-md:row-start-1 max-md:justify-self-end"><CustomerPortalStatusBadge dot tone={toneForPayment(payment.status)}>{paymentStatusLabel(payment.status)}</CustomerPortalStatusBadge></span><span className="max-md:col-span-2 md:justify-self-end">{hasMore && <DetailsToggle controlsId={detailsId} expanded={expanded} onClick={() => setExpandedPayments((current) => { const next = new Set(current); if (next.has(payment.id)) next.delete(payment.id); else next.add(payment.id); return next; })} />}</span></div>
          <div className="mt-3 space-y-3 border-l-2 border-border pl-3" hidden={!expanded} id={detailsId}>
            <p className="break-all text-sm text-secondary-foreground">{paymentMethodLabel(payment.method)} · Reference <span className="font-medium">{payment.transactionReference}</span>{payment.reviewedAt ? ` · Reviewed ${dateLabel(payment.reviewedAt)}` : ""}</p>
            <PaymentQuoteSummary payment={payment} />
            {payment.subscriptionPeriod && <section aria-label="Subscription period created by this payment" className="rounded-control border border-border bg-surface-secondary p-3"><h4 className="text-sm font-semibold">Subscription period</h4><p className="mt-1 text-sm text-secondary-foreground">{planNames[payment.subscriptionPeriod.planKey]}{payment.subscriptionPeriod.billingPeriod ? ` · ${customerBillingPeriodLabel(payment.subscriptionPeriod.billingPeriod)} billing` : ""}</p><p className="mt-1 text-sm text-secondary-foreground">{dateLabel(payment.subscriptionPeriod.startedAt)} <span className="text-muted-foreground">to</span> {payment.subscriptionPeriod.endsAt ? dateLabel(payment.subscriptionPeriod.endsAt) : "No end date recorded"}</p></section>}
            {payment.status === "pending" && (originalRequest?.requestType === "renewal" ? <p className="text-sm text-secondary-foreground">{renewalPendingMessage(payment.billingPeriod, subscription, subscription?.expiresAt ? dateLabel(subscription.expiresAt) : undefined)}</p> : <p className="text-sm text-secondary-foreground">An administrator will review and approve the payment. Your plan has not changed yet; submitting the receipt did not activate the subscription.</p>)}{payment.status === "approved" && <p className="rounded-control border border-success/30 bg-success-soft p-3 text-sm text-foreground">{originalRequest?.requestType === "renewal" ? renewalApprovedMessage(payment.billingPeriod, Boolean(payment.subscriptionPeriod)) : "An administrator approved this payment and updated the plan assignment."}</p>}{payment.status === "rejected" && <><p className="rounded-control bg-danger-soft p-3 text-sm text-danger"><strong>Reason:</strong> {payment.rejectionReason || originalRequest?.decisionReason || "No reason was provided."}</p>{originalRequest?.status === "rejected" && <div className="rounded-control border border-border bg-surface-secondary p-3"><p className="text-sm font-medium">Correct the issue above, then submit a new request and payment.</p><p className="mt-1 text-xs leading-5 text-muted-foreground">This rejected attempt and its saved quote remain in your history. A new request uses current plan availability, pricing and promotions; it does not activate your subscription until an administrator approves the new payment.</p><CustomerPortalButton className="mt-3" disabled={activeRequest || Boolean(recoveringId)} onClick={() => onRecover?.(originalRequest)} type="button" variant="outline">{recoveringId === payment.id ? "Starting new request..." : "Start a new payment request"}</CustomerPortalButton></div>}</>}
            <CustomerPaymentReceipt receiptId={payment.receiptId} />
          </div>
        </li>;
      })}</ul></>}
  </CustomerPortalCard>;
}

type SubscriptionHistoryEvent = CustomerSubscriptionHistoryResponse["events"][number];

function historyDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function historyPlanName(key: PlanKey) { return planNames[key]; }

export function CustomerSubscriptionHistoryTimeline({ events, loading = false, error, hasNext = false, onLoadMore, onRetry }: {
  events: SubscriptionHistoryEvent[];
  loading?: boolean;
  error?: string;
  hasNext?: boolean;
  onLoadMore?(): void;
  onRetry?(): void;
}) {
  const [olderExpanded, setOlderExpanded] = useState(false);
  const [expandedEvents, setExpandedEvents] = useState<Set<string>>(() => new Set());
  if (loading && events.length === 0) return <CustomerPortalState className="min-h-32" kind="loading" title="Loading subscription history">Loading recorded subscription, plan and trial activity...</CustomerPortalState>;
  if (error && events.length === 0) return <CustomerPortalState kind="error" title="Subscription history is unavailable" actions={onRetry ? <CustomerPortalButton onClick={onRetry} type="button" variant="outline">Try again</CustomerPortalButton> : undefined}>{error}</CustomerPortalState>;
  if (!loading && !error && events.length === 0) return <CustomerPortalState kind="empty" title="No subscription history yet">Recorded plan, subscription and trial activity will appear here. Payment requests are listed separately below.</CustomerPortalState>;

  const renderEvent = (event: SubscriptionHistoryEvent) => {
    const eventKey = `${event.source}-${event.id}`;
    const expanded = expandedEvents.has(eventKey);
    const detailsId = `subscription-event-details-${eventKey}`;
    const tone = event.status === "completed" ? "success" : event.status === "scheduled" ? "warning" : "neutral";
    const period = event.subscriptionPeriod;
    const trial = event.trial;
    const displayPlan = event.planName ?? (event.planKey ? historyPlanName(event.planKey) : null);
    const periodBilling = period?.billingPeriod ?? event.billingPeriod;
    const changedPlans = event.previousPlanKey && event.newPlanKey
      ? `${historyPlanName(event.previousPlanKey)} to ${historyPlanName(event.newPlanKey)}`
      : null;
    const hasDetails = Boolean(periodBilling || event.effectiveAt || period || trial || event.detail);
    return <li className="py-3.5" key={eventKey}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-semibold text-foreground">{event.description}</h3><time className="mt-1 block text-xs text-muted-foreground" dateTime={event.occurredAt}>{historyDateTime(event.occurredAt)}</time>{changedPlans ? <p className="mt-1 text-sm text-secondary-foreground">Plan: {changedPlans}</p> : displayPlan && <p className="mt-1 text-sm text-secondary-foreground">Plan: {displayPlan}</p>}</div><CustomerPortalStatusBadge tone={tone}>{event.status === "completed" ? "Completed" : event.status === "scheduled" ? "Scheduled" : "Cancelled"}</CustomerPortalStatusBadge></div>
      <div className="mt-2 space-y-1 text-sm text-secondary-foreground" hidden={!expanded} id={detailsId}>
        {periodBilling && <p>Billing period: {customerBillingPeriodLabel(periodBilling)}</p>}
        {event.effectiveAt && <p>Effective date: {historyDateTime(event.effectiveAt)}</p>}
        {period && <><p>Period plan: {period.planName ?? historyPlanName(period.planKey)}</p><p>Subscription period: {historyDateTime(period.startedAt)} to {period.endsAt ? historyDateTime(period.endsAt) : "no end date recorded"}</p>{period.priceSnapshot && <p>Recorded price: {money(period.priceSnapshot.amount, period.priceSnapshot.currency)}{period.priceSnapshot.billingPeriod ? ` / ${customerBillingPeriodLabel(period.priceSnapshot.billingPeriod).toLowerCase()}` : ""}</p>}</>}
        {trial && <><p>Trial period: {trial.startedAt ? historyDateTime(trial.startedAt) : "start date not recorded"} to {trial.expiresAt ? historyDateTime(trial.expiresAt) : "end date not recorded"}</p>{trial.endedAt && <p>Trial ended: {historyDateTime(trial.endedAt)}</p>}</>}
        {event.detail && <p>{event.detail}</p>}
      </div>
      {hasDetails && <div className="mt-1"><DetailsToggle controlsId={detailsId} expanded={expanded} onClick={() => setExpandedEvents((current) => { const next = new Set(current); if (next.has(eventKey)) next.delete(eventKey); else next.add(eventKey); return next; })} /></div>}
    </li>;
  };

  return <CustomerPortalCard aria-labelledby="subscription-history-heading" padding="none">
    <CustomerPortalCardHead title="Subscription history" titleId="subscription-history-heading" description="Recorded plan, subscription and trial changes. Payment requests are shown separately." actions={<span className="text-[13px] text-muted-foreground">{events.length} recorded {events.length === 1 ? "event" : "events"}</span>}/>
    {error && <div className="mx-4 mt-4 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger sm:mx-5" role="alert"><p>{error}</p>{onRetry && <CustomerPortalButton className="mt-2" onClick={onRetry} type="button" variant="outline">Retry history</CustomerPortalButton>}</div>}
    <ol aria-label="Subscription events, newest first" className="divide-y divide-border px-4 sm:px-5" id="subscription-history-events">{events.slice(0, olderExpanded ? undefined : 1).map(renderEvent)}</ol>
    {(events.length > 1 || hasNext) && <div className="border-t border-border px-4 py-1.5 sm:px-5"><DetailsToggle controlsId="subscription-history-events" expanded={olderExpanded} onClick={() => setOlderExpanded((value) => !value)} /></div>}
    {hasNext && olderExpanded && <div className="border-t border-border px-4 py-3 sm:px-5"><CustomerPortalButton disabled={loading} onClick={onLoadMore} type="button" variant="outline">{loading ? "Loading older history..." : "Load older history"}</CustomerPortalButton></div>}
  </CustomerPortalCard>;
}

function FeatureValue({ value, valueType }: { value: boolean | number | null | undefined; valueType: "boolean" | "limit" }) {
  const text = valueType === "boolean" ? value === true ? "Included" : value === false ? "Not included" : "Not configured" : value === null ? "Unlimited" : typeof value === "number" ? value.toLocaleString() : "Not configured";
  const included = valueType === "limit" ? value !== undefined : value === true;
  return <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">{included ? <Check aria-hidden="true" className="text-brass" size={15} /> : <CircleMinus aria-hidden="true" className="text-muted-foreground" size={15} />}{text}</span>;
}

/** The plan-card features shown before "See more", in this order; the rest follow in catalog order. */
const KEY_FEATURES = ["website_limit", "visitor_analytics", "remove_branding", "customer_reviews"];
const KEY_FEATURE_COUNT = KEY_FEATURES.length;
function featurePriority(key: string) { const index = KEY_FEATURES.indexOf(key); return index === -1 ? KEY_FEATURES.length : index; }

export function PlanComparison({ information, currentPlanKey, currentEntitlements, period, onPeriodChange, activeRequest, busy, onChangePlan, isClosed, previewNote, header }: {
  information: PublicPlanInformation;
  currentPlanKey: PlanKey;
  currentEntitlements?: CustomerSubscriptionSummary["entitlements"];
  period: BillingPeriodSelection;
  onPeriodChange(period: BillingPeriodSelection): void;
  activeRequest: boolean;
  busy: boolean;
  onChangePlan(key: PlanKey, requestType?: "plan_change" | "renewal"): void;
  /** A billing period this plan has a price for but that can't be bought right now. */
  isClosed?(planKey: PlanKey, period: CatalogPeriod): boolean;
  /** Shown instead of request buttons when the prices are only a preview. */
  previewNote?: string;
  /** Shown on the left of the billing-period switch. */
  header?: ReactNode;
}) {
  const [expandedPlans, setExpandedPlans] = useState<Set<PlanKey>>(() => new Set());
  const orderedFeatures = [...information.features].sort((left, right) => featurePriority(left.key) - featurePriority(right.key));
  const yearlySaving = bestYearlySaving(information.pricing ?? [], information.plans.map((plan) => plan.planKey));
  const catalogPeriod: CatalogPeriod = period === "yearly" ? "annual" : "monthly";
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">{header}</div>
      <fieldset className="w-fit rounded-control border border-border bg-muted p-[3px]"><legend className="sr-only">Billing period</legend><div className="flex" role="group" aria-label="Choose a billing period">{(["monthly", "yearly"] as const).map((item) => <button aria-pressed={period === item} className={`min-h-8 rounded-[6px] px-3.5 text-[13px] font-semibold transition-colors pointer-coarse:min-h-10 ${period === item ? "bg-card text-foreground shadow-raised" : "text-muted-foreground hover:text-foreground"}`} key={item} onClick={() => onPeriodChange(item)} type="button">{item === "monthly" ? "Monthly" : <>Yearly{yearlySaving && <span className="ml-1.5 font-medium text-brass-strong">save {yearlySaving}%</span>}</>}</button>)}</div></fieldset>
    </div>
    <div className="grid items-stretch gap-4 lg:grid-cols-3">{information.plans.map((plan) => {
      const current = plan.planKey === currentPlanKey;
      const expanded = expandedPlans.has(plan.planKey);
      const featureDetailsId = `plan-features-${plan.planKey}`;
      const selectedPrices = pricesForBillingPeriod(information, plan.planKey, period);
      const planSaving = planYearlySaving(information.pricing ?? [], plan.planKey);
      const closed = selectedPrices.length === 0 && Boolean(isClosed?.(plan.planKey, catalogPeriod));
      return <article className={`flex min-w-0 flex-col rounded-card border bg-card p-5 text-card-foreground shadow-raised ${current ? "border-brass ring-1 ring-brass/40" : "border-border"}`} key={plan.planKey}>
        <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="text-[17px] font-semibold text-foreground">{plan.displayName}</h3>{current && <CustomerPortalStatusBadge tone="accent">Current plan</CustomerPortalStatusBadge>}</div>
        <div className="mt-3 min-h-20 border-b border-border pb-4">{selectedPrices.length ? <div className="space-y-3">{selectedPrices.map((price) => <div key={`${price.currency}-${price.billingPeriod}`}>
          {price.promotion?.status === "active" ? <><p className="text-sm text-muted-foreground"><span className="sr-only">Base price </span><s>{money(price.amount, price.currency)}</s> / {period === "yearly" ? "year" : "month"}</p><p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] tabular-nums">{money(price.promotion.finalAmount, price.currency)}<span className="ml-1 text-sm font-normal text-muted-foreground">/ {period === "yearly" ? "year" : "month"}</span></p><p className="mt-1 text-sm font-medium text-brass-strong">{price.promotion.name} · {price.promotion.percentage}% off · save {money(price.promotion.discountAmount, price.currency)}</p><p className="mt-1 text-xs text-muted-foreground">Final price through {dateLabel(price.promotion.endsAt)}, while this offer is active.</p></> : <><p className="text-[28px] font-semibold tracking-[-0.02em] tabular-nums">{money(price.amount, price.currency)}<span className="ml-1 text-sm font-normal text-muted-foreground">/ {period === "yearly" ? "year" : "month"}</span></p><p className="mt-1 text-xs text-muted-foreground">{planSaving ? period === "yearly" ? `Save ${planSaving}% compared with monthly` : `Save ${planSaving}% with yearly billing` : period === "yearly" ? "Annual plan price" : "Monthly plan price"}</p></>}
          {price.upcomingPromotions?.map((promotion) => <p className="mt-2 rounded-control border border-border bg-surface-secondary p-2.5 text-xs leading-5 text-secondary-foreground" key={promotion.id}><span className="font-semibold">Upcoming: {promotion.name}</span> · {promotion.percentage}% off from {dateLabel(promotion.startsAt)}. The current price remains {money(price.amount, price.currency)} until then.</p>)}
        </div>)}</div> : closed ? <div><p className="text-lg font-semibold">Not available {period === "yearly" ? "yearly" : "monthly"} right now</p><p className="mt-1 text-sm leading-5 text-muted-foreground">Choose {period === "yearly" ? "monthly" : "yearly"} billing for this plan, or check back later.</p></div> : <div><p className="text-lg font-semibold">Price not available</p><p className="mt-1 text-sm leading-5 text-muted-foreground">No {period} price is currently configured for this plan.</p></div>}</div>
        <ul className="mt-1 divide-y divide-border" id={featureDetailsId}>{orderedFeatures.slice(0, expanded ? undefined : KEY_FEATURE_COUNT).map((feature) => {
          const configured = current && currentEntitlements ? currentEntitlements.features.find((item) => item.key === feature.key)?.value : plan.features.find((item) => item.key === feature.key)?.value;
          return <li className="flex items-start justify-between gap-3 py-2" key={feature.key}><span className="min-w-0"><span className="block text-sm font-medium text-foreground">{feature.label}</span>{expanded && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{feature.description}</span>}</span><span className="shrink-0"><FeatureValue value={configured} valueType={feature.valueType} /></span></li>;
        })}</ul>
        {orderedFeatures.length > KEY_FEATURE_COUNT && <div className="mt-1"><DetailsToggle controlsId={featureDetailsId} expanded={expanded} onClick={() => setExpandedPlans((currentPlans) => { const next = new Set(currentPlans); if (next.has(plan.planKey)) next.delete(plan.planKey); else next.add(plan.planKey); return next; })} /></div>}
        {previewNote ? <p className="mt-5 rounded-control bg-muted p-3 text-center text-sm text-secondary-foreground">{previewNote}</p> : current && selectedPrices.length > 0 ? <CustomerPortalButton className="mt-5 w-full" disabled={!plan.isActive || activeRequest || busy} onClick={() => onChangePlan(plan.planKey, "renewal")} type="button" variant="outline">{busy ? "Sending request…" : `Request ${period === "yearly" ? "yearly" : "monthly"} renewal`}</CustomerPortalButton> : !current && plan.isActive ? <CustomerPortalButton className="mt-5 w-full" disabled={activeRequest || busy || selectedPrices.length === 0} onClick={() => onChangePlan(plan.planKey)} type="button">{busy ? "Sending request…" : `Request ${plan.planKey === "free" ? "Essential" : plan.displayName}`}</CustomerPortalButton> : !plan.isActive ? <p className="mt-5 rounded-control bg-muted p-3 text-center text-sm text-muted-foreground" role="status">This plan is not currently available for requests.</p> : current && <p className="mt-5 rounded-control bg-muted p-3 text-center text-sm text-secondary-foreground">No price is configured for the selected billing period.</p>}
      </article>;
    })}</div>
  </div>;
}

export function SubscriptionLifecycleControls({ summary, information, busy = false, detailsExpanded = false, confirmingDowngrade = false, confirmingDowngradeCancellation = false, confirmingBillingPeriodChange = false, selectedDowngradePlanKey, selectedRenewalPeriod, onReactivate, onChooseDowngrade, onConfirmDowngrade, onDismissDowngrade, onBeginDowngradeCancellation, onConfirmDowngradeCancellation, onDismissDowngradeCancellation, onChooseRenewalPeriod, onConfirmRenewalPeriod, onDismissRenewalPeriod }: {
  summary: CustomerSubscriptionSummary;
  information?: PublicPlanInformation;
  busy?: boolean;
  detailsExpanded?: boolean;
  confirmingDowngrade?: boolean;
  confirmingDowngradeCancellation?: boolean;
  confirmingBillingPeriodChange?: boolean;
  selectedDowngradePlanKey?: "free" | "basic";
  selectedRenewalPeriod?: RenewalBillingPeriod;
  onReactivate?(): void;
  onChooseDowngrade?(planKey: "free" | "basic"): void;
  onConfirmDowngrade?(): void;
  onDismissDowngrade?(): void;
  onBeginDowngradeCancellation?(): void;
  onConfirmDowngradeCancellation?(): void;
  onDismissDowngradeCancellation?(): void;
  onChooseRenewalPeriod?(period: RenewalBillingPeriod): void;
  onConfirmRenewalPeriod?(): void;
  onDismissRenewalPeriod?(): void;
}) {
  const subscription = summary.subscription;
  if (!subscription) return null;
  const downgradePending = hasPendingScheduledDowngrade(summary);
  const downgradeChoices = information ? eligibleDowngradePlanKeys(information, summary.currentPlan.planKey) : [];
  const reactivatable = canReactivateSubscription(summary) && onReactivate;
  const canSchedule = canScheduleDowngrade(summary, downgradeChoices) && onChooseDowngrade && onConfirmDowngrade && onDismissDowngrade;
  const canCancelDowngrade = canCancelScheduledDowngrade(summary) && onBeginDowngradeCancellation && onConfirmDowngradeCancellation && onDismissDowngradeCancellation;
  const renewalPeriods = information ? availableRenewalBillingPeriods(summary, information) : [];
  const currentRenewalPeriod = selectedRenewalBillingPeriod(summary);
  const canChangeRenewalPeriod = renewalPeriods.length > 0 && Boolean(onChooseRenewalPeriod && onConfirmRenewalPeriod && onDismissRenewalPeriod);
  if (!reactivatable && !canSchedule && !canCancelDowngrade && !canChangeRenewalPeriod) return null;
  const renewalPeriod = subscription.renewalBillingPeriod === "yearly" ? "yearly" : subscription.renewalBillingPeriod === "monthly" ? "monthly" : undefined;
  return <section aria-label="Subscription renewal controls" className="border-t border-border bg-surface-secondary px-4 py-4 sm:px-5">
    {canChangeRenewalPeriod && <div>
      <h3 className="text-sm font-semibold">Next-renewal billing preference</h3>
      {detailsExpanded && <p className="mt-1 text-sm leading-5 text-secondary-foreground">Current period: {subscription.billingPeriod ? customerBillingPeriodLabel(subscription.billingPeriod) : "not available"}. This preference applies immediately to your next renewal. It does not change your current expiry, current plan benefits, cancellation, or scheduled downgrade.</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{renewalPeriods.map((period) => {
        const price = renewalBillingPrice(information!, summary.currentPlan.planKey, period);
        const active = period === currentRenewalPeriod;
        return <div className="rounded-control border border-border bg-card p-3" key={period}>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{period === "monthly" ? "Monthly" : "Yearly"}</p>{active && <CustomerPortalStatusBadge tone="accent">Selected for next renewal</CustomerPortalStatusBadge>}</div>
          {price && <p className="mt-1 text-sm text-secondary-foreground">{price.promotion ? <><span className="text-muted-foreground">Base {money(price.amount, price.currency)} · </span><span className="font-semibold">{money(price.promotion.finalAmount, price.currency)}</span><span> / {period === "yearly" ? "year" : "month"}</span><span className="block text-xs text-muted-foreground">{price.promotion.name} · {price.promotion.percentage}% off. Offer and price are subject to the terms in effect when renewal is requested.</span></> : <><span className="font-semibold">{money(price.amount, price.currency)}</span> / {period === "yearly" ? "year" : "month"}<span className="block text-xs text-muted-foreground">Current catalog price; the applicable price is confirmed when you request renewal.</span></>}</p>}
          {!active && <CustomerPortalButton className="mt-3" disabled={busy} onClick={() => onChooseRenewalPeriod?.(period)} type="button" variant="outline">Choose {period} for next renewal</CustomerPortalButton>}
        </div>;
      })}</div>
      {confirmingBillingPeriodChange && selectedRenewalPeriod && <div className="mt-3 rounded-control border border-brass/40 bg-card p-3" role="group" aria-label="Confirm billing-period preference"><p className="text-sm font-semibold">Confirm {selectedRenewalPeriod} billing for your next renewal</p><p className="mt-1 text-sm text-secondary-foreground">The preference changes now. Your current expiry date and benefits stay the same, and any separately scheduled cancellation or downgrade remains unchanged.</p><div className="mt-3 flex flex-wrap gap-2"><CustomerPortalButton disabled={busy} onClick={onConfirmRenewalPeriod} type="button">{busy ? "Updating…" : `Confirm ${selectedRenewalPeriod}`}</CustomerPortalButton><CustomerPortalButton disabled={busy} onClick={onDismissRenewalPeriod} type="button" variant="outline">Keep current preference</CustomerPortalButton></div></div>}
    </div>}
    {reactivatable && <div className={canChangeRenewalPeriod ? "mt-4 border-t border-border pt-4" : undefined}>
      <h3 className="text-sm font-semibold">Keep renewal enabled</h3>
      {detailsExpanded && <p className="mt-1 text-sm leading-5 text-secondary-foreground">Reactivation clears the scheduled cancellation so you can renew manually using your {renewalPeriod ?? "current"} billing preference. It does not change the current expiry or trigger an automatic payment.{downgradePending ? " Your separately scheduled downgrade will remain in place; cancel it separately if you want to keep the current plan." : ""}</p>}
      <CustomerPortalButton className="mt-3" disabled={busy} onClick={onReactivate} type="button" variant="outline">{busy ? "Reactivating…" : "Reactivate subscription"}</CustomerPortalButton>
    </div>}
    {canSchedule && <div className="mt-4 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Schedule a downgrade</h3>
      {detailsExpanded && <p className="mt-1 text-sm leading-5 text-secondary-foreground">A downgrade takes effect at the end of your current subscription period on {subscription.expiresAt ? dateLabel(subscription.expiresAt) : "the current period"}. Your current plan and benefits remain until then, subject to the normal expiry and grace rules. This creates no payment request and does not change your current period.{subscription.cancellationScheduled ? " It does not change your separately scheduled cancellation." : ""}</p>}
      <div className="mt-3 flex flex-wrap gap-2">{downgradeChoices.map((planKey) => <CustomerPortalButton key={planKey} disabled={busy} onClick={() => onChooseDowngrade(planKey)} type="button" variant="outline">Choose {planNames[planKey]}</CustomerPortalButton>)}</div>
      {confirmingDowngrade && selectedDowngradePlanKey && <div className="mt-3 rounded-control border border-warning/30 bg-warning-soft p-3" role="group" aria-label="Confirm scheduled downgrade"><p className="text-sm font-semibold">Confirm downgrade to {planNames[selectedDowngradePlanKey]}</p><p className="mt-1 text-sm">The change will take effect {subscription.expiresAt ? `on ${dateLabel(subscription.expiresAt)}` : "at the end of this period"}. No payment or current-period change will be made.</p><div className="mt-3 flex flex-wrap gap-2"><CustomerPortalButton disabled={busy} onClick={onConfirmDowngrade} type="button">{busy ? "Scheduling…" : "Confirm downgrade"}</CustomerPortalButton><CustomerPortalButton disabled={busy} onClick={onDismissDowngrade} type="button" variant="outline">Keep current plan</CustomerPortalButton></div></div>}
    </div>}
    {canCancelDowngrade && <div className="mt-4 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">Cancel scheduled downgrade</h3>
      {detailsExpanded && <p className="mt-1 text-sm leading-5 text-secondary-foreground">Cancelling this downgrade leaves any separately scheduled subscription cancellation unchanged; it does not reactivate renewal.</p>}
      {!confirmingDowngradeCancellation ? <CustomerPortalButton className="mt-3" disabled={busy} onClick={onBeginDowngradeCancellation} type="button" variant="outline">Cancel scheduled downgrade</CustomerPortalButton> : <div className="mt-3 rounded-control border border-warning/30 bg-warning-soft p-3" role="group" aria-label="Confirm downgrade cancellation"><p className="text-sm font-semibold">Confirm cancelling the downgrade?</p><div className="mt-3 flex flex-wrap gap-2"><CustomerPortalButton disabled={busy} onClick={onConfirmDowngradeCancellation} type="button" variant="destructive">{busy ? "Cancelling…" : "Confirm cancellation"}</CustomerPortalButton><CustomerPortalButton disabled={busy} onClick={onDismissDowngradeCancellation} type="button" variant="outline">Keep scheduled change</CustomerPortalButton></div></div>}
    </div>}
  </section>;
}

export function CustomerSubscriptionOverview({ summary, controls }: { summary: CustomerSubscriptionSummary; controls?: Omit<ComponentProps<typeof SubscriptionLifecycleControls>, "summary"> }) {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [usageExpanded, setUsageExpanded] = useState(false);
  const subscription = summary.subscription;
  const trialActive = summary.trial.state === "active";
  const showTrialExpiry = trialActive && (!subscription || subscription.status === "manually_deactivated");
  const status = subscription ? statusLabel[subscription.status] : trialActive ? "Trial" : summary.trial.state === "expired" ? "Trial ended" : "No paid subscription";
  const tone = subscription ? statusTone[subscription.status] : trialActive ? "info" : summary.trial.state === "expired" ? "warning" : "neutral";
  const websiteLimit = summary.entitlements.features.find((feature) => feature.key === "website_limit")?.value;
  const activeTrialPlanName = summary.trial.planKey ? planNames[summary.trial.planKey] : "account";
  const effectiveAccessPlanName = planNames[summary.entitlements.planKey];
  const trialExpiryLabel = summary.trial.expiresAt ? dateLabel(summary.trial.expiresAt) : undefined;
  const currentCadence = subscription?.billingPeriod && ["monthly", "yearly", "annual"].includes(subscription.billingPeriod) ? customerBillingPeriodLabel(subscription.billingPeriod).toLowerCase() : undefined;
  const billingLabel = summary.currentPlan.planKey === "test_plan" ? "Free · one-time Test Plan" : currentCadence === "monthly" ? "Monthly billing" : currentCadence === "yearly" ? "Yearly billing" : subscription?.billingPeriod === "manual" ? "Legacy manual billing" : trialActive ? "Trial access" : summary.trial.state === "expired" ? "Trial ended" : "No active billing period";
  const description = summary.currentPlan.planKey === "test_plan" ? subscription?.status === "active" ? "Your one-time Test Plan is active for exactly ten minutes from administrator activation. It has Business Plus features and limits, no payment or renewal, and no seven-day grace period after expiry." : "Your one-time Test Plan has expired. Test Plan access ends at its recorded expiry without a grace period; your websites and data are retained under the existing expired-subscription rules." : subscription?.status === "active" ? subscription.billingPeriod === "manual" ? "This is a historical manual billing record. Contact support for administrator handling; available recurring renewal options are shown below." : `Your ${currentCadence ?? "current"} subscription is active through the expiry date shown below. Renewal payment is submitted for administrator approval; no automatic charge is scheduled.` : subscription?.status === "grace" ? `Your paid subscription is in its seven-day grace period, ending ${subscription.expiresAt ? graceEndDateLabel(subscription.expiresAt) : "seven days after expiry"}. Public websites stay online, but editing and publishing are paused. Submit a renewal payment for administrator review; approval during grace extends from the original expiry. A pending payment does not extend access.` : subscription?.status === "expired" ? "Your paid subscription and seven-day grace period have ended. Public websites are suspended, but their data is retained. An approved renewal can restore subscription eligibility, subject to account and site restrictions; it does not automatically reactivate websites suspended by an administrator." : subscription?.status === "awaiting_payment" ? "This subscription is awaiting payment approval. Your plan changes only after an administrator verifies payment." : subscription?.status === "cancelled" ? "This subscription has been cancelled." : subscription?.status === "manually_deactivated" ? `Your previous Business Plus assignment remains in history, but an administrator manually deactivated it. Your assigned plan is Unpaid draft and paid Business Plus features are inactive. ${trialActive ? `A separate ${activeTrialPlanName} trial is active${trialExpiryLabel ? ` through ${trialExpiryLabel}` : ""}; it currently provides ${effectiveAccessPlanName} features and limits.` : "An active subscription or eligible trial is required to regain access."}` : trialActive ? "Your account is on a trial. Trial dates and the paid conversion path are shown below." : summary.trial.state === "expired" ? "Your trial has ended. Trial expiry has no grace period; paid subscription options are shown below." : summary.currentPlan.planType === "free" ? "Your account is on the Essential plan. Compare available billing options below." : "Your account has a plan assignment but no current paid subscription period.";
  const accountDetailsId = "subscription-secondary-details";
  const usageDetailsId = "website-usage-details";

  return <section aria-label="Current subscription and website usage" className="grid content-start gap-4">
    <section className="overflow-hidden rounded-card border border-border bg-card text-card-foreground shadow-raised">
      <div className="px-4 py-4 sm:px-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[13px] font-medium text-muted-foreground">{subscription?.status === "manually_deactivated" ? "Assigned subscription" : "Account subscription"}</p><h2 className="mt-0.5 text-[22px] font-semibold tracking-[-0.02em] text-foreground">{summary.currentPlan.planName}</h2></div><CustomerPortalStatusBadge dot tone={tone}>{status}</CustomerPortalStatusBadge></div>
        {subscription?.status === "manually_deactivated" && <p className="mt-3 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm leading-6 text-danger"><strong>Effective access: {trialActive ? "Trial access" : "Inactive"}.</strong> {description}</p>}
        <div className="mt-3 rounded-control border border-border bg-surface-secondary px-3 py-2.5"><p className="text-xs font-medium text-muted-foreground">{showTrialExpiry || (!subscription && summary.trial.state !== "none") ? "Trial expiry" : "Account subscription expiry"}</p><p className="mt-1 text-sm font-semibold">{showTrialExpiry && summary.trial.expiresAt ? dateLabel(summary.trial.expiresAt) : subscription?.expiresAt ? dateLabel(subscription.expiresAt) : !subscription && summary.trial.state !== "none" && summary.trial.expiresAt ? dateLabel(summary.trial.expiresAt) : "No active expiry date"}</p></div>
        {summary.currentPlan.planKey === "test_plan" && summary.testPlanGrant && <div className="mt-3 rounded-control border border-brass/40 bg-card p-3"><TestPlanStatus startedAt={summary.testPlanGrant.grantedAt} expiresAt={summary.testPlanGrant.expiresAt}/></div>}
      </div>
      <div className="border-t border-border px-4 py-1.5 sm:px-5"><DetailsToggle controlsId={accountDetailsId} expanded={detailsExpanded} onClick={() => setDetailsExpanded((value) => !value)} /></div>
      <div className="space-y-3 p-4 pt-0 sm:px-5 sm:pb-5" hidden={!detailsExpanded} id={accountDetailsId}>
        <p className="text-sm leading-6 text-secondary-foreground">{description}</p>
        <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-control border border-border bg-surface-secondary p-3"><p className="text-xs font-medium text-muted-foreground">Billing model</p><p className="mt-1 text-sm font-semibold">{billingLabel}</p>{subscription?.billingPeriod === "manual" && <p className="mt-1 text-xs leading-5 text-muted-foreground">No recurring checkout price or automatic payment is implied.</p>}</div>
          <div className="rounded-control border border-border bg-surface-secondary p-3"><p className="text-xs font-medium text-muted-foreground">{trialActive || summary.trial.state === "expired" ? "Trial period" : "Current period"}</p><p className="mt-1 text-sm font-semibold">{subscription?.startedAt ? dateLabel(subscription.startedAt) : summary.trial.state !== "none" && summary.trial.startedAt ? dateLabel(summary.trial.startedAt) : "Start date not available"} <span className="font-normal text-muted-foreground">to</span> {subscription?.expiresAt ? dateLabel(subscription.expiresAt) : summary.trial.state !== "none" && summary.trial.expiresAt ? dateLabel(summary.trial.expiresAt) : "No end date recorded"}</p></div>
          {subscription?.cancellationScheduled && <div className="rounded-control border border-warning/30 bg-warning-soft p-3 text-sm text-warning sm:col-span-2"><p className="font-semibold">Cancellation is scheduled</p><p className="mt-1">Effective {subscription.cancellationEffectiveAt ? dateLabel(subscription.cancellationEffectiveAt) : "at the end of the current period"}. Access continues through the paid expiry, then follows the seven-day grace rules above. Cancellation does not refund the current subscription.</p></div>}
          {subscription?.scheduledDowngradePlanKey && subscription.scheduledDowngradeAppliedAt && <div className="rounded-control border border-border bg-surface-secondary p-3 text-sm sm:col-span-2"><p className="font-semibold">Downgrade applied</p><p className="mt-1 text-secondary-foreground">The scheduled change to {planNames[subscription.scheduledDowngradePlanKey]} was applied on {dateLabel(subscription.scheduledDowngradeAppliedAt)}.</p></div>}
          {subscription?.scheduledDowngradePlanKey && !subscription.scheduledDowngradeAppliedAt && subscription.status === "active" && <div className="rounded-control border border-border bg-surface-secondary p-3 text-sm sm:col-span-2"><p className="font-semibold">Downgrade scheduled</p><p className="mt-1 text-secondary-foreground">{summary.currentPlan.planName} to {planNames[subscription.scheduledDowngradePlanKey]} on {subscription.scheduledDowngradeAt ? dateLabel(subscription.scheduledDowngradeAt) : "the end of the current period"}.</p><p className="mt-1 text-secondary-foreground">Your current plan benefits remain until that date, subject to the existing expiry and grace-period rules.</p></div>}
          {summary.trial.state !== "none" && <div className="rounded-control border border-border bg-surface-secondary p-3 text-sm text-foreground sm:col-span-2"><p className="font-semibold">{summary.trial.state === "expired" ? "Trial ended" : summary.trial.durationDays ? `${summary.trial.durationDays}-day trial` : "Trial access"}{summary.trial.planKey ? ` | ${planNames[summary.trial.planKey]}` : ""}</p><p className="mt-1">Your trial runs {summary.trial.startedAt ? dateLabel(summary.trial.startedAt) : "from its start date"} to {summary.trial.expiresAt ? dateLabel(summary.trial.expiresAt) : "the end of its configured term"}. {summary.trial.state === "active" ? "There is no seven-day grace period after trial expiry. To continue with paid access, request a paid plan and submit payment for administrator review. An approved payment can replace the trial with a paid subscription." : "This trial has ended and has no seven-day grace period. To continue with paid access, request an available plan and submit payment for administrator review; paid access depends on approval."}</p></div>}
        </div>
      </div>
      {controls && <SubscriptionLifecycleControls summary={summary} detailsExpanded={detailsExpanded} {...controls} />}
    </section>
    <CustomerPortalCard aria-labelledby="website-usage-heading"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-[15px] font-semibold text-foreground" id="website-usage-heading">Website usage</h2><p className="mt-0.5 text-[13px] text-muted-foreground">Website allowance applies across your account.</p></div></div>
      <div className="mt-3 rounded-control border border-border bg-surface-secondary p-3"><p className="text-xs text-muted-foreground">Websites used</p><p className="mt-1 text-[22px] font-semibold tabular-nums text-foreground">{summary.usage.websites}<span className="text-base font-normal text-muted-foreground"> of {websiteLimit === null ? "Unlimited" : typeof websiteLimit === "number" ? websiteLimit : "Not configured"}</span></p></div>
      {summary.usage.perWebsite.length === 0 ? <p className="mt-3 rounded-control border border-dashed border-border p-3 text-sm text-muted-foreground">No owned websites yet.</p> : <><div className="mt-2"><DetailsToggle controlsId={usageDetailsId} expanded={usageExpanded} onClick={() => setUsageExpanded((value) => !value)} /></div><div className="mt-2 max-h-80 space-y-3 overflow-y-auto pr-1" hidden={!usageExpanded} id={usageDetailsId}><h3 className="text-sm font-semibold">Content by website</h3>{summary.usage.perWebsite.map((site) => <article className="rounded-control border border-border p-3" key={site.websiteId}><h4 className="break-all text-sm font-semibold">/site/{site.slug}</h4><dl className="mt-2 grid grid-cols-2 gap-2">{([ ["Menu items", site.menuItems, "menu_item_limit"], ["Menu categories", site.menuCategories, "menu_category_limit"], ["Gallery images", site.galleryImages, "gallery_image_limit"] ] as const).map(([label, used, key]) => { const limit = summary.entitlements.features.find((feature) => feature.key === key)?.value; return <div className="rounded-lg bg-muted/70 p-2" key={key}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium">{used} / {limit === null ? "Unlimited" : typeof limit === "number" ? limit : "Not configured"}</dd></div>; })}<div className="rounded-lg bg-muted/70 p-2"><dt className="text-xs text-muted-foreground">Team members</dt><dd className="mt-1 text-sm font-medium">{site.teamMembers.used} / {site.teamMembers.limit === null ? "Unlimited" : site.teamMembers.limit}</dd><dd className="mt-1 text-xs text-muted-foreground">{site.teamMembers.members} active / {site.teamMembers.pendingInvitations} invited</dd></div></dl></article>)}</div></>}
    </CustomerPortalCard>
  </section>;
}

/** Limit text for an entitlement value: "Unlimited", a number, or "Not configured". */
function limitText(value: boolean | number | null | undefined) { return value === null ? "Unlimited" : typeof value === "number" ? value.toLocaleString() : "Not configured"; }

/** The payment that created the subscription period running now, when there is one. */
function currentPeriodPayment(summary: CustomerSubscriptionSummary, payments: PaymentRequest[], now = Date.now()) {
  return payments.find((payment) => payment.status === "approved" && payment.planKey === summary.currentPlan.planKey && payment.subscriptionPeriod
    && Date.parse(payment.subscriptionPeriod.startedAt) <= now && (!payment.subscriptionPeriod.endsAt || Date.parse(payment.subscriptionPeriod.endsAt) > now));
}

/**
 * Current plan: billing period, renewal date, status, plan name, price and four key benefits, with the existing
 * renewal, reactivation and downgrade controls one click away. Longer explanations live in the details view.
 */
export function CurrentPlanCard({ summary, information, payments = [], controls, temporaryLimits = [] }: { summary: CustomerSubscriptionSummary; information: PublicPlanInformation; payments?: PaymentRequest[]; controls?: Omit<ComponentProps<typeof SubscriptionLifecycleControls>, "summary">; temporaryLimits?: CustomerTemporaryLimit[] }) {
  const subscription = summary.subscription;
  const trialActive = summary.trial.state === "active";
  const isTestPlan = summary.currentPlan.planKey === "test_plan";
  const status = subscription ? statusLabel[subscription.status] : trialActive ? "Trial" : summary.trial.state === "expired" ? "Trial ended" : "No paid subscription";
  const tone = subscription ? statusTone[subscription.status] : trialActive ? "info" : summary.trial.state === "expired" ? "warning" : "neutral";
  const cadence = subscription?.billingPeriod === "yearly" || subscription?.billingPeriod === "monthly" ? subscription.billingPeriod : undefined;
  const billing = isTestPlan ? "Free one-time Test Plan" : cadence === "yearly" ? "Yearly billing" : cadence === "monthly" ? "Monthly billing" : subscription?.billingPeriod === "manual" ? "Legacy manual billing" : trialActive ? "Trial access" : summary.currentPlan.planType === "free" ? "No billing" : "No active billing period";
  const renewal = subscription?.status === "grace" && subscription.expiresAt ? `grace period ends ${graceEndDateLabel(subscription.expiresAt)}`
    : subscription?.status === "expired" && subscription.expiresAt ? `expired ${dateLabel(subscription.expiresAt)}`
    : isTestPlan && summary.testPlanGrant ? `${Date.parse(summary.testPlanGrant.expiresAt) > Date.now() ? "expires" : "expired"} ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(summary.testPlanGrant.expiresAt))}`
    : subscription?.expiresAt ? `${subscription.cancellationScheduled ? "ends" : "renews"} ${dateLabel(subscription.expiresAt)}`
    : (trialActive || summary.trial.state === "expired") && summary.trial.expiresAt ? `trial ${trialActive ? "ends" : "ended"} ${dateLabel(summary.trial.expiresAt)}` : undefined;
  const paid = currentPeriodPayment(summary, payments);
  const catalogPrice = cadence ? pricesForBillingPeriod(information, summary.currentPlan.planKey, cadence)[0] : undefined;
  const per = (period: string | null | undefined) => period === "annual" || period === "yearly" ? "year" : period === "monthly" ? "month" : undefined;
  const price = isTestPlan ? { amount: "Free", note: "No payment or renewal" }
    : paid ? { amount: money(paid.amount, paid.currency), per: per(paid.billingPeriod), note: `Paid ${dateLabel(paid.reviewedAt ?? paid.submittedAt)} · ${shortMethodLabel(paid.method)}` }
    : catalogPrice ? { amount: money(catalogPrice.promotion?.status === "active" ? catalogPrice.promotion.finalAmount : catalogPrice.amount, catalogPrice.currency), per: per(catalogPrice.billingPeriod), note: "Current catalog price" }
    : summary.currentPlan.planType === "free" ? { amount: "Free", note: undefined } : undefined;
  const feature = (key: string) => summary.entitlements.features.find((item) => item.key === key)?.value;
  const websiteLimit = feature("website_limit");
  const contentLimits = [["menu items", feature("menu_item_limit")], ["gallery images", feature("gallery_image_limit")], ["team members", feature("team_member_limit")]] as const;
  const benefits = [
    ["Owned websites", websiteLimit === null ? `${summary.usage.websites} · unlimited` : `${summary.usage.websites} of ${limitText(websiteLimit)}`],
    ["Visitor analytics", feature("visitor_analytics") === true ? "Included" : "Not included"],
    ["Platform branding", feature("remove_branding") === true ? "Removed" : "Shown on your websites"],
    ["Menu, gallery and team", contentLimits.every(([, value]) => value === null) ? "No limits on this plan" : contentLimits.map(([label, value]) => `${limitText(value)} ${label}`).join(" · ")],
  ] as const;
  const pricedType = paid ? paymentWebsiteType(paid) : undefined;
  const renewalCadence = subscription?.renewalBillingPeriod === "yearly" || subscription?.renewalBillingPeriod === "monthly" ? subscription.renewalBillingPeriod : cadence;
  const nextPrice = renewalCadence ? pricesForBillingPeriod(information, summary.currentPlan.planKey, renewalCadence)[0] : undefined;
  const renewalChange = paid && nextPrice && per(paid.billingPeriod) === per(nextPrice.billingPeriod) ? renewalPriceChange(summary, paid, nextPrice) : undefined;
  const featureLabel = (key: string) => information.features.find((item) => item.key === key)?.label ?? key;
  const showControls = Boolean(controls && subscription && controls.information);
  const urgent = subscription?.status === "grace" || subscription?.status === "expired" || subscription?.status === "manually_deactivated" || subscription?.status === "awaiting_payment";

  return <section aria-labelledby="current-plan-heading" className="overflow-hidden rounded-card border border-border bg-card text-card-foreground shadow-raised">
    <CustomerPortalCardHead title="Current plan" titleId="current-plan-heading" description={[billing, renewal].filter(Boolean).join(" · ")} actions={<CustomerPortalStatusBadge dot tone={tone}>{status}</CustomerPortalStatusBadge>}/>
    <div className="grid gap-5 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">{summary.currentPlan.planName}</p>
        {price ? <p className="mt-1.5 text-[28px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-foreground">{price.amount}{"per" in price && price.per && <span className="ml-1 text-sm font-normal text-muted-foreground">/ {price.per}</span>}</p> : <p className="mt-1.5 text-sm text-muted-foreground">No price recorded for this period</p>}
        {price?.note && <p className="mt-1 text-xs leading-5 text-muted-foreground">{price.note}</p>}
        {pricedType && <p className="mt-1 text-xs leading-5 text-muted-foreground">Priced for {ACCOUNT_CATEGORY_LABELS[pricedType]} · your price is locked until renewal</p>}
      </div>
      <dl className="grid min-w-0 gap-x-6 gap-y-2.5 text-sm sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        {benefits.map(([label, value]) => <div className="contents" key={label}><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 font-medium text-foreground">{value}</dd></div>)}
      </dl>
    </div>
    {renewalChange && <div className="mx-4 mb-4 rounded-control border border-border bg-surface-secondary p-3 text-sm sm:mx-5" role="note">
      <p className="font-semibold text-foreground">Renews at {money(renewalChange.nextAmount, renewalChange.currency)} from {dateLabel(renewalChange.renewsAt)}</p>
      <p className="mt-1 leading-5 text-secondary-foreground">That’s the current {pricedType ? `${ACCOUNT_CATEGORY_LABELS[pricedType]} ` : ""}price for {summary.currentPlan.planName} {renewalCadence === "yearly" ? "yearly" : "monthly"} billing{renewalChange.offer ? `, with the ${renewalChange.offer} offer` : ""}. You keep paying {money(renewalChange.paidAmount, renewalChange.currency)} until then.</p>
    </div>}
    {temporaryLimits.length > 0 && <section aria-labelledby="temporary-limits-heading" className="border-t border-border px-4 py-3.5 sm:px-5">
      <h3 className="text-sm font-semibold text-foreground" id="temporary-limits-heading">Temporary changes</h3>
      <ul className="mt-2 space-y-2">{temporaryLimits.map((limit) => <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm" key={`${limit.featureKey}-${limit.startsAt}`}>
        <span className="min-w-0"><span className="font-medium text-foreground">{featureLabel(limit.featureKey)}</span><span className="text-secondary-foreground"> · {temporaryLimitText(limit, dateLabel)} · temporary</span></span>
        <CustomerPortalStatusBadge tone={limit.status === "active" ? "warning" : "info"}>{temporaryLimitTag(limit)}</CustomerPortalStatusBadge>
      </li>)}</ul>
    </section>}
    {(urgent || subscription?.cancellationScheduled || (subscription?.scheduledDowngradePlanKey && !subscription.scheduledDowngradeAppliedAt) || (isTestPlan && summary.testPlanGrant) || (trialActive && !subscription)) && <div className="space-y-2.5 border-t border-border px-4 py-3.5 text-sm sm:px-5">
      {subscription?.status === "manually_deactivated" && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 leading-6 text-danger"><strong>Business Plus was manually deactivated.</strong> Your assigned plan is Unpaid draft and paid features are inactive.{trialActive ? ` A separate ${summary.trial.planKey ? planNames[summary.trial.planKey] : "account"} trial is active${summary.trial.expiresAt ? ` through ${dateLabel(summary.trial.expiresAt)}` : ""} and provides ${planNames[summary.entitlements.planKey]} access.` : " An active subscription or eligible trial is required to regain access."}</p>}
      {subscription?.status === "grace" && <p className="rounded-control border border-warning/30 bg-warning-soft p-3 leading-6 text-warning">Your paid subscription is in its seven-day grace period. Public websites stay online, but editing and publishing are paused until a renewal payment is approved.</p>}
      {subscription?.status === "expired" && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 leading-6 text-danger">Your paid subscription and grace period have ended. Public websites are suspended; their data is retained. An approved renewal can restore access.</p>}
      {subscription?.status === "awaiting_payment" && <p className="text-secondary-foreground">This subscription is awaiting payment approval. Your plan changes only after an administrator verifies payment.</p>}
      {trialActive && !subscription && <p className="text-secondary-foreground">{summary.trial.durationDays ? `${summary.trial.durationDays}-day ` : ""}trial{summary.trial.planKey ? ` of ${planNames[summary.trial.planKey]}` : ""}. There is no grace period after the trial; request a paid plan to continue.</p>}
      {subscription?.cancellationScheduled && <p className="text-secondary-foreground"><strong className="font-semibold text-foreground">Cancellation scheduled</strong> for {subscription.cancellationEffectiveAt ? dateLabel(subscription.cancellationEffectiveAt) : "the end of the current period"}. Access continues until then.</p>}
      {subscription?.scheduledDowngradePlanKey && !subscription.scheduledDowngradeAppliedAt && <p className="text-secondary-foreground"><strong className="font-semibold text-foreground">Downgrade scheduled</strong> to {planNames[subscription.scheduledDowngradePlanKey]} on {subscription.scheduledDowngradeAt ? dateLabel(subscription.scheduledDowngradeAt) : "the end of the current period"}. Current benefits remain until then.</p>}
      {isTestPlan && summary.testPlanGrant && <TestPlanStatus startedAt={summary.testPlanGrant.grantedAt} expiresAt={summary.testPlanGrant.expiresAt}/>}
    </div>}
    {showControls && <details className="group border-t border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-[13px] font-semibold text-secondary-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5 [&::-webkit-details-marker]:hidden">Renewal and plan options<ChevronDown aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" size={15}/></summary>
      <SubscriptionLifecycleControls summary={summary} {...controls} />
    </details>}
  </section>;
}

const shortMethodLabel = (method: PaymentRequest["method"]) => method === "cbe" ? "CBE transfer" : "telebirr";

/** Payment requests as a compact table; full explanations stay in the details view. */
export function PaymentRequestsTable({ payments, requests = [], activeRequest = false, recoveringId, onRecover }: { payments: PaymentRequest[]; requests?: PlanChangeRequest[]; activeRequest?: boolean; recoveringId?: string; onRecover?(request: PlanChangeRequest): void }) {
  return <CustomerPortalCard aria-labelledby="payment-requests-heading" padding="none">
    <CustomerPortalCardHead title="Payment requests" titleId="payment-requests-heading" description="CBE and telebirr transfers you’ve submitted. Each request keeps the price it was submitted at." actions={<Link className="inline-flex min-h-8 items-center gap-1 text-[13px] font-semibold text-brass underline-offset-2 hover:underline" to="?view=details">Details<ArrowRight aria-hidden="true" size={13}/></Link>}/>
    {payments.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">You have no payment requests. Payment is available for a plan change when payment is due.</p> : <div className="relative overflow-x-auto">
      <table className="portal-card-table w-full min-w-[46rem] text-left text-sm">
        <caption className="sr-only">Payment requests</caption>
        <thead><tr className="border-b border-border bg-surface-secondary text-xs text-muted-foreground"><th className="px-4 py-2.5 font-medium sm:px-5" scope="col">Reference</th><th className="px-3 py-2.5 font-medium" scope="col">Plan</th><th className="px-3 py-2.5 font-medium" scope="col">Method</th><th className="px-3 py-2.5 text-right font-medium" scope="col">Amount</th><th className="px-3 py-2.5 font-medium" scope="col">Submitted</th><th className="px-3 py-2.5 font-medium" scope="col">Status</th><th className="px-4 py-2.5 text-right font-medium sm:px-5" scope="col"><span className="sr-only">Receipt</span></th></tr></thead>
        <tbody>{payments.map((payment) => {
          const originalRequest = requests.find((request) => request.id === payment.planChangeRequestId);
          const recoverable = payment.status === "rejected" && originalRequest?.status === "rejected";
          return <tr className="border-b border-border align-top last:border-0" key={payment.id}>
            <td className="break-all px-4 py-3 font-semibold text-foreground sm:px-5" data-card-title="">{payment.transactionReference}</td>
            <td className="px-3 py-3 text-secondary-foreground" data-label="Plan">{planNames[payment.planKey]} · {customerBillingPeriodLabel(payment.billingPeriod)}{paymentWebsiteType(payment) ? ` · ${ACCOUNT_CATEGORY_LABELS[paymentWebsiteType(payment)!]}` : ""}</td>
            <td className="px-3 py-3 text-secondary-foreground" data-label="Method">{shortMethodLabel(payment.method)}</td>
            <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-foreground" data-label="Amount">{money(payment.amount, payment.currency)}</td>
            <td className="whitespace-nowrap px-3 py-3 text-secondary-foreground" data-label="Submitted"><time dateTime={payment.submittedAt}>{dateLabel(payment.submittedAt)}</time></td>
            <td className="px-3 py-3" data-label="Status"><CustomerPortalStatusBadge dot tone={toneForPayment(payment.status)}>{paymentStatusLabel(payment.status)}</CustomerPortalStatusBadge>
              {payment.status === "rejected" && <p className="mt-1.5 max-w-56 text-xs leading-5 text-danger">{payment.rejectionReason || originalRequest?.decisionReason || "No reason was provided."}</p>}
              {recoverable && onRecover && <CustomerPortalButton className="mt-2" disabled={activeRequest || Boolean(recoveringId)} onClick={() => onRecover(originalRequest)} type="button" variant="outline">{recoveringId === payment.id ? "Starting…" : "Start a new request"}</CustomerPortalButton>}
            </td>
            <td className="px-4 py-3 text-right sm:px-5"><CustomerPaymentReceipt label="Receipt" receiptId={payment.receiptId}/></td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
  </CustomerPortalCard>;
}

export function PaymentProcessSteps() {
  return <CustomerPortalCard aria-labelledby="payment-process-heading" padding="none">
    <CustomerPortalCardHead as="h2" title="How payment and activation work" titleId="payment-process-heading" description="Renewal and plan payments are submitted manually and reviewed by an administrator."/>
    <ol className="grid gap-3 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-5">{[["Request", "Choose a plan or request a renewal."], ["Pay", "Follow the configured payment instructions."], ["Submit", "Enter the transaction reference and upload the receipt."], ["Review", "An administrator verifies the submitted payment."], ["Update", "Subscription changes follow approval; a receipt alone does not verify payment."]].map(([title, description], index) => <li className="flex gap-3 text-sm" key={title}><span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-brass-soft text-xs font-semibold text-brass-strong">{index + 1}</span><span className="min-w-0"><span className="font-semibold text-foreground">{title}</span><span className="mt-0.5 block leading-5 text-secondary-foreground">{description}</span></span></li>)}</ol>
  </CustomerPortalCard>;
}

export function CustomerSubscriptionLoadState({ loading, error, onRetry }: { loading: boolean; error?: string; onRetry(): void }) {
  return loading
    ? <CustomerPortalState className="min-h-40" kind="loading" title="Loading Plans & Billing">Loading your current plan, available options and payment information…</CustomerPortalState>
    : <CustomerPortalState kind="error" title="Plan information is unavailable" actions={<CustomerPortalButton onClick={onRetry} type="button" variant="outline">Try again</CustomerPortalButton>}>{error || "Your plan information could not be loaded."}</CustomerPortalState>;
}

export function CustomerSubscriptionPage() {
  const portal = useCustomerPortal();
  const [summary, setSummary] = useState<CustomerSubscriptionSummary>();
  const [plans, setPlans] = useState<PublicPlanInformation>();
  const [requests, setRequests] = useState<PlanChangeRequest[]>([]);
  const [payments, setPayments] = useState<PaymentRequest[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<Awaited<ReturnType<typeof fetchCustomerPaymentMethods>>["accounts"]>([]);
  const [paymentPrices, setPaymentPrices] = useState<Awaited<ReturnType<typeof fetchCustomerPaymentPrices>>["prices"]>([]);
  const [paymentHistoryAvailable, setPaymentHistoryAvailable] = useState(true);
  const [subscriptionHistory, setSubscriptionHistory] = useState<SubscriptionHistoryEvent[]>([]);
  const [subscriptionHistoryLoading, setSubscriptionHistoryLoading] = useState(true);
  const [subscriptionHistoryError, setSubscriptionHistoryError] = useState("");
  const [subscriptionHistoryHasNext, setSubscriptionHistoryHasNext] = useState(false);
  const [subscriptionHistoryOffset, setSubscriptionHistoryOffset] = useState(0);
  const [paymentOptionsAvailable, setPaymentOptionsAvailable] = useState(true);
  const [accountPricesLoaded, setAccountPricesLoaded] = useState(false);
  const [websiteTypes, setWebsiteTypes] = useState<CustomerWebsiteTypes>();
  const [temporaryLimits, setTemporaryLimits] = useState<CustomerTemporaryLimit[]>([]);
  const [previewType, setPreviewType] = useState<AccountCategoryKey>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<BillingPeriodSelection>("monthly");
  const [selectedDowngradePlanKey, setSelectedDowngradePlanKey] = useState<"free" | "basic">();
  const [confirmingDowngrade, setConfirmingDowngrade] = useState(false);
  const [confirmingDowngradeCancellation, setConfirmingDowngradeCancellation] = useState(false);
  const [selectedRenewalPeriod, setSelectedRenewalPeriod] = useState<RenewalBillingPeriod>();
  const [confirmingBillingPeriodChange, setConfirmingBillingPeriodChange] = useState(false);
  const lifecycleActionLock = useRef(false);
  const [searchParams] = useSearchParams();
  const detailsView = searchParams.get("view") === "details";

  const loadSubscriptionHistory = useCallback(async (offset = 0, append = false) => {
    setSubscriptionHistoryLoading(true);
    setSubscriptionHistoryError("");
    try {
      const page = await fetchCustomerSubscriptionHistory({ limit: 25, offset });
      setSubscriptionHistory((current) => append ? [...current, ...page.events] : page.events);
      setSubscriptionHistoryHasNext(page.hasNext);
      setSubscriptionHistoryOffset(page.offset + page.events.length);
    } catch (cause) {
      setSubscriptionHistoryError(safePlanOperationError(cause, "Subscription history is temporarily unavailable. Try again later."));
    } finally {
      setSubscriptionHistoryLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [subscription, publicPlans, planRequests] = await Promise.all([fetchCustomerSubscription(), fetchPublicPlanInformation(), fetchCustomerPlanRequests()]);
      setSummary(subscription); setPlans(publicPlans); setRequests(planRequests.requests);
      void loadSubscriptionHistory(0, false);
      const [historyResult, methodsResult, pricesResult, typesResult, limitsResult] = await Promise.allSettled([fetchCustomerPayments(), fetchCustomerPaymentMethods(), fetchCustomerPaymentPrices(), fetchCustomerWebsiteTypes(), fetchCustomerTemporaryLimits()]);
      setAccountPricesLoaded(pricesResult.status === "fulfilled");
      if (typesResult.status === "fulfilled") setWebsiteTypes(typesResult.value);
      setTemporaryLimits(limitsResult.status === "fulfilled" ? limitsResult.value.limits : []);
      setPaymentHistoryAvailable(historyResult.status === "fulfilled"); if (historyResult.status === "fulfilled") setPayments(historyResult.value.requests);
      setPaymentOptionsAvailable(methodsResult.status === "fulfilled" && pricesResult.status === "fulfilled"); if (methodsResult.status === "fulfilled") setPaymentMethods(methodsResult.value.accounts); if (pricesResult.status === "fulfilled") setPaymentPrices(pricesResult.value.prices);
    } catch (cause) { setError(safePlanOperationError(cause, "Plan information is temporarily unavailable. Your current plan is unchanged. Try again later.")); }
    finally { setLoading(false); }
  }, [loadSubscriptionHistory]);

  useEffect(() => { void load(); }, [load, portal.dashboard?.customer.subscriptionState]);
  const activeRequest = useMemo(() => requests.some((request) => request.status === "awaiting_payment"), [requests]);
  const awaitingPaymentRequests = useMemo(() => requests.filter((request) => request.status === "awaiting_payment"), [requests]);

  const activateTestPlan = async () => {
    if (busy || !summary || summary.testPlanGrant) return;
    setBusy("test-plan"); setMessage("");
    try {
      const activated = await activateCustomerTestPlan();
      setMessage(`Test Plan activated at ${new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"medium"}).format(new Date(activated.grantedAt))}. Your ten-minute access period has started.`);
      await load();
    } catch (cause) {
      notifyPlanFailure(cause, "Test Plan could not be activated. Your current subscription and access were not changed.", () => void activateTestPlan());
    } finally { setBusy(""); }
  };

  const changePlan = async (key: PlanKey, requestType: "plan_change" | "renewal" = "plan_change") => {
    if (activeRequest || busy) return;
    setBusy(key); setMessage("");
    try {
      await requestCustomerPlanChange(key, undefined, requestType);
      setMessage(requestType === "renewal" ? `Your ${planNames[key]} renewal request was sent for administrator review. Your current access remains unchanged until payment is verified.` : `Your request for ${planNames[key]} was sent. Your plan and access change only after payment is verified and the request is approved.`);
      await load();
    } catch (cause) { notifyPlanFailure(cause, "We couldn't submit your plan-change request right now. Your current plan is unchanged. Refresh your request history before trying again."); }
    finally { setBusy(""); }
  };

  const cancelRequest = async (id: string) => {
    if (busy) return;
    setBusy(id); setMessage("");
    try { await cancelCustomerPlanRequest(id); setMessage("Your pending plan-change request was cancelled."); await load(); }
    catch (cause) { notifyPlanFailure(cause, "We couldn't update your plan-change request right now. Your current plan is unchanged. Refresh your request history before trying again.", () => void cancelRequest(id)); }
    finally { setBusy(""); }
  };

  const runReactivateAction = async () => {
    if (busy || lifecycleActionLock.current) return;
    if (!canReactivateSubscription(summary!)) return;
    await runSingleFlightAction(lifecycleActionLock, async () => {
      setBusy("subscription-lifecycle"); setMessage("");
      try {
        await runSubscriptionLifecycleAction("reactivate", {
          reactivate: reactivateCustomerSubscription,
          refresh: load,
        });
        setMessage("Cancellation was cleared. Your current period, billing preference, and any scheduled downgrade remain unchanged.");
      } catch (cause) {
        notifyPlanFailure(cause, "We couldn't reactivate renewal. Your subscription is unchanged; refresh the page and try again if reactivation is still available.", () => void runReactivateAction());
      } finally { setBusy(""); }
    });
  };

  const runDowngradeAction = async (action: "schedule" | "cancel") => {
    if (busy || lifecycleActionLock.current) return;
    const choices = eligibleDowngradePlanKeys(plans!, summary!.currentPlan.planKey);
    if (action === "schedule" ? !selectedDowngradePlanKey || !canScheduleDowngrade(summary!, choices) || !choices.includes(selectedDowngradePlanKey) : !canCancelScheduledDowngrade(summary!)) return;
    const targetPlanKey = selectedDowngradePlanKey;
    await runSingleFlightAction(lifecycleActionLock, async () => {
      setBusy("subscription-lifecycle"); setMessage("");
      try {
        await runScheduledDowngradeAction(action, {
          schedule: scheduleCustomerDowngrade,
          cancel: cancelCustomerScheduledDowngrade,
          refresh: load,
        }, targetPlanKey);
        setConfirmingDowngrade(false); setConfirmingDowngradeCancellation(false); setSelectedDowngradePlanKey(undefined);
        setMessage(action === "schedule"
          ? `A downgrade to ${planNames[targetPlanKey!]} is scheduled for the end of your current period. Your current plan and expiry remain unchanged until then.`
          : "The scheduled downgrade was cancelled. Any separately scheduled subscription cancellation remains unchanged.");
      } catch (cause) {
        notifyPlanFailure(cause, action === "schedule"
          ? "We couldn't schedule this downgrade. Your current subscription is unchanged; refresh the plan options and try again if it is still available."
          : "We couldn't cancel this scheduled downgrade. Your subscription controls are unchanged; refresh and try again if cancellation is still available.");
      } finally { setBusy(""); }
    });
  };

  const runBillingPeriodAction = async () => {
    if (busy || lifecycleActionLock.current || !selectedRenewalPeriod || !summary || !plans) return;
    const available = availableRenewalBillingPeriods(summary, plans);
    if (!available.includes(selectedRenewalPeriod) || selectedRenewalPeriod === selectedRenewalBillingPeriod(summary)) return;
    await runSingleFlightAction(lifecycleActionLock, async () => {
      setBusy("billing-period"); setMessage("");
      try {
        await runRenewalBillingPeriodAction(selectedRenewalPeriod, selectedRenewalBillingPeriod(summary), {
          update: updateCustomerRenewalBillingPeriod,
          refresh: load,
        });
        setConfirmingBillingPeriodChange(false); setSelectedRenewalPeriod(undefined);
        setMessage(`Your ${selectedRenewalPeriod} billing preference is now set for the next renewal. Your current expiry, plan benefits, cancellation, and scheduled downgrade were not changed.`);
      } catch (cause) {
        notifyPlanFailure(cause, "We couldn't update your next-renewal billing preference. Your current subscription and scheduled changes are unchanged; refresh and try again if the option is still available.");
      } finally { setBusy(""); }
    });
  };

  const recoverRejectedPayment = async (payment: PaymentRequest, request: PlanChangeRequest) => {
    if (activeRequest || busy || payment.status !== "rejected" || request.status !== "rejected") return;
    setBusy(payment.id); setMessage("");
    try {
      await requestCustomerPlanChange(request.requestedPlanKey, undefined, request.requestType);
      setMessage("A new request is ready for payment. Review the current price and promotion, then submit corrected payment information. The rejected attempt remains unchanged in your history.");
      await load();
    } catch (cause) {
      notifyPlanFailure(cause, "We couldn't start a new payment request. Your plan or current pricing may have changed; review the available plans and request again. The rejected payment remains unchanged.");
    } finally { setBusy(""); }
  };

  if (loading && !summary) return <CustomerSubscriptionLoadState loading onRetry={() => void load()} />;
  if (!summary || !plans) return <CustomerSubscriptionLoadState error={error} loading={false} onRetry={() => void load()} />;
  const activeTrialPlanName = summary.trial.planKey ? planNames[summary.trial.planKey] : "account";
  const trialExpiryLabel = summary.trial.expiresAt ? dateLabel(summary.trial.expiresAt) : undefined;
  const effectiveAccessPlanName = planNames[summary.entitlements.planKey];
  const account = websiteTypes?.accountCategory;
  const typeLabel = account?.categoryKey ? ACCOUNT_CATEGORY_LABELS[account.categoryKey] : undefined;
  const currentPlanKey = summary.currentPlan.planKey;
  const ownPricing = accountPricesLoaded ? accountPricing(paymentPrices) : undefined;
  // Upcoming offers come only with the public prices; keep them next to the account's own prices.
  const withUpcoming = (prices: NonNullable<PublicPlanInformation["pricing"]>) => prices.map((price) => { const upcoming = plans.pricing?.find((item) => item.planKey === price.planKey && item.billingPeriod === price.billingPeriod && item.currency === price.currency)?.upcomingPromotions; return upcoming ? { ...price, upcomingPromotions: upcoming } : price; });
  // Plan cards show the account's own prices. The current plan keeps a period closed to new requests, because renewals stay open.
  const accountPlans: PublicPlanInformation = ownPricing ? { ...plans, pricing: withUpcoming([...ownPricing.pricing, ...ownPricing.all.filter((price) => price.planKey === currentPlanKey && ownPricing.isClosed(currentPlanKey, price.billingPeriod as CatalogPeriod))]) } : plans;
  const renewalPlans: PublicPlanInformation = ownPricing ? { ...plans, pricing: withUpcoming(ownPricing.all) } : plans;
  const previewing = account === null && previewType ? websiteTypes?.types.find((type) => type.categoryKey === previewType) : undefined;
  const comparisonPlans: PublicPlanInformation = previewing ? { ...plans, pricing: websiteTypePricing(previewing) } : accountPlans;
  const typeBadge = accountTypeBadge(account);

  const lifecycleControls: Omit<ComponentProps<typeof SubscriptionLifecycleControls>, "summary"> = {
    information: renewalPlans,
    busy: Boolean(busy),
    confirmingDowngrade,
    confirmingDowngradeCancellation,
    confirmingBillingPeriodChange,
    selectedDowngradePlanKey,
    selectedRenewalPeriod,
    onChooseRenewalPeriod: (period) => {
      const available = availableRenewalBillingPeriods(summary, plans);
      if (!busy && available.includes(period) && period !== selectedRenewalBillingPeriod(summary)) {
        setSelectedRenewalPeriod(period); setConfirmingBillingPeriodChange(true); setMessage("");
      }
    },
    onConfirmRenewalPeriod: () => void runBillingPeriodAction(),
    onDismissRenewalPeriod: () => { if (!busy) { setConfirmingBillingPeriodChange(false); setSelectedRenewalPeriod(undefined); } },
    onReactivate: () => void runReactivateAction(),
    onChooseDowngrade: (planKey) => { if (!busy && canScheduleDowngrade(summary, eligibleDowngradePlanKeys(plans, summary.currentPlan.planKey))) { setSelectedDowngradePlanKey(planKey); setConfirmingDowngrade(true); } },
    onConfirmDowngrade: () => void runDowngradeAction("schedule"),
    onDismissDowngrade: () => { if (!busy) { setConfirmingDowngrade(false); setSelectedDowngradePlanKey(undefined); } },
    onBeginDowngradeCancellation: () => { if (!busy && canCancelScheduledDowngrade(summary)) setConfirmingDowngradeCancellation(true); },
    onConfirmDowngradeCancellation: () => void runDowngradeAction("cancel"),
    onDismissDowngradeCancellation: () => { if (!busy) setConfirmingDowngradeCancellation(false); },
  };
  const recover = (request: PlanChangeRequest) => { const payment = payments.find((item) => item.planChangeRequestId === request.id && item.status === "rejected"); if (payment) void recoverRejectedPayment(payment, request); };
  const feedback = <>
    {error && <CustomerPortalState kind="error" title="Some billing information needs attention">{error}</CustomerPortalState>}
    {message && <p className={alertClassName({ tone: "success" })} role="status">{message}</p>}
  </>;

  if (detailsView) return <div className="space-y-6">
    <CustomerPortalPageHeader title="Billing details" description="Plan details, website usage, requests and the full subscription history." actions={<Link className={buttonClassName({ variant: "secondary" })} to="/customer/subscription"><ArrowLeft aria-hidden="true" size={15}/>Plans &amp; Billing</Link>} />
    {feedback}
    <PaymentProcessSteps/>
    <CustomerSubscriptionOverview summary={summary}/>
    <PlanChangeRequestHistory busy={busy} onCancel={(id) => void cancelRequest(id)} requests={requests} />
    {!paymentHistoryAvailable ? <CustomerPortalCard aria-label="Payment history unavailable"><h3 className="text-[15px] font-semibold text-foreground">Payment requests</h3><p className="mt-2 text-sm text-muted-foreground" role="status">Payment history is temporarily unavailable.</p><CustomerPortalButton className="mt-3" onClick={() => void load()} type="button" variant="outline">Refresh payment history</CustomerPortalButton></CustomerPortalCard> : <PaymentHistory activeRequest={activeRequest} onRecover={recover} payments={payments} recoveringId={busy} requests={requests} subscription={summary.subscription} />}
    <CustomerSubscriptionHistoryTimeline events={subscriptionHistory} loading={subscriptionHistoryLoading} error={subscriptionHistoryError} hasNext={subscriptionHistoryHasNext} onLoadMore={() => void loadSubscriptionHistory(subscriptionHistoryOffset, true)} onRetry={() => void loadSubscriptionHistory(subscriptionHistory.length ? subscriptionHistoryOffset : 0, subscriptionHistory.length > 0)} />
  </div>;

  return <div className="space-y-6">
    <CustomerPortalPageHeader title="Plans & Billing" description="Your plan, payments and renewal preferences." actions={<>{typeBadge && <CustomerPortalStatusBadge tone={account?.categoryKey ? "accent" : "neutral"}>{typeBadge}</CustomerPortalStatusBadge>}<Link className={buttonClassName({ variant: "ghost" })} to="?view=details">Billing details<ArrowRight aria-hidden="true" size={15}/></Link><Link className={buttonClassName({ variant: "secondary" })} to="/customer/support"><LifeBuoy aria-hidden="true" size={15}/>Billing help</Link></>} />
    {feedback}

    <CurrentPlanCard controls={lifecycleControls} information={renewalPlans} payments={payments} summary={summary} temporaryLimits={temporaryLimits}/>

    {awaitingPaymentRequests.length > 0 && <section aria-labelledby="complete-payment-heading" className="space-y-3">
      <div><h2 className="text-[17px] font-semibold text-foreground" id="complete-payment-heading">Complete your payment</h2><p className="mt-0.5 text-[13px] text-muted-foreground">Transfer with CBE or telebirr, then submit the reference and receipt. An administrator verifies it before your plan changes.</p></div>
      {awaitingPaymentRequests.map((request) => <section aria-label={`Payment submission for ${planNames[request.requestedPlanKey]}`} className="space-y-3" key={request.id}>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card px-4 py-3 sm:px-5"><p className="text-sm"><span className="font-semibold text-foreground">{request.requestType === "renewal" ? `${planNames[request.requestedPlanKey]} renewal` : `${planNames[request.currentPlanKey]} → ${planNames[request.requestedPlanKey]}`}</span><span className="text-muted-foreground"> · requested {dateLabel(request.createdAt)}</span></p><CustomerPortalButton disabled={Boolean(busy)} onClick={() => void cancelRequest(request.id)} type="button" variant="outline">{busy === request.id ? "Cancelling…" : "Cancel request"}</CustomerPortalButton></div>
        {payments.filter((payment) => payment.planChangeRequestId === request.id && payment.status === "pending").map((payment) => <CustomerPaymentConfirmation key={payment.id} payment={payment} requestType={request.requestType} subscription={summary.subscription} />)}
        {!paymentHistoryAvailable && !payments.some((payment) => payment.planChangeRequestId === request.id && payment.status === "pending") && <CustomerPortalState kind="empty" title="Payment submission temporarily unavailable">Payment history could not be loaded, so we cannot confirm whether a payment is already pending. Refresh before submitting.</CustomerPortalState>}
        {paymentHistoryAvailable && !payments.some((payment) => payment.planChangeRequestId === request.id && payment.status === "pending") && !paymentOptionsAvailable && <CustomerPortalState kind="empty" title="Payment options are unavailable">Your request is still awaiting payment. Try refreshing in a moment.</CustomerPortalState>}
        {paymentHistoryAvailable && paymentOptionsAvailable && !payments.some((payment) => payment.planChangeRequestId === request.id && payment.status === "pending") && <CustomerPaymentSubmission methods={paymentMethods} onSubmitted={async (payment) => { setMessage("Payment submitted for verification. Your plan has not changed yet."); setPayments((current) => [payment, ...current.filter((item) => item.id !== payment.id)]); await load(); }} prices={paymentPrices} preferredBillingPeriod={period === "yearly" ? "annual" : "monthly"} request={request} subscription={summary.subscription} />}
      </section>)}
    </section>}

    <section aria-labelledby="choose-plan-heading" className="space-y-4">
      <div><h2 className="text-[17px] font-semibold text-foreground" id="choose-plan-heading">Choose your plan</h2><p className="mt-0.5 text-[13px] text-muted-foreground">Prices are confirmed when you submit payment. Plan changes take effect after an administrator approves the payment.</p></div>
      {!(summary.currentPlan.planKey === "test_plan" && summary.subscription?.status === "active") && <PlanComparison information={comparisonPlans} currentPlanKey={summary.currentPlan.planKey} currentEntitlements={summary.entitlements} period={period} onPeriodChange={setPeriod} activeRequest={activeRequest} busy={Boolean(busy)} onChangePlan={(key, requestType) => void changePlan(key, requestType)}
        isClosed={previewing ? undefined : ownPricing?.isClosed}
        previewNote={previewing ? `Preview of ${ACCOUNT_CATEGORY_LABELS[previewing.categoryKey]} prices. You choose your website type when you set up your first website.` : undefined}
        header={typeLabel ? <div><h3 className="text-sm font-semibold text-foreground">Prices for {typeLabel} websites</h3><p className="mt-0.5 text-[13px] text-muted-foreground">Your account builds {typeLabel} websites, so these are your prices.</p></div>
          : account?.needsReview ? <div><h3 className="text-sm font-semibold text-foreground">Your current prices</h3><p className="mt-0.5 max-w-2xl text-[13px] text-muted-foreground">Your account has websites of more than one type, so we’re reviewing it. Your prices stay the same until then.</p></div>
          : account === null && websiteTypes ? <div><h3 className="text-sm font-semibold text-foreground">Preview prices by website type</h3><p className="mt-0.5 max-w-2xl text-[13px] text-muted-foreground">You choose your website type when you set up your first website. Prices can differ by type.</p>
            <div aria-label="Preview prices for a website type" className="mt-2 flex flex-wrap gap-1.5" role="group">{[undefined, ...AccountCategoryKeySchema.options].map((key) => <button aria-pressed={previewType === key} className={`min-h-8 rounded-full border px-3 text-[13px] font-medium transition-colors pointer-coarse:min-h-10 ${previewType === key ? "border-brass bg-brass-soft text-foreground" : "border-border text-secondary-foreground hover:text-foreground"}`} key={key ?? "current"} onClick={() => setPreviewType(key)} type="button">{key ? ACCOUNT_CATEGORY_LABELS[key] : "Current prices"}</button>)}</div></div>
          : undefined} />}
      <p className="text-xs leading-5 text-muted-foreground">New prices apply to new requests and renewals. A price you’ve paid stays locked until your renewal date.</p>
      <CustomerPortalCard aria-label="Free one-time Test Plan" className="border-dashed" padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-semibold text-foreground">Test Plan <span className="font-normal text-muted-foreground">· Free · 10 minutes · once per account</span></h3><p className="mt-0.5 max-w-3xl text-[13px] leading-5 text-muted-foreground">Business Plus features and limits, starting immediately. No payment or approval.</p></div>
          {summary.testPlanGrant ? <CustomerPortalStatusBadge tone="neutral">Already used</CustomerPortalStatusBadge> : <CustomerPortalButton disabled={Boolean(busy) || activeRequest || summary.subscription?.status === "active" || summary.subscription?.status === "grace" || summary.trial.state === "active"} onClick={() => void activateTestPlan()} type="button" variant="outline">{busy === "test-plan" ? "Activating…" : "Activate Test Plan"}</CustomerPortalButton>}
        </div>
        {summary.testPlanGrant && summary.currentPlan.planKey !== "test_plan" && <div className="mt-3"><TestPlanStatus startedAt={summary.testPlanGrant.grantedAt} expiresAt={summary.testPlanGrant.expiresAt}/></div>}
        {!summary.testPlanGrant && (summary.subscription?.status === "active" || summary.subscription?.status === "grace") && <p className="mt-2 text-[13px] text-muted-foreground">Unavailable while your subscription is active. Your current plan and access will remain unchanged.</p>}
        {!summary.testPlanGrant && summary.trial.state === "active" && <p className="mt-2 text-[13px] text-muted-foreground">Unavailable while your {summary.trial.durationDays ? `${summary.trial.durationDays}-day ` : ""}{activeTrialPlanName} trial is active{trialExpiryLabel ? ` through ${trialExpiryLabel}` : ""}. The trial currently provides {effectiveAccessPlanName} access.</p>}
        {!summary.testPlanGrant && activeRequest && <p className="mt-2 text-[13px] text-muted-foreground">Complete or cancel your outstanding payment request before activating Test Plan.</p>}
      </CustomerPortalCard>
    </section>

    {!paymentHistoryAvailable ? <CustomerPortalCard aria-label="Payment history unavailable"><h2 className="text-[15px] font-semibold text-foreground">Payment requests</h2><p className="mt-2 text-sm text-muted-foreground" role="status">Payment history is temporarily unavailable. Your plan and request data are still shown above.</p><CustomerPortalButton className="mt-3" onClick={() => void load()} type="button" variant="outline">Refresh payment history</CustomerPortalButton></CustomerPortalCard>
      : <PaymentRequestsTable activeRequest={activeRequest} onRecover={recover} payments={payments} recoveringId={busy} requests={requests}/>}
  </div>;
}
