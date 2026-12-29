import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, BadgeCheck, Bell, ChevronRight, CircleAlert, CreditCard, Eye, Globe2, ImagePlus, LifeBuoy, Lock, MessageSquare, Plus, Send, Star, Store, UserPlus, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import type { CustomerNotification, CustomerSubscriptionSummary } from "@habesha/contracts";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerWebsiteCard } from "@/features/customer/CustomerWebsiteCard";
import { CustomerWebsiteHero } from "@/features/customer/CustomerWebsiteHero";
import { CustomerSelect } from "@/components/CustomerSelect";
import { fetchCustomerPayments, fetchCustomerPlanRequests, fetchCustomerSubscription } from "@/features/customer/subscriptionApi";
import { buildDashboardPaymentNotices, type DashboardPaymentNotice } from "@/features/customer/paymentExperience";
import { CustomerPaymentNotices } from "@/features/customer/CustomerPaymentNotices";
import { TestPlanStatus } from "@/features/customer/TestPlanStatus";
import { combinedPeriodChange, type AnalyticsReport } from "@/features/customer/analyticsComparison";
import { canCompareTraffic, PeriodChangeLabel, TrafficComparisonChart, TrafficLegend } from "@/features/customer/AnalyticsComparisonUI";
import { useOverviewAnalytics, useUnmoderatedReviews, useWebsitePublications } from "@/features/customer/useCustomerOverviewData";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { CustomerFirstWebsitePrompt, CustomerPortalCard, CustomerPortalCardHead, CustomerPortalPageHeader, CustomerPortalRating, CustomerPortalState } from "@/components/CustomerPortalUI";
import { buttonClassName } from "@/components/ui/button";
import { alertClassName } from "@/components/ui/alert";
import { guidance } from "@/content/guidance";

function dateLabel(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }
const planNames = { legacy_free: "Unpaid draft", free: "Essential", basic: "Professional", premium: "Business Plus", test_plan: "Test Plan" } as const;

/** "Today, 09:10", "Yesterday, 18:02", or "Dec 6" for older events, in the viewer's time zone. */
function activityTime(value: string, now = new Date()) {
  const date = new Date(value);
  const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= startOfToday) return `Today, ${time}`;
  if (date.getTime() >= startOfToday - 86_400_000) return `Yesterday, ${time}`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }).format(date);
}

function notificationIcon(type: CustomerNotification["type"]) {
  if (type.startsWith("payment_approved") || type === "subscription_activated" || type === "subscription_renewed" || type === "business_plus_activated") return BadgeCheck;
  if (type.startsWith("payment") || type.startsWith("plan_") || type.startsWith("subscription") || type.startsWith("business_plus") || type.startsWith("trial")) return CreditCard;
  if (type.startsWith("team_")) return UserPlus;
  if (type.startsWith("support")) return MessageSquare;
  if (type === "website_published" || type.startsWith("publication")) return Send;
  return Bell;
}

const linkClass = "inline-flex min-h-8 items-center gap-1 text-[13px] font-semibold text-brass underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** A summary tile that is one link, so the whole card is clickable. */
function StatCard({ to, icon: Icon, label, value, meta, ariaLabel }: { to: string; icon: LucideIcon; label: string; value: ReactNode; meta: ReactNode; ariaLabel: string }) {
  return <Link aria-label={ariaLabel} className="metric" to={to}>
    <span className="metric-top"><span aria-hidden="true" className="metric-symbol"><Icon strokeWidth={1.8}/></span>{label}<ArrowUpRight aria-hidden="true" size={16}/></span>
    <span className="metric-number">{value}</span>
    <span className="metric-meta">{meta}</span>
  </Link>;
}

type OverviewReview = Extract<ReturnType<typeof useUnmoderatedReviews>, { status: "ready" }>["value"][number];
type NextStep = { key: string; icon: LucideIcon; title: string; text: string; to: string; cta: string };

