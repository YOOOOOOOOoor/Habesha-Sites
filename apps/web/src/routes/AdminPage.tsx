import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowRight, BadgeDollarSign, CheckCircle2, Clock3, CreditCard, FileText, Globe2, Plus, ShieldAlert, Users } from "lucide-react";
import { Link } from "react-router";
import type { WebsitePublication } from "@habesha/contracts";
import { fetchWebsite, fetchWebsitePublication } from "@/features/websites/websiteApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { getAdminActivityDestination, getAdminActivityResourceLabel } from "./adminDashboardModel";
import { fetchAdminActivity, fetchAdminOverview, fetchAdminWebsites, type AdminOverview } from "@/features/admin/adminApi";
import { fetchAdminSupport, fetchAdminSupportUnreadCount } from "@/features/admin/adminSupportApi";
import { AdminOverviewAnalytics } from "./AdminOverviewAnalytics";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function eventLabel(action: string): string {
  const label = action.replace(/[._]+/gu, " ").replace(/\s+/gu, " ").trim();
  return label ? label[0]!.toUpperCase() + label.slice(1) : "Platform activity";
}

type AdminWebsiteCollection = Awaited<ReturnType<typeof fetchAdminWebsites>>;
type AdminDashboardActivityEvent = Awaited<ReturnType<typeof fetchAdminActivity>>["events"][number];

