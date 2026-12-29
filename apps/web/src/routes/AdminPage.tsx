import { useCallback, useEffect, useState } from "react";
import { ArrowRight, BadgeDollarSign, CheckCircle2, ChevronRight, Clock3, CreditCard, FileText, Globe2, Hourglass, PauseCircle, Users } from "lucide-react";
import { Link } from "react-router";
import { buttonClassName } from "@/components/ui/button";
import { badgeClassName } from "@/components/ui/badge";
import { cardClassName } from "@/components/ui/card";
import { IconTile, PageHeader, PanelHeader, panelLinkClassName, panelRowClassName } from "@/components/ui/panel";
import { fetchWebsite } from "@/features/websites/websiteApi";
import { AdminCardFoot, AdminKpiCard } from "@/components/admin/AdminUI";
import { getAdminActivityDestination, getAdminActivityIcon, getAdminActivityLabel, getAdminActivityResourceLabel } from "./adminDashboardModel";
import { fetchAdminActivity, fetchAdminOverview, fetchAdminWebsites, type AdminOverview } from "@/features/admin/adminApi";
import { fetchAdminSupport } from "@/features/admin/adminSupportApi";
import { SubscriptionsByPlanCard } from "./AdminOverviewAnalytics";
import { RevenueTrendChart } from "./AdminRevenueCharts";
import { AdminAnalyticsCustomRangeNotice, AdminAnalyticsRangeControls, adminAnalyticsRangeLabel, useAdminAnalyticsPeriod } from "./AdminAnalyticsRangeControls";

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

type AdminDashboardActivityEvent = Awaited<ReturnType<typeof fetchAdminActivity>>["events"][number];