function NextSteps({ steps, loading }: { steps: NextStep[]; loading: boolean }) {
  return <CustomerPortalCard aria-labelledby="next-steps-heading" className="flex min-w-0 flex-col" padding="none">
    <CustomerPortalCardHead title="Up next" titleId="next-steps-heading"/>
    {steps.length ? <ul className="task-list">{steps.map((step) => <li key={step.key}><Link className="task" to={step.to}>
      <span aria-hidden="true" className="symbol"><step.icon size={18} strokeWidth={1.8}/></span>
      <span className="min-w-0">{step.title}<small>{step.text}</small><span className="sr-only"> {step.cta}</span></span>
      <ChevronRight aria-hidden="true" size={18}/>
    </Link></li>)}</ul> : <p className="px-5 pb-5 text-sm text-muted-foreground sm:px-6" role="status">{loading ? "Checking your websites…" : "Nothing needs your attention right now."}</p>}
  </CustomerPortalCard>;
}

function ReviewsPanel({ reviews, status, enabled, owns }: { reviews: OverviewReview[]; status: string; enabled: boolean | undefined; owns: boolean }) {
  return <CustomerPortalCard aria-labelledby="latest-reviews-heading" className="flex min-w-0 flex-col" padding="none">
    <CustomerPortalCardHead actions={enabled !== false && <Link className={linkClass} to="/customer/reviews">View all<ArrowUpRight aria-hidden="true" size={14}/></Link>} title="New reviews" titleId="latest-reviews-heading"/>
    {reviews.length ? <ul className="divide-y divide-border px-5 pb-3 sm:px-6">{reviews.slice(0, 3).map((review) => <li className="py-3.5" key={review.id}>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">{review.displayName?.trim() || "A visitor"}<CustomerPortalRating rating={review.rating}/></p>
      <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-muted-foreground">{review.body}</p>
    </li>)}</ul> : <div className="px-5 pb-5 text-sm leading-6 text-muted-foreground sm:px-6">{enabled === false ? <>Customer reviews are not included in your plan. <Link className="font-semibold text-brass underline" to="/customer/subscription">Compare plans</Link></> : status === "error" ? "Reviews are unavailable right now." : !owns ? "Only Owners moderate reviews." : status === "loading" ? "Loading reviews…" : "No reviews are waiting. New reviews from your visitors appear here."}</div>}
  </CustomerPortalCard>;
}

function VisitorsPanel({ state, analyticsEnabled, hasPublishedOwned }: { state: ReturnType<typeof useOverviewAnalytics>; analyticsEnabled: boolean | undefined; hasPublishedOwned: boolean }) {
  if (analyticsEnabled === false) return <CustomerPortalCard aria-labelledby="visitors-heading" className="flex min-w-0 flex-col" padding="none">
    <CustomerPortalCardHead description="Page views, last 30 days" title="Visitors" titleId="visitors-heading"/>
    <CustomerPortalState className="m-4 flex-1" kind="empty" title="Visitor analytics are not included in your plan" actions={<Link className={buttonClassName({ variant: "secondary", size: "sm" })} to="/customer/subscription"><Lock aria-hidden="true" size={14}/>Compare plans</Link>}>Visits are still recorded for your websites. Upgrade to see the report.</CustomerPortalState>
  </CustomerPortalCard>;
  if (!hasPublishedOwned || state.status === "off") return <CustomerPortalCard aria-labelledby="visitors-heading" className="flex min-w-0 flex-col" padding="none">
    <CustomerPortalCardHead description="Page views, last 30 days" title="Visitors" titleId="visitors-heading"/>
    <CustomerPortalState className="m-4 flex-1" kind="empty" title="No visitor data yet" actions={<Link className={buttonClassName({ variant: "secondary", size: "sm" })} to="/customer/websites">Go to websites</Link>}>Analytics start once one of your websites is published and receives its first visit.</CustomerPortalState>
  </CustomerPortalCard>;
  if (state.status === "loading") return <CustomerPortalCard aria-labelledby="visitors-heading" className="flex min-w-0 flex-col" padding="none"><CustomerPortalCardHead description="Page views, last 30 days" title="Visitors" titleId="visitors-heading"/><CustomerPortalState className="m-4 flex-1" kind="loading" title="Loading visitors"/></CustomerPortalCard>;
  if (state.status === "error") return <CustomerPortalCard aria-labelledby="visitors-heading" className="flex min-w-0 flex-col" padding="none"><CustomerPortalCardHead description="Page views, last 30 days" title="Visitors" titleId="visitors-heading"/><CustomerPortalState className="m-4 flex-1" kind="error" title="Visitor analytics are unavailable" actions={<Link className={buttonClassName({ variant: "secondary", size: "sm" })} to="/customer/analytics">Open analytics</Link>}>The report could not be loaded right now.</CustomerPortalState></CustomerPortalCard>;
  const top = [...state.value].sort((left, right) => right.report.pageViews - left.report.pageViews)[0]!;
  const name = top.website.businessName?.trim() || top.website.slug;
  const compare = canCompareTraffic(top.report);
  return <CustomerPortalCard aria-labelledby="visitors-heading" className="flex min-w-0 flex-col" padding="none">
    <CustomerPortalCardHead description={`Page views, last 30 days · ${top.report.pageViews.toLocaleString()} total`} title={`${name} · visitors`} titleId="visitors-heading" actions={<><TrafficLegend compare={compare} currentLabel="This period" previousLabel="Previous"/><Link className={buttonClassName({ variant: "secondary", size: "sm" })} to={`/customer/websites/${encodeURIComponent(top.website.id)}/analytics`}>Open analytics</Link></>}/>
    {top.report.traffic.length ? <TrafficComparisonChart className="h-[220px] sm:h-[250px]" report={top.report}/> : <p className="px-4 py-10 text-center text-sm text-muted-foreground">No traffic in the last 30 days.</p>}
  </CustomerPortalCard>;
}

