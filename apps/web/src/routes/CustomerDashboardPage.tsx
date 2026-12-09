import { useEffect, useState } from "react";
import { ArrowRight, Bell, CircleHelp, CreditCard, Plus, Store, Users } from "lucide-react";
import { Link } from "react-router";
import type { CustomerSubscriptionSummary } from "@habesha/contracts";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerWebsiteCard } from "@/features/customer/CustomerWebsiteCard";
import { fetchCustomerPayments, fetchCustomerPlanRequests, fetchCustomerSubscription } from "@/features/customer/subscriptionApi";
import { buildDashboardPaymentNotices, type DashboardPaymentNotice } from "@/features/customer/paymentExperience";
import { CustomerPaymentNotices } from "@/features/customer/CustomerPaymentNotices";
import { TestPlanStatus } from "@/features/customer/TestPlanStatus";
import { CustomerFirstWebsitePrompt, CustomerPortalCard, CustomerPortalPageHeader, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";

function dateLabel(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }
const planNames = { legacy_free: "Unpaid draft", free: "Essential", basic: "Professional", premium: "Business Plus", test_plan: "Test Plan" } as const;

function subscriptionTone(status?: string) {
  if (status === "active") return "success" as const;
  if (status === "awaiting_payment" || status === "grace") return "warning" as const;
  if (status === "expired" || status === "manually_deactivated") return "error" as const;
  return "neutral" as const;
}

export function CustomerDashboardPage() {
  const portal = useCustomerPortal();
  const [paymentNotices, setPaymentNotices] = useState<DashboardPaymentNotice[]>([]);
  const [paymentError, setPaymentError] = useState("");
  const [subscription, setSubscription] = useState<CustomerSubscriptionSummary>();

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

  if (portal.loading && !portal.dashboard) return <div className="flex min-h-[55vh] items-center justify-center text-sm text-muted-foreground" role="status">Loading your workspace…</div>;
  if (portal.needsFirstWebsite && !portal.dashboard) return <CustomerFirstWebsitePrompt loadError={portal.dashboardError} onRetry={portal.retry}/>;
  if (portal.dashboardError || !portal.dashboard) return <section className="mx-auto mt-12 max-w-xl rounded-2xl border border-border bg-card p-6 text-center"><h1 className="text-xl font-semibold">Your overview is unavailable</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">{portal.dashboardError ?? "We could not load your customer overview."}</p><button className="mt-5 inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover" onClick={portal.retry} type="button">Try again</button></section>;

  const dashboard = portal.dashboard;
  const welcomeName = dashboard.customer.displayName.trim();
  const createHref = dashboard.onboardingComplete ? "/customer/onboarding?create=1" : "/customer/onboarding";
  const hasWebsites = dashboard.websites.length > 0;
  const unread = portal.notifications.filter((notification) => !notification.readAt).slice(0, 3);
  const publicCount = dashboard.websites.filter((site) => site.access.website.status === "publicly_accessible").length;
  const activeCollaborators = subscription?.usage.perWebsite.reduce((total, site) => total + site.teamMembers.members, 0);
  const currentSubscription = subscription?.subscription;
  const subscriptionStatus = dashboard.customer.subscriptionState ?? currentSubscription?.status ?? (subscription?.trial.state === "active" ? "active" : subscription?.trial.state === "expired" ? "expired" : undefined);
  const manuallyDeactivated = currentSubscription?.status === "manually_deactivated" || dashboard.customer.subscriptionState === "manually_deactivated";
  const activeTrial = subscription?.trial.state === "active" || dashboard.websites.some((site) => site.membershipRole === "owner" && site.access.account.status === "trial_active");
  const trialPlanName = subscription?.trial.planKey ? planNames[subscription.trial.planKey] : dashboard.plan.name;
  const trialExpiry = subscription?.trial.state === "active" && subscription.trial.expiresAt ? dateLabel(subscription.trial.expiresAt) : undefined;
  const assignedPlanName = subscription?.currentPlan.planName ?? (manuallyDeactivated ? "Unpaid draft" : dashboard.plan.name);

  return <div className="space-y-6">
    <CustomerPortalPageHeader title={welcomeName ? `Welcome, ${welcomeName}` : "Welcome back"} actions={hasWebsites && dashboard.websiteUsage.canCreate ? <Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={createHref}><Plus aria-hidden="true" size={16}/>Create website</Link> : undefined}/>

    <CustomerPaymentNotices notices={paymentNotices} customerId={portal.customerId}/>
    {paymentError && <p className="rounded-xl border border-border bg-muted px-4 py-3 text-sm text-secondary-foreground" role="status">{paymentError} <Link className="font-semibold text-primary underline" to="/customer/subscription">View Plans &amp; Billing</Link></p>}

    {hasWebsites && <section aria-label="Account summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <CustomerPortalCard><p className="text-xs font-medium text-muted-foreground">Website usage</p><p className="mt-1 text-2xl font-semibold tabular-nums">{dashboard.websiteUsage.used}<span className="ml-1 text-sm font-normal text-muted-foreground">/ {dashboard.websiteUsage.limit ?? "Unlimited"}</span></p></CustomerPortalCard>
      <CustomerPortalCard><p className="text-xs font-medium text-muted-foreground">Published websites</p><p className="mt-1 text-2xl font-semibold tabular-nums">{publicCount}</p></CustomerPortalCard>
      {activeCollaborators !== undefined && <CustomerPortalCard><p className="text-xs font-medium text-muted-foreground">Active collaborators</p><p className="mt-1 text-2xl font-semibold tabular-nums">{activeCollaborators}</p></CustomerPortalCard>}
    </section>}

    <section aria-labelledby="current-subscription-heading" className="overflow-hidden rounded-2xl border border-border/80 bg-card text-card-foreground">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{manuallyDeactivated ? "Assigned subscription" : "Account subscription"}</p><h2 className="mt-1 text-xl font-semibold" id="current-subscription-heading">{assignedPlanName}</h2></div>
        <CustomerPortalStatusBadge tone={manuallyDeactivated ? "error" : subscriptionTone(subscriptionStatus)}>{subscription?.currentPlan.planKey === "test_plan" ? (Date.parse(subscription.testPlanGrant?.expiresAt ?? "") > Date.now() ? "Active" : "Expired") : manuallyDeactivated ? "Manually deactivated" : subscriptionStatus?.replaceAll("_", " ") ?? "Plan assigned"}</CustomerPortalStatusBadge>
      </div>
      {manuallyDeactivated && <p className="mx-5 mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm leading-6 text-rose-950 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100 sm:mx-6">Your assigned subscription is Unpaid draft and the paid Business Plus subscription is manually deactivated. {activeTrial ? `A separate ${trialPlanName} trial is active${trialExpiry ? ` through ${trialExpiry}` : ""}. It currently provides ${dashboard.plan.name} features and limits; website usage below reflects that trial access.` : "Paid Business Plus entitlements are inactive. An active subscription or eligible trial is required to regain subscription access."}</p>}
      {subscription?.currentPlan.planKey === "test_plan" && subscription.testPlanGrant && <div className="mx-5 my-4 rounded-lg border border-primary/30 bg-muted/20 p-4 sm:mx-6"><p className="mb-3 text-sm font-semibold">Free, one-time access with Business Plus features and limits. No renewal or grace period.</p><TestPlanStatus startedAt={subscription.testPlanGrant.grantedAt} expiresAt={subscription.testPlanGrant.expiresAt}/></div>}
      <div className={`grid gap-4 px-5 py-4 sm:grid-cols-2 sm:px-6 ${subscription?.currentPlan.planKey === "test_plan" ? "hidden" : ""}`}>
        <div><p className="text-xs text-muted-foreground">Billing</p><p className="mt-1 text-sm font-medium">{subscription?.currentPlan.planKey === "test_plan" ? "Free, one-time Test Plan" : manuallyDeactivated && activeTrial ? `Separate trial · ${trialPlanName}` : currentSubscription?.billingModel === "manual" ? "Manual billing" : currentSubscription?.billingModel === "annual" ? "Annual billing" : currentSubscription?.billingModel === "monthly" ? "Monthly billing" : subscription?.trial.state === "active" ? "Trial period" : "Plan assigned to your account"}</p></div>
        <div><p className="text-xs text-muted-foreground">{manuallyDeactivated && activeTrial ? "Trial started" : "Started"}</p><p className="mt-1 text-sm font-medium">{manuallyDeactivated && activeTrial && subscription?.trial.startedAt ? dateLabel(subscription.trial.startedAt) : currentSubscription?.startedAt ? dateLabel(currentSubscription.startedAt) : subscription?.trial.startedAt ? dateLabel(subscription.trial.startedAt) : "Not activated"}</p></div>
        <div><p className="text-xs text-muted-foreground">{manuallyDeactivated && activeTrial ? "Trial expiry" : "Renewal or expiry"}</p><p className="mt-1 text-sm font-medium">{manuallyDeactivated && activeTrial && trialExpiry ? trialExpiry : currentSubscription?.expiresAt ? dateLabel(currentSubscription.expiresAt) : subscription?.trial.state === "active" && subscription.trial.expiresAt ? dateLabel(subscription.trial.expiresAt) : "No end date recorded"}</p></div>
        {currentSubscription?.cancellationScheduled && <p className="rounded-lg bg-muted px-3 py-2 text-sm text-secondary-foreground sm:col-span-2">Future renewal is scheduled to stop{currentSubscription.cancellationEffectiveAt ? ` on ${dateLabel(currentSubscription.cancellationEffectiveAt)}` : " at the end of the current period"}. Current access remains unchanged.</p>}
        {currentSubscription?.scheduledDowngradePlanKey && <p className="rounded-lg bg-muted px-3 py-2 text-sm text-secondary-foreground sm:col-span-2">A downgrade to {planNames[currentSubscription.scheduledDowngradePlanKey]} is scheduled{currentSubscription.scheduledDowngradeAt ? ` for ${dateLabel(currentSubscription.scheduledDowngradeAt)}` : " for the end of the current period"}. Review Plans &amp; Billing for details.</p>}
      </div>
      <div className="border-t border-border px-5 py-3 sm:px-6"><Link className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/subscription">Plans &amp; Billing <ArrowRight aria-hidden="true" size={15}/></Link></div>
    </section>

    <section aria-labelledby="dashboard-websites-heading" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold" id="dashboard-websites-heading">Your websites</h2>{hasWebsites && <p className="mt-1 text-sm text-muted-foreground">{dashboard.websites.length} {dashboard.websites.length === 1 ? "website" : "websites"} in your workspace</p>}</div>{hasWebsites && <Link className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-primary hover:underline" to="/customer/websites">View all websites <ArrowRight aria-hidden="true" size={14}/></Link>}</div>
      {hasWebsites ? <div className="grid auto-rows-fr gap-3 xl:grid-cols-2">{dashboard.websites.slice(0, 3).map((website) => <CustomerWebsiteCard compact key={website.id} website={website}/>)}</div> : <CustomerPortalCard className="border-dashed p-6 text-center sm:p-8">
        <span className="mx-auto flex size-11 items-center justify-center rounded-xl bg-muted text-primary"><Store aria-hidden="true" size={20}/></span>
        <h3 className="mt-3 text-base font-semibold">{portal.needsFirstWebsite ? "Continue setting up your website" : "You haven’t created a website yet"}</h3>
        <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted-foreground">{portal.needsFirstWebsite ? "Complete the guided setup to bring your business online." : "Create a website for your business. Your other workspace features remain available whenever you need them."}</p>
        {dashboard.websiteUsage.canCreate ? <Link className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={createHref}><Plus aria-hidden="true" size={16}/>Create website</Link> : <Link className="mt-4 inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted" to="/customer/subscription">View plans</Link>}
      </CustomerPortalCard>}
    </section>

    <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,.75fr)]">
      <CustomerPortalCard aria-labelledby="workspace-links-heading"><h2 className="text-base font-semibold" id="workspace-links-heading">Workspace links</h2><div className="mt-3 grid gap-x-2 gap-y-3 sm:grid-cols-2"><Link className="flex min-h-14 items-center gap-3 rounded-xl border border-border px-3.5 py-4 text-sm font-medium transition hover:bg-muted" to="/customer/subscription"><CreditCard aria-hidden="true" className="text-primary" size={17}/>Plans &amp; Billing</Link><Link className="flex min-h-14 items-center gap-3 rounded-xl border border-border px-3.5 py-4 text-sm font-medium transition hover:bg-muted" to="/customer/support"><CircleHelp aria-hidden="true" className="text-primary" size={17}/>Contact support</Link>{hasWebsites && <Link className="flex min-h-14 items-center gap-3 rounded-xl border border-border px-3.5 py-4 text-sm font-medium transition hover:bg-muted" to="/customer/team"><Users aria-hidden="true" className="text-primary" size={17}/>Team &amp; invitations</Link>}</div></CustomerPortalCard>
      <CustomerPortalCard aria-labelledby="recent-activity-heading"><div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold" id="recent-activity-heading">Recent activity</h2><Link aria-label="View all notifications" className="rounded-lg p-2 text-primary transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/notifications"><Bell aria-hidden="true" size={17}/></Link></div>
        {portal.notificationsError ? <p className="mt-3 text-sm text-muted-foreground" role="status">Notifications could not be loaded. <button className="font-semibold text-primary underline" onClick={() => void portal.refreshNotifications()} type="button">Retry</button></p> : unread.length ? <ul className="mt-2 divide-y divide-border">{unread.slice(0, 2).map((notification, index) => <li key={notification.id}>{index === 0 ? <Link className="flex gap-2.5 py-3 hover:text-primary" to={notification.targetPath ?? "/customer/notifications"}><span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"/><span className="min-w-0"><span className="block text-sm font-semibold">{notification.title}</span><span className="mt-0.5 block line-clamp-2 text-xs leading-5 text-muted-foreground">{notification.message}</span><span className="mt-1 block text-[10px] text-muted-foreground">{dateLabel(notification.createdAt)}</span></span></Link> : <div aria-hidden="true" className="pointer-events-none relative max-h-12 select-none overflow-hidden"><div className="flex gap-2.5 py-3"><span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"/><span className="min-w-0"><span className="block text-sm font-semibold">{notification.title}</span><span className="mt-0.5 block line-clamp-2 text-xs leading-5 text-muted-foreground">{notification.message}</span><span className="mt-1 block text-[10px] text-muted-foreground">{dateLabel(notification.createdAt)}</span></span></div><span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-b from-transparent to-card"/></div>}</li>)}</ul> : <p className="mt-3 rounded-lg bg-muted p-3 text-sm text-muted-foreground">You’re all caught up. New updates will appear here.</p>}
        <Link className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-sm font-semibold text-primary hover:underline" to="/customer/notifications">All notifications <ArrowRight aria-hidden="true" size={14}/></Link>
      </CustomerPortalCard>
    </section>
    <p className="sr-only" aria-live="polite">{portal.unreadCount ? `${portal.unreadCount} unread notifications` : "No unread notifications"}</p>
  </div>;
}