export function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview>();
  const [activity, setActivity] = useState<Awaited<ReturnType<typeof fetchAdminActivity>>>();
  const [activityWebsiteNames, setActivityWebsiteNames] = useState<Record<string, string>>({});
  const [supportWebsites, setSupportWebsites] = useState<Record<string, { id: string; name: string }>>({});
  const [overviewError, setOverviewError] = useState("");
  const [activityError, setActivityError] = useState("");
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const period = useAdminAnalyticsPeriod();
  const analytics = period.analytics;
  const analyticsLoading = period.loading;
  const analyticsError = Boolean(period.error);
  const activeSubscriptions = analytics ? analytics.subscriptions.essential + analytics.subscriptions.professional + analytics.subscriptions.businessPlus : undefined;
  const periodLabel = adminAnalyticsRangeLabel(period.range).toLowerCase();
  const expiring = analytics?.subscriptions.approachingExpiration;
  const caughtUp = Boolean(overview && !overviewError && overview.payments_pending === 0 && overview.publication_pending === 0 && overview.support_attention === 0 && (expiring === 0 || (!analyticsLoading && expiring === undefined)));
  const openQueues = (overview?.payments_pending ?? 0) + (overview?.publication_pending ?? 0) + (overview?.support_attention ?? 0) + (expiring ?? 0);
  const retryWebsites = () => setVersion((value) => value + 1);

  const load = useCallback(async () => {
    setLoading(true);
    setOverviewError("");
    setActivityError("");
    const [overviewResult, activityResult, websitesResult] = await Promise.allSettled([
      fetchAdminOverview(),
      fetchAdminActivity({ limit: 6, offset: 0 }),
      fetchAdminWebsites({ limit: 5, offset: 0, status: "all" }),
    ]);

    if (overviewResult.status === "fulfilled") setOverview(overviewResult.value);
    else setOverviewError(overviewResult.reason instanceof Error ? overviewResult.reason.message : "Platform totals could not be loaded.");

    if (activityResult.status === "fulfilled") setActivity(activityResult.value);
    else setActivityError(activityResult.reason instanceof Error ? activityResult.reason.message : "Recent activity could not be loaded.");

    if (activityResult.status === "fulfilled") {
      const knownWebsiteNames = Object.fromEntries((websitesResult.status === "fulfilled" ? websitesResult.value.items : []).map((website) => [website.id, website.businessName ?? website.slug]));
      const activityWebsiteIds = [...new Set(activityResult.value.events.filter((event) => event.resource === "website" && !event.action.startsWith("support.")).map((event) => event.resourceId))];
      const unresolvedWebsiteIds = activityWebsiteIds.filter((id) => !knownWebsiteNames[id]);
      const resolvedWebsiteNames = await Promise.all(unresolvedWebsiteIds.map(async (id) => {
        try {
          const website = await fetchWebsite(id);
          return [id, website.businessName || website.slug] as const;
        } catch {
          return [id, undefined] as const;
        }
      }));
      setActivityWebsiteNames({ ...knownWebsiteNames, ...Object.fromEntries(resolvedWebsiteNames.filter((entry): entry is readonly [string, string] => Boolean(entry[1]))) });

      const supportEvents = activityResult.value.events.filter((event) => event.action.startsWith("support."));
      if (supportEvents.length) {
        try {
          const conversations = await fetchAdminSupport({ limit: 100, offset: 0 });
          const activityWebsites = supportEvents.flatMap((event) => {
            const conversation = conversations.conversations.find((item) => item.id === event.resourceId);
            if (!conversation?.websiteId) return [];
            const website = websitesResult.status === "fulfilled" ? websitesResult.value.items.find((item) => item.id === conversation.websiteId) : undefined;
            const name = website?.businessName || conversation.websiteSlug || undefined;
            return name ? [[event.id, { id: conversation.websiteId, name }] as const] : [];
          });
          setSupportWebsites(Object.fromEntries(activityWebsites));
        } catch {
          setSupportWebsites({});
        }
      }
    }
    setLoading(false);
  }, [version]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let alive = true;
    let pending = false;
    const refreshCounts = async () => {
      if (pending) return;
      pending = true;
      const [overviewResult] = await Promise.allSettled([fetchAdminOverview()]);
      if (alive && overviewResult.status === "fulfilled") setOverview(overviewResult.value);
      pending = false;
    };
    void refreshCounts();
    const timer = window.setInterval(() => void refreshCounts(), 30_000);
    window.addEventListener("focus", refreshCounts);
    window.addEventListener("admin-work-queue-updated", refreshCounts);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshCounts);
      window.removeEventListener("admin-work-queue-updated", refreshCounts);
    };
  }, []);

  return <div className="space-y-4">
    <PageHeader
      className="mb-6"
      title="Platform Overview"
      description="Monitor platform activity and handle work that needs your attention."
      actions={<>
        <AdminAnalyticsRangeControls {...period.controls}/>
      </>}
    />

    {overviewError && <section className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert">
      <p>Platform statistics could not be loaded: {overviewError}</p>
      <button className={buttonClassName({ variant: "destructive", size: "sm" })} onClick={retryWebsites} type="button">Retry</button>
    </section>}
    <AdminAnalyticsCustomRangeNotice range={period.range} customRangeReady={period.customRangeReady} invalidCustomRange={period.invalidCustomRange} minimumDateError={period.minimumDateError}/>
    {period.error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert">
      <span>Platform analytics could not be loaded. {period.error}</span>
      <button className={buttonClassName({ variant: "destructive", size: "sm" })} onClick={period.retry} type="button">Retry</button>
    </div>}

    <section aria-label="Platform statistics" className="metric-grid">
      <AdminKpiCard icon={<Globe2 strokeWidth={1.8}/>} label="Total websites" to="/admin/websites" value={overview?.websites.toLocaleString()} meta={analytics ? `${analytics.websites.createdInPeriod.toLocaleString()} new · ${periodLabel}` : "All customer websites"} spark={analytics?.websites.trend.map((point) => point.websites)} loading={loading && !overview}/>
      <AdminKpiCard icon={<Users strokeWidth={1.8}/>} label="Total customers" to="/admin/customers" value={overview?.customers.toLocaleString()} meta={analytics ? `${analytics.customers.newInPeriod.toLocaleString()} new · ${periodLabel}` : "Registered customer accounts"} spark={analytics?.customers.trend.map((point) => point.customers)} loading={loading && !overview}/>
      <AdminKpiCard icon={<CreditCard strokeWidth={1.8}/>} label="Active subscriptions" to="/admin/subscriptions" value={activeSubscriptions?.toLocaleString()} meta="Current active plans" loading={analyticsLoading}/>
      <AdminKpiCard icon={<PauseCircle strokeWidth={1.8}/>} label="Suspended websites" to="/admin/websites" value={overview?.suspended.toLocaleString()} suffix={overview ? `/ ${overview.websites.toLocaleString()}` : undefined} meta="Websites currently suspended" loading={loading && !overview}/>
    </section>

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(320px,1fr)]">
      <RevenueTrendChart chartHeightClass="h-64 xl:h-[25rem]" title="Verified revenue" description="Approved payments and recorded cash receipts, by date and currency." rows={analytics?.revenue.trend ?? []} dateBuckets={analytics?.websites.trend ?? []} bucket={analytics?.period.bucket ?? "day"} loading={analyticsLoading} error={analyticsError}/>

      <section aria-labelledby="admin-pending-heading" className={cardClassName({ padding: "none", className: "flex min-w-0 flex-col overflow-hidden" })}>
        <PanelHeader id="admin-pending-heading" title="Needs attention" actions={openQueues > 0 && <span className={badgeClassName({ tone: "accent", })}>{openQueues.toLocaleString()} open</span>}/>
        {caughtUp
          ? <p className="flex items-center gap-3 px-5 py-5 text-sm font-medium text-secondary-foreground sm:px-6"><IconTile tone="success" size="sm"><CheckCircle2 size={16}/></IconTile>You’re all caught up.</p>
          : <ul className="task-list">
            <AdminDashboardQueueCard title="Payments awaiting review" count={overview?.payments_pending} loading={loading && !overview} unavailable={Boolean(overviewError)} emptyText="No payment submissions need review." description="Review submitted payment references and receipts." to="/admin/payments" icon={<BadgeDollarSign size={18} strokeWidth={1.8}/>} action="Review payments"/>
            <AdminDashboardQueueCard title="Publishing approvals" count={overview?.publication_pending} loading={loading && !overview} unavailable={Boolean(overviewError)} emptyText="No publication requests are waiting." description="Review submitted website snapshots before publication." to="/admin/publishing-approval" icon={<Clock3 size={18} strokeWidth={1.8}/>} action="Review approvals"/>
            <AdminDashboardQueueCard title="Support conversations needing attention" count={overview?.support_attention} loading={loading && !overview} unavailable={Boolean(overviewError)} emptyText="No open support conversations need attention." description="Review open and in-progress customer conversations." to="/admin/support" icon={<FileText size={18} strokeWidth={1.8}/>} action="Open support inbox"/>
            <AdminDashboardQueueCard title="Subscriptions expiring" count={expiring} loading={analyticsLoading} unavailable={analyticsError} emptyText="No annual subscriptions end in the next 30 days." description="Annual subscriptions ending within 30 days." to="/admin/subscriptions" icon={<Hourglass size={18} strokeWidth={1.8}/>} action="Open subscriptions"/>
          </ul>}
        <AdminCardFoot className="mt-auto">Plan-change requests awaiting customer payment are not administrator review tasks. Submitted payments are counted once in Payments.</AdminCardFoot>
      </section>
    </div>

    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(320px,1fr)]">
      <section aria-labelledby="admin-recent-activity" className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
        <PanelHeader id="admin-recent-activity" title="Recent activity" description="The latest administrator and customer events." actions={<Link className={"inline-flex items-center gap-1 text-[13px] " + panelLinkClassName} to="/admin/activity">Activity log<ArrowRight aria-hidden="true" size={13}/></Link>}/>
        <AdminDashboardActivityFeed events={activity?.events} websiteNames={activityWebsiteNames} supportWebsites={supportWebsites} loading={loading && !activity} error={activityError || undefined} onRetry={retryWebsites}/>
      </section>
      <SubscriptionsByPlanCard analytics={analytics} loading={analyticsLoading} error={analyticsError} stackOnXl/>
    </div>

    {analytics && <p className="text-xs text-muted-foreground">Charts show {periodLabel} (UTC). Growth, revenue breakdowns and more charts are on the Analytics page.</p>}
  </div>;
}