export function CustomerDashboardPage() {
  const portal = useCustomerPortal();
  const [paymentNotices, setPaymentNotices] = useState<DashboardPaymentNotice[]>([]);
  const [paymentError, setPaymentError] = useState("");
  const [subscription, setSubscription] = useState<CustomerSubscriptionSummary>();
  const [heroId, setHeroId] = useState<string>();
  const dashboard = portal.dashboard;
  const featureValue = (key: string) => portal.entitlements ? portal.entitlements.features.find((feature) => feature.key === key)?.value === true : portal.entitlementsError ? false : undefined;
  const analyticsEnabled = featureValue("visitor_analytics");
  const reviewsEnabled = featureValue("customer_reviews");
  const publications = useWebsitePublications(dashboard?.websites);
  const analytics = useOverviewAnalytics(dashboard?.websites, analyticsEnabled);
  const reviews = useUnmoderatedReviews(dashboard?.websites, reviewsEnabled);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([fetchCustomerPlanRequests(), fetchCustomerPayments()]).then(([plans, payments]) => {
      if (!active) return;
      if (plans.status === "rejected" || payments.status === "rejected") setPaymentError("Plan or payment updates could not be refreshed.");
      setPaymentNotices(buildDashboardPaymentNotices(plans.status === "fulfilled" ? plans.value.requests : [], payments.status === "fulfilled" ? payments.value.requests : []));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void fetchCustomerSubscription().then((current) => { if (active) setSubscription(current); }).catch(() => { if (active) setSubscription(undefined); });
    return () => { active = false; };
  }, [portal.dashboard?.customer.subscriptionState]);

  if (portal.loading && !dashboard) return <div className="flex min-h-[55vh] items-center justify-center text-sm text-muted-foreground" role="status">Loading your workspace…</div>;
  if (portal.needsFirstWebsite && !dashboard) return <CustomerFirstWebsitePrompt loadError={portal.dashboardError} onRetry={portal.retry}/>;
  if (portal.dashboardError || !dashboard) return <section className="mx-auto mt-12 max-w-xl rounded-card border border-border bg-card p-6 text-center"><h1 className="text-xl font-semibold">Your overview is unavailable</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">{portal.dashboardError ?? "We could not load your customer overview."}</p><button className={buttonClassName({ className: "mt-5" })} onClick={portal.retry} type="button">Try again</button></section>;

  const firstName = dashboard.customer.displayName.trim().split(/\s+/u)[0] ?? "";
  const createHref = dashboard.onboardingComplete ? "/customer/onboarding?create=1" : "/customer/onboarding";
  const hasWebsites = dashboard.websites.length > 0;
  // The opening card shows the chosen website; at first the published one, else the most recently edited.
  const heroWebsite = dashboard.websites.find((site) => site.id === heroId) ?? dashboard.websites.find((site) => site.access.website.status === "publicly_accessible") ?? dashboard.websites[0];
  const canCreate = dashboard.websiteUsage.canCreate;
  const ownedWebsites = dashboard.websites.filter((site) => site.membershipRole === "owner");
  const publicCount = dashboard.websites.filter((site) => site.access.website.status === "publicly_accessible").length;
  const draftCount = dashboard.websites.filter((site) => site.access.website.status === "unpublished").length;
  const hasPublishedOwned = ownedWebsites.some((site) => site.access.website.status === "publicly_accessible");
  const currentSubscription = subscription?.subscription;
  const manuallyDeactivated = currentSubscription?.status === "manually_deactivated" || dashboard.customer.subscriptionState === "manually_deactivated";
  const activeTrial = subscription?.trial.state === "active" || ownedWebsites.some((site) => site.access.account.status === "trial_active");
  const trialPlanName = subscription?.trial.planKey ? planNames[subscription.trial.planKey] : dashboard.plan.name;
  const trialExpiry = subscription?.trial.state === "active" && subscription.trial.expiresAt ? dateLabel(subscription.trial.expiresAt) : undefined;
  const isTestPlan = subscription?.currentPlan.planKey === "test_plan";
  const recentActivity = [...portal.notifications].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt)).slice(0, 5);
  const createLink = <Link className={buttonClassName()} to={createHref}><Plus aria-hidden="true" size={16}/>Create website</Link>;

  // Visitors across owned, published websites in the last 30 days, compared with the 30 days before.
  const analyticsReports: AnalyticsReport[] = analytics.status === "ready" ? analytics.value.map((entry) => entry.report) : [];
  const visitors = combinedPeriodChange(analyticsReports, (report) => report.estimatedUniqueVisitors);
  const visitorsTarget = analytics.status === "ready" && analytics.value.length === 1 ? `/customer/websites/${encodeURIComponent(analytics.value[0]!.website.id)}/analytics` : analyticsEnabled === false ? "/customer/subscription" : "/customer/analytics";
  const visitorsValue = analyticsEnabled === false ? "—" : analytics.status === "ready" ? visitors.current.toLocaleString() : analytics.status === "loading" && hasPublishedOwned ? "…" : analytics.status === "error" ? "—" : "0";
  const visitorsMeta = analyticsEnabled === false ? "Not included in your plan" : analytics.status === "ready" ? <PeriodChangeLabel change={visitors.change} periodLabel="previous 30 days"/> : analytics.status === "error" ? "Unavailable right now" : !hasPublishedOwned ? "No published websites yet" : "Loading…";

  const unmoderated = reviews.status === "ready" ? reviews.value : [];
  const reviewsValue = reviewsEnabled === false ? "—" : reviews.status === "ready" ? unmoderated.length : reviews.status === "loading" && ownedWebsites.length ? "…" : reviews.status === "error" ? "—" : 0;
  const reviewsMeta = reviewsEnabled === false ? "Not included in your plan" : reviews.status === "error" ? "Unavailable right now" : !ownedWebsites.length ? "Only Owners moderate reviews" : reviews.status === "ready" ? unmoderated.length ? "Waiting for your approval" : "No reviews waiting" : "Loading…";

  // Next steps come only from real account state; nothing is suggested that the customer cannot act on.
  const steps: NextStep[] = [];
  for (const site of dashboard.websites) {
    const name = site.businessName?.trim() || site.slug;
    const editorHref = `/customer/websites/${encodeURIComponent(site.id)}/editor`;
    const publication = publications[site.id];
    const isPublic = site.access.website.status === "publicly_accessible";
    const canPublish = site.membershipRole === "owner" && site.access.publishing.available;
    if (publication?.approvalRequest?.status === "pending") {
      steps.push({ key: `${site.id}-approval`, icon: Send, title: `${name} is waiting for approval`, text: `Submitted ${dateLabel(publication.approvalRequest.submittedAt)}. An administrator reviews it before it goes live.`, to: editorHref, cta: "View in editor" });
    } else if (canPublish && site.access.website.status === "unpublished") {
      steps.push({ key: `${site.id}-publish`, icon: Globe2, title: `Publish ${name}`, text: "This website is not published yet. Visitors cannot see it until you publish.", to: editorHref, cta: "Open editor" });
    } else if (site.membershipRole === "owner" && site.access.editing.available && !site.access.publishing.available && site.access.website.status === "unpublished") {
      // A free draft: editing is open, publishing waits for a plan.
      steps.push({ key: `${site.id}-ready`, icon: Globe2, title: guidance.dashboard.publishWhenReadyTitle(name), text: guidance.dashboard.publishWhenReadyText, to: "/customer/subscription", cta: guidance.dashboard.publishWhenReadyAction });
    } else if (canPublish && isPublic && publication?.hasUnpublishedChanges) {
      steps.push({ key: `${site.id}-changes`, icon: Send, title: "Publish your changes", text: `${name} has saved edits that visitors can’t see yet.`, to: editorHref, cta: "Review & publish" });
    }
  }
  for (const usage of subscription?.usage.perWebsite ?? []) {
    const site = ownedWebsites.find((item) => item.id === usage.websiteId);
    if (!site || !site.access.editing.available) continue;
    const template = builtInTemplateCatalog.find((item) => item.id === (site.catalogTemplateId ?? site.templateId));
    const missing = [template?.capabilities.modules.includes("menu") && usage.menuItems === 0 ? "menu items" : "", template?.capabilities.sections.includes("gallery") && usage.galleryImages === 0 ? "gallery photos" : ""].filter(Boolean);
    if (!missing.length) continue;
    const name = site.businessName?.trim() || site.slug;
    steps.push({ key: `${site.id}-content`, icon: missing[0] === "menu items" ? UtensilsCrossed : ImagePlus, title: `Finish ${name}`, text: `Add ${missing.join(" and ")} so visitors see your full offer.`, to: `/customer/websites/${encodeURIComponent(site.id)}/editor`, cta: "Continue editing" });
  }
  if (unmoderated.length) {
    const latest = unmoderated[0]!;
    steps.push({ key: "reviews", icon: Star, title: unmoderated.length === 1 ? "Approve a new review" : `Moderate ${unmoderated.length} new reviews`, text: `${latest.displayName?.trim() || "A visitor"} left ${latest.rating} ${latest.rating === 1 ? "star" : "stars"}${latest.targetName ? ` on ${latest.targetName}` : ""} for ${latest.website.businessName?.trim() || latest.website.slug}.`, to: unmoderated.every((review) => review.website.id === latest.website.id) ? `/customer/websites/${encodeURIComponent(latest.website.id)}/reviews` : "/customer/reviews", cta: "Moderate" });
  }
  const blockedOwned = ownedWebsites.filter((site) => !site.access.editing.available && ["paid_grace", "subscription_inactive", "trial_expired"].includes(site.access.editing.reason));
  if (blockedOwned.length) steps.push({ key: "renew", icon: CreditCard, title: "Renew to resume editing", text: `Editing is paused on ${blockedOwned.length === 1 ? blockedOwned[0]!.businessName?.trim() || blockedOwned[0]!.slug : `${blockedOwned.length} websites`} until your subscription is active.`, to: "/customer/subscription", cta: "Plans & Billing" });
  // A first-time customer with one unpublished draft hears about the website limit quietly, not as a warning.
  const firstDraftOnly = ownedWebsites.length === 1 && ownedWebsites[0]!.access.website.status === "unpublished";
  const stepsLoading = hasWebsites && Object.keys(publications).length === 0 && !subscription;

  return <div className="space-y-4">
    <CustomerPortalPageHeader className="mb-6" title={firstName ? `Hello, ${firstName}.` : "Hello."} description="Here is what’s happening across your websites." actions={<><Link className={buttonClassName({ variant: "secondary" })} to="/customer/support"><LifeBuoy aria-hidden="true" size={16}/>Get help</Link>{dashboard.websites.length > 1 && heroWebsite && <div className="w-44"><CustomerSelect ariaLabel="Choose a website" onValueChange={setHeroId} options={dashboard.websites.map((site) => ({ value: site.id, label: site.businessName?.trim() || site.slug }))} value={heroWebsite.id}/></div>}</>}/>

    <CustomerPaymentNotices notices={paymentNotices} customerId={portal.customerId}/>
    {paymentError && <p className="rounded-card border border-border bg-muted px-4 py-3 text-sm text-secondary-foreground" role="status">{paymentError} <Link className="font-semibold text-brass underline" to="/customer/subscription">View Plans &amp; Billing</Link></p>}

    {!canCreate && hasWebsites && firstDraftOnly && <p className="text-sm text-muted-foreground" role="note">{guidance.dashboard.limitSoft(dashboard.plan.websiteLimit ?? ownedWebsites.length)} <Link className="font-semibold text-brass underline" to="/customer/subscription">Compare plans</Link></p>}
    {!canCreate && hasWebsites && !firstDraftOnly && <section aria-label="Website limit" className={alertClassName({ tone: "warning", className: "flex flex-wrap items-center justify-between gap-3 px-4 py-3.5" })}>
      <div className="flex min-w-0 items-start gap-2.5"><CircleAlert aria-hidden="true" className="mt-0.5 shrink-0" size={16}/><p className="min-w-0 text-sm leading-6 text-foreground"><strong className="font-semibold">You have reached the website limit on your current plan.</strong> To create another website, upgrade your plan. Your existing websites are not affected.</p></div>
      <Link className={buttonClassName({ variant: "secondary", size: "sm" })} to="/customer/subscription">Compare plans</Link>
    </section>}
    {manuallyDeactivated && <p className={alertClassName({ tone: "danger", className: "px-4 py-3 text-sm leading-6" })}>Your assigned subscription is Unpaid draft and the paid Business Plus subscription is manually deactivated. {activeTrial ? `A separate ${trialPlanName} trial is active${trialExpiry ? ` through ${trialExpiry}` : ""}. It currently provides ${dashboard.plan.name} features and limits; website usage below reflects that trial access.` : "Paid Business Plus features are inactive. An active subscription or eligible trial is required to regain subscription access."}</p>}
    {isTestPlan && subscription?.testPlanGrant && <CustomerPortalCard padding="sm"><p className="mb-3 text-sm font-semibold">Free, one-time access with Business Plus features and limits. No renewal or grace period.</p><TestPlanStatus startedAt={subscription.testPlanGrant.grantedAt} expiresAt={subscription.testPlanGrant.expiresAt}/></CustomerPortalCard>}
    {currentSubscription?.cancellationScheduled && <p className="rounded-card border border-border bg-muted px-4 py-3 text-sm text-secondary-foreground">Future renewal is scheduled to stop{currentSubscription.cancellationEffectiveAt ? ` on ${dateLabel(currentSubscription.cancellationEffectiveAt)}` : " at the end of the current period"}. Current access remains unchanged.</p>}
    {currentSubscription?.scheduledDowngradePlanKey && !currentSubscription.scheduledDowngradeAppliedAt && <p className="rounded-card border border-border bg-muted px-4 py-3 text-sm text-secondary-foreground">A downgrade to {planNames[currentSubscription.scheduledDowngradePlanKey]} is scheduled{currentSubscription.scheduledDowngradeAt ? ` for ${dateLabel(currentSubscription.scheduledDowngradeAt)}` : " for the end of the current period"}. Review Plans &amp; Billing for details.</p>}

    {heroWebsite ? <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]">
      <CustomerWebsiteHero unpublishedChanges={publications[heroWebsite.id]?.hasUnpublishedChanges} website={heroWebsite}/>
      <NextSteps loading={stepsLoading} steps={steps.slice(0, 4)}/>
    </div> : <CustomerPortalCard className="text-center">
      <span className="symbol mx-auto size-12!"><Store aria-hidden="true" size={22}/></span>
      <h2 className="mt-3 text-[19px] font-semibold tracking-[-0.035em]">{portal.needsFirstWebsite ? "Continue setting up your website" : "You haven’t created a website yet"}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted-foreground">{portal.needsFirstWebsite ? "Complete the guided setup to bring your business online." : "Create a website for your business. Your other workspace features remain available whenever you need them."}</p>
      <div className="mt-4">{canCreate ? createLink : <Link className={buttonClassName({ variant: "secondary" })} to="/customer/subscription">View plans</Link>}</div>
    </CustomerPortalCard>}

    <section aria-label="Account summary" className="metric-grid">
      <StatCard icon={Globe2} ariaLabel={`Owned websites: ${dashboard.websiteUsage.used}. View websites`} label="Owned websites" meta={dashboard.websiteUsage.limit === null ? `Unlimited on ${dashboard.plan.name}` : `${dashboard.plan.name} plan allowance`} to="/customer/websites" value={dashboard.websiteUsage.limit === null ? String(dashboard.websiteUsage.used) : `${dashboard.websiteUsage.used} of ${dashboard.websiteUsage.limit}`}/>
      <StatCard icon={Send} ariaLabel={`Published websites: ${publicCount}. View websites`} label="Published websites" meta={draftCount ? `${draftCount} ${draftCount === 1 ? "draft" : "drafts"} not yet published` : hasWebsites ? "All your websites are live" : "No websites yet"} to="/customer/websites" value={publicCount}/>
      <StatCard icon={Eye} ariaLabel={`Visitors in the last 30 days: ${visitorsValue}. Open analytics`} label="Visitors · 30 days" meta={visitorsMeta} to={visitorsTarget} value={visitorsValue}/>
      <StatCard icon={Star} ariaLabel={`New reviews: ${reviewsValue}. Open reviews`} label="New reviews" meta={reviewsMeta} to={reviewsEnabled === false ? "/customer/subscription" : "/customer/reviews"} value={reviewsValue}/>
    </section>

    <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]">
      <VisitorsPanel analyticsEnabled={analyticsEnabled} hasPublishedOwned={hasPublishedOwned} state={analytics}/>
      <ReviewsPanel enabled={reviewsEnabled} owns={ownedWebsites.length > 0} reviews={unmoderated} status={reviews.status}/>
    </div>

    {dashboard.websites.length > 1 && <section aria-labelledby="dashboard-websites-heading" className="space-y-3 pt-3">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-[19px] font-semibold tracking-[-0.035em]" id="dashboard-websites-heading">Your websites</h2><p className="mt-0.5 text-[13px] text-muted-foreground">{dashboard.websites.length} {dashboard.websites.length === 1 ? "website" : "websites"} in your workspace</p></div><Link className={linkClass} to="/customer/websites">View all<ArrowRight aria-hidden="true" size={14}/></Link></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{dashboard.websites.slice(0, 3).map((website) => <CustomerWebsiteCard compact key={website.id} unpublishedChanges={publications[website.id]?.hasUnpublishedChanges} website={website}/>)}</div>
    </section>}

    <CustomerPortalCard aria-labelledby="recent-activity-heading" padding="none">
      <CustomerPortalCardHead actions={<Link className={linkClass} to="/customer/notifications">All notifications<ArrowRight aria-hidden="true" size={13}/></Link>} title="Recent activity" titleId="recent-activity-heading"/>
      {portal.notificationsError ? <p className="px-5 py-4 text-sm text-muted-foreground sm:px-6" role="status">Notifications could not be loaded. <button className="font-semibold text-brass underline" onClick={() => void portal.refreshNotifications()} type="button">Retry</button></p> : recentActivity.length ? <ul className="divide-y divide-border">{recentActivity.map((notification) => { const Icon = notificationIcon(notification.type); return <li key={notification.id}><Link className="flex min-w-0 items-start gap-3 px-5 py-3.5 transition hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-6" to={notification.targetPath ?? "/customer/notifications"}>
        <span aria-hidden="true" className="flex size-9.5 shrink-0 items-center justify-center rounded-[13px] bg-brass-soft text-brass"><Icon size={17}/></span>
        <span className="min-w-0 flex-1"><span className="flex items-center gap-2 text-sm font-semibold">{notification.title}{!notification.readAt && <span className="shrink-0 rounded-full bg-brass-soft px-2 py-0.5 text-[11px] font-semibold leading-none text-brass">New</span>}</span><span className="mt-0.5 block line-clamp-2 text-[13px] leading-5 text-muted-foreground">{notification.message}</span></span>
        <time className="shrink-0 whitespace-nowrap text-xs text-muted-foreground" dateTime={notification.createdAt} title={new Date(notification.createdAt).toLocaleString()}>{activityTime(notification.createdAt)}</time>
      </Link></li>; })}</ul> : <p className="px-5 py-4 text-sm text-muted-foreground sm:px-6">No activity yet. Payment approvals, website updates and invitations will appear here.</p>}
    </CustomerPortalCard>
    <p className="sr-only" aria-live="polite">{portal.unreadCount ? `${portal.unreadCount} unread notifications` : "No unread notifications"}</p>
  </div>;
}