export function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview>();
  const [supportUnreadCount, setSupportUnreadCount] = useState<number>();
  const [activeSubscriptions, setActiveSubscriptions] = useState<number>();
  const [activeSubscriptionsLoading, setActiveSubscriptionsLoading] = useState(true);
  const [activity, setActivity] = useState<Awaited<ReturnType<typeof fetchAdminActivity>>>();
  const [websites, setWebsites] = useState<AdminWebsiteCollection>();
  const [publications, setPublications] = useState<Record<string, WebsitePublication | undefined>>({});
  const [activityWebsiteNames, setActivityWebsiteNames] = useState<Record<string, string>>({});
  const [supportWebsites, setSupportWebsites] = useState<Record<string, { id: string; name: string }>>({});
  const [overviewError, setOverviewError] = useState("");
  const [activityError, setActivityError] = useState("");
  const [websitesError, setWebsitesError] = useState("");
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const updateActiveSubscriptions = useCallback((count?: number) => {
    setActiveSubscriptions(count);
    setActiveSubscriptionsLoading(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setOverviewError("");
    setActivityError("");
    setWebsitesError("");
    const [overviewResult, activityResult, websitesResult] = await Promise.allSettled([
      fetchAdminOverview(),
      fetchAdminActivity({ limit: 6, offset: 0 }),
      fetchAdminWebsites({ limit: 5, offset: 0, status: "all" }),
    ]);

    if (overviewResult.status === "fulfilled") setOverview(overviewResult.value);
    else setOverviewError(overviewResult.reason instanceof Error ? overviewResult.reason.message : "Platform totals could not be loaded.");

    if (activityResult.status === "fulfilled") setActivity(activityResult.value);
    else setActivityError(activityResult.reason instanceof Error ? activityResult.reason.message : "Recent activity could not be loaded.");

    if (websitesResult.status === "fulfilled") {
      setWebsites(websitesResult.value);
      const publicationsForRecentSites = await Promise.all(websitesResult.value.items.map(async (website) => {
        try {
          return [website.id, await fetchWebsitePublication(website.id)] as const;
        } catch {
          return [website.id, undefined] as const;
        }
      }));
      setPublications(Object.fromEntries(publicationsForRecentSites));
    } else {
      setWebsitesError(websitesResult.reason instanceof Error ? websitesResult.reason.message : "Recent websites could not be loaded.");
    }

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
      const [overviewResult, supportResult] = await Promise.allSettled([fetchAdminOverview(), fetchAdminSupportUnreadCount()]);
      if (alive) {
        if (overviewResult.status === "fulfilled") setOverview(overviewResult.value);
        if (supportResult.status === "fulfilled") setSupportUnreadCount(supportResult.value);
      }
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

  return <div className="space-y-8">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.14em] text-primary">Platform administration</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-.035em]">Platform Overview</h1>
        <p className="mt-2 text-sm text-muted-foreground">Monitor platform activity and handle work that needs your attention.</p>
      </div>
      <Link className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary-hover" to="/admin/websites/new"><Plus aria-hidden="true" size={16}/>Create Website</Link>
    </header>

    <section aria-labelledby="admin-shortcuts-heading" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-4">
        <p className="text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground">Quick actions</p>
        <h2 className="mt-1 text-base font-semibold" id="admin-shortcuts-heading">Administration shortcuts</h2>
      </div>
      <div className="flex flex-wrap gap-2">
        {[
          { label: "Review payments", to: "/admin/payments", Icon: BadgeDollarSign, count: overview?.payments_pending },
          { label: "Open support inbox", to: "/admin/support", Icon: FileText, count: supportUnreadCount },
          { label: "View websites", to: "/admin/websites", Icon: Globe2 },
          { label: "View customers", to: "/admin/customers", Icon: Users },
          { label: "View plan requests", to: "/admin/subscriptions?tab=requests", Icon: BadgeDollarSign },
          { label: "Review publishing approvals", to: "/admin/publishing-approval", Icon: Clock3 },
        ].map(({ label, to, Icon, count }) => {
          const ActionIcon = Icon;
          const countDescription = label === "Open support inbox" ? "unread" : "pending";
          return <Link aria-label={count !== undefined && count > 0 ? `${label}, ${count} ${countDescription}` : label} className="group inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-secondary-foreground transition hover:bg-muted hover:text-foreground" key={to} to={to}>
            <ActionIcon aria-hidden="true" className="text-primary" size={15}/>
            <span className="min-w-0 flex-1">{label}</span>
            {count !== undefined && count > 0 && <span aria-hidden="true" className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">{count > 99 ? "99+" : count}</span>}
            <ArrowRight aria-hidden="true" className="shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" size={13}/>
          </Link>;
        })}
      </div>
    </section>

    {overviewError && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
      <p>Platform statistics could not be loaded: {overviewError}</p>
      <button className="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold dark:border-rose-800" onClick={() => setVersion((value) => value + 1)} type="button">Retry</button>
    </section>}

    <section aria-label="Platform statistics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <CountCard label="Total websites" detail="All customer websites" value={overview?.websites} icon={<Globe2 size={18}/>} loading={loading && !overview}/>
      <CountCard label="Total customers" detail="Registered customer accounts" value={overview?.customers} icon={<Users size={18}/>} loading={loading && !overview}/>
      <CountCard label="Active subscriptions" detail="Current active plans" value={activeSubscriptions} icon={<CreditCard size={18}/>} loading={activeSubscriptionsLoading}/>
      <CountCard label="Suspended websites" detail="Websites currently suspended" value={overview?.suspended} icon={<ShieldAlert size={18}/>} loading={loading && !overview}/>
    </section>

    <section aria-labelledby="admin-pending-heading" className="space-y-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground">Work queue</p>
        <h2 className="mt-1 text-lg font-semibold" id="admin-pending-heading">Pending actions</h2>
      </div>
      {overview && !overviewError && overview.payments_pending === 0 && overview.publication_pending === 0 && overview.support_attention === 0
        ? <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium text-secondary-foreground">You’re all caught up.</p>
        : <div className="grid gap-3 md:grid-cols-3">
        <AdminDashboardQueueCard title="Payments awaiting review" count={overview?.payments_pending} loading={loading && !overview} unavailable={Boolean(overviewError)} emptyText="No payment submissions need review." description="Review submitted payment references and receipts." to="/admin/payments" icon={<BadgeDollarSign size={18}/>} action="Review payments"/>
        <AdminDashboardQueueCard title="Publishing approvals" count={overview?.publication_pending} loading={loading && !overview} unavailable={Boolean(overviewError)} emptyText="No publication requests are waiting." description="Review submitted website snapshots before publication." to="/admin/publishing-approval" icon={<Clock3 size={18}/>} action="Review approvals"/>
        <AdminDashboardQueueCard title="Support conversations needing attention" count={overview?.support_attention} loading={loading && !overview} unavailable={Boolean(overviewError)} emptyText="No open support conversations need attention." description="Review open and in-progress customer conversations." to="/admin/support" icon={<FileText size={18}/>} action="Open support inbox"/>
      </div>}
      <p className="text-[11px] leading-5 text-muted-foreground">Plan-change requests awaiting customer payment are not administrator review tasks. Submitted payments are counted once in Payments.</p>
    </section>

    <AdminOverviewAnalytics onActiveSubscriptionsChange={updateActiveSubscriptions} websiteSummary={websites?.summary} websitesLoading={loading && !websites} websitesError={websitesError || undefined} onRetryWebsites={() => setVersion((value) => value + 1)}/>

    <section aria-labelledby="admin-recent-websites" className="overflow-hidden rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground">Website management</p>
          <h2 className="mt-1 text-base font-semibold" id="admin-recent-websites">Recently updated websites</h2>
        </div>
      </header>
      {websitesError ? <div className="p-5" role="alert">
        <p className="text-sm text-rose-800 dark:text-rose-200">Recently updated websites could not be loaded. {websitesError}</p>
        <button className="mt-2 text-xs font-semibold text-primary underline" onClick={() => setVersion((value) => value + 1)} type="button">Retry</button>
      </div> : loading && !websites ? <p className="p-6 text-sm text-muted-foreground" role="status">Loading websites…</p> : websites?.items.length ? <>
        <div className="divide-y divide-border">{websites.items.slice(0, 2).map((website) => <WebsiteRow key={website.id} website={website} publication={publications[website.id]}/>)}</div>
        <div className="border-t border-border px-4 py-3 text-center sm:px-5"><Link className="text-xs font-semibold text-primary hover:underline" to="/admin/websites">View all</Link></div>
      </> : <p className="p-8 text-center text-sm text-muted-foreground">No websites are available.</p>}
    </section>

    <section aria-labelledby="admin-recent-activity" className="overflow-hidden rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground">Platform feed</p>
          <h2 className="mt-1 text-base font-semibold" id="admin-recent-activity">Recent activity</h2>
        </div>
      </header>
      <AdminDashboardActivityFeed events={activity?.events} websiteNames={activityWebsiteNames} supportWebsites={supportWebsites} loading={loading && !activity} error={activityError || undefined} onRetry={() => setVersion((value) => value + 1)}/>
    </section>

  </div>;
}

function WebsiteRow({ website, publication }: {
  website: AdminWebsiteCollection["items"][number];
  publication?: WebsitePublication;
}) {
  const isPublished = publication?.publishedVersionId ? true : website.published;
  const publicationLabel = website.publicationState === "pending_approval" ? "Pending approval" : isPublished ? "Published" : "Draft";
  const freshnessLabel = publication?.publishedVersionId ? publication.hasUnpublishedChanges ? "Draft changes" : "Up to date" : undefined;
  const lifecycleLabel = website.lifecycleState[0]!.toUpperCase() + website.lifecycleState.slice(1);
  const lifecycleClass = website.lifecycleState === "active" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" : website.lifecycleState === "suspended" ? "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" : "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200";

  return <article className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5">
    <div className="min-w-0">
      <Link className="break-words text-sm font-semibold text-foreground hover:text-primary hover:underline" to={"/admin/websites/" + website.id + "/settings"}>{website.businessName ?? "Draft unavailable"}</Link>
      <a className="mt-1 block w-fit max-w-full break-all text-xs text-muted-foreground hover:text-primary hover:underline" href={getPublicWebsiteUrl(website.slug)} rel="noreferrer" target="_blank">{getPublicWebsiteUrl(website.slug)}</a>
      <p className="mt-1 text-xs text-muted-foreground">
        Owner: {website.ownerName && website.ownerId ? <Link className="font-medium text-secondary-foreground hover:text-primary hover:underline" to={"/admin/customers/" + website.ownerId}>{website.ownerName}</Link> : website.ownerName ?? "Unassigned"}
        <span aria-hidden="true"> · </span>Updated {formatDate(website.updatedAt)}
      </p>
    </div>
    <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
      <StatusBadge label={lifecycleLabel} className={lifecycleClass}/>
      <StatusBadge label={publicationLabel} className={website.publicationState === "pending_approval" ? "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" : isPublished ? "bg-primary/10 text-primary" : "bg-muted text-secondary-foreground"}/>
      {freshnessLabel && <StatusBadge label={freshnessLabel} className={publication?.hasUnpublishedChanges ? "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" : "bg-muted text-secondary-foreground"}/>}
      <Link className="ml-1 inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold text-secondary-foreground hover:bg-muted hover:text-foreground" to={"/admin/websites/" + website.id + "/settings"}>Manage</Link>
    </div>
  </article>;
}

function StatusBadge({ label, className }: { label: string; className: string }) {
  return <span className={"inline-flex min-h-6 items-center rounded-full px-2.5 py-1 text-[10px] font-semibold " + className}>{label}</span>;
}

function CountCard({ label, detail, value, icon, loading = false }: { label: string; detail: string; value?: number; icon: React.ReactNode; loading?: boolean }) {
  return <article className="flex min-h-28 flex-col justify-between rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-primary">{icon}</span>
    </div>
    <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{detail}</p>
    {loading ? <span aria-label={"Loading " + label.toLowerCase()} className="mt-4 h-8 w-20 animate-pulse rounded-md bg-muted" role="status"/> : <strong className="mt-4 text-3xl font-semibold leading-none tabular-nums tracking-tight text-foreground">{value?.toLocaleString() ?? "—"}</strong>}
  </article>;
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
  if (error) return <div className="p-5" role="alert"><p className="text-sm text-rose-800 dark:text-rose-200">{error}</p><button className="mt-2 text-xs font-semibold text-primary underline" onClick={onRetry} type="button">Retry</button></div>;
  if (!events?.length) return <p className="p-8 text-center text-sm text-muted-foreground">No recent activity has been recorded.</p>;

  return <div>
    <ol className="divide-y divide-border" id="admin-platform-feed-events">
    {events.slice(0, 2).map((event) => {
      const resource = getAdminActivityResourceLabel(event.resource);
      const isSupportEvent = event.action.startsWith("support.");
      const supportWebsite = isSupportEvent ? supportWebsites?.[event.id] : undefined;
      const websiteName = isSupportEvent ? supportWebsite?.name : websiteNames?.[event.resourceId];
      const relatedEntity = event.resource === "website" ? websiteName : resource;
      const destination = supportWebsite ? getAdminActivityDestination("website", supportWebsite.id) : isSupportEvent ? undefined : getAdminActivityDestination(event.resource, event.resourceId);
      const EventIcon = event.resource === "website" ? Globe2 : event.resource === "customer" ? Users : event.resource === "payment" ? BadgeDollarSign : event.resource === "publication_approval" ? CheckCircle2 : event.resource === "plan_change" ? Clock3 : Activity;
      return <li className="flex gap-3 px-4 py-4 sm:px-5" key={event.id}>
        <span aria-hidden="true" className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><EventIcon size={15}/></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{eventLabel(event.action)}</p>
          <p className="mt-1 truncate text-xs text-muted-foreground">{event.actor ? <>By {event.actor}</> : "Actor unavailable"}{relatedEntity && <> <span aria-hidden="true">·</span> {relatedEntity}</>}</p>
          {destination && relatedEntity && <Link className="mt-1 inline-flex min-h-6 items-center text-xs font-semibold text-primary hover:underline" to={destination}>Open {relatedEntity}</Link>}
        </div>
        <time className="shrink-0 text-right text-[10px] leading-5 text-muted-foreground sm:text-xs">{formatDateTime(event.occurredAt)}</time>
      </li>;
    })}
    </ol>
    <div className="border-t border-border px-4 py-3 text-center sm:px-5"><Link className="text-xs font-semibold text-primary hover:underline" to="/admin/activity">View activity logs</Link></div>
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

  return <Link aria-label={title + ": " + label} className={"group flex min-h-24 items-center gap-3 rounded-2xl border p-4 transition " + (pending ? "border-amber-300/70 bg-amber-50/60 hover:border-amber-400 dark:border-amber-900/70 dark:bg-amber-950/20" : "border-border bg-card hover:bg-muted/50")} to={to}>
    <span aria-hidden="true" className={"grid size-10 shrink-0 place-items-center rounded-xl " + (pending ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200" : "bg-muted text-muted-foreground")}>{icon}</span>
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-semibold text-foreground">{title}</span>
      <span className="mt-1 block text-xs leading-5 text-muted-foreground">{empty ? emptyText : description}</span>
      <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary">{action ?? "Open queue"}<ArrowRight aria-hidden="true" className="transition group-hover:translate-x-0.5" size={13}/></span>
    </span>
    <strong className="shrink-0 text-2xl font-semibold tabular-nums text-foreground">{loading ? "Loading" : unavailable || count === undefined ? "Unavailable" : count.toLocaleString()}</strong>
  </Link>;
}