export function AdminDashboardActivityFeed({ events, websiteNames, supportWebsites, loading, error, onRetry }: {
  events?: AdminDashboardActivityEvent[];
  websiteNames?: Record<string, string>;
  supportWebsites?: Record<string, { id: string; name: string }>;
  loading: boolean;
  error?: string;
  onRetry: () => void;
}) {
  if (loading) return <p className="p-6 text-sm text-muted-foreground" role="status">Loading recent activity...</p>;
  if (error) return <div className="p-5" role="alert"><p className="text-sm text-danger">{error}</p><button className={"mt-2 text-xs " + panelLinkClassName} onClick={onRetry} type="button">Retry</button></div>;
  if (!events?.length) return <p className="p-8 text-center text-sm text-muted-foreground">No recent activity has been recorded.</p>;

  return <div>
    <ol className="grid" id="admin-platform-feed-events">
    {events.slice(0, 4).map((event) => {
      const resource = getAdminActivityResourceLabel(event.resource);
      const isSupportEvent = event.action.startsWith("support.");
      const supportWebsite = isSupportEvent ? supportWebsites?.[event.id] : undefined;
      const websiteName = isSupportEvent ? supportWebsite?.name : websiteNames?.[event.resourceId];
      const relatedEntity = event.resource === "website" ? websiteName : resource;
      const destination = supportWebsite ? getAdminActivityDestination("website", supportWebsite.id) : isSupportEvent ? undefined : getAdminActivityDestination(event.resource, event.resourceId);
      const EventIcon = getAdminActivityIcon(event.action, event.resource);
      return <li className={panelRowClassName + " items-start py-3.5"} key={event.id}>
        <IconTile tone="accent"><EventIcon size={17}/></IconTile>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{getAdminActivityLabel(event.action)}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{event.actor ? <>By {event.actor}</> : "Actor unavailable"}{relatedEntity && <> <span aria-hidden="true">·</span> {relatedEntity}</>}</p>
          {destination && relatedEntity && <Link className={"mt-1 inline-flex min-h-6 items-center text-xs " + panelLinkClassName} to={destination}>Open {relatedEntity}</Link>}
        </div>
        <time className="shrink-0 text-right text-xs leading-5 text-muted-foreground max-sm:max-w-24">{formatDateTime(event.occurredAt)}</time>
      </li>;
    })}
    </ol>
  </div>;
}

export function AdminDashboardQueueCard({ title, count, loading, unavailable = false, description, emptyText, to, icon, action }: {
  title: string;
  count?: number;
  loading: boolean;
  unavailable?: boolean;
  description: string;
  emptyText: string;
  to: string;
  icon: React.ReactNode;
  action?: string;
}) {
  const empty = !loading && !unavailable && count === 0;
  const label = loading ? "loading" : unavailable || count === undefined ? "count unavailable" : String(count);
  const pending = !loading && !unavailable && (count ?? 0) > 0;

  return <li><Link aria-label={title + ": " + label} className="task" title={action ?? "Open queue"} to={to}>
    <span aria-hidden="true" className="symbol">{icon}</span>
    <span className="min-w-0 flex-1">{title}<small>{empty ? emptyText : description}</small></span>
    <strong className={pending ? "task-count" : loading || unavailable || count === undefined ? "shrink-0 text-xs font-semibold text-muted-foreground" : "shrink-0 px-2 text-sm font-semibold tabular-nums text-muted-foreground"}>{loading ? "Loading" : unavailable || count === undefined ? "Unavailable" : count.toLocaleString()}</strong>
    <ChevronRight aria-hidden="true" className="ml-0! text-muted-foreground" size={18}/>
  </Link></li>;
}
