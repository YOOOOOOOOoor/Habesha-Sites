import { useEffect, useState } from "react";
import { Link } from "react-router";
import { History } from "lucide-react";
import { fetchAdminActivity } from "@/features/admin/adminApi";
import { AdminEmptyState, AdminPagination, AdminSearchField, AdminToolbar } from "@/components/admin/AdminUI";
import { cardClassName } from "@/components/ui/card";
import { IconTile, PageHeader, panelLinkClassName, panelRowClassName } from "@/components/ui/panel";
import { getAdminActivityDestination, getAdminActivityIcon, getAdminActivityLabel, getAdminActivityResourceLabel } from "./adminDashboardModel";

const pageSize = 30;
const formatDateTime = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export function AdminActivityPage() {
  const [action, setAction] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchAdminActivity>>>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true);
    void fetchAdminActivity({ action: action || undefined, limit: pageSize, offset })
      .then((result) => { if (live) setData(result); })
      .catch((cause: unknown) => { if (live) setError(cause instanceof Error ? cause.message : "Activity log unavailable."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [action, offset]);

  return <div className="space-y-6">
    <PageHeader title="Activity logs" description="Recorded platform and website events, newest first. Historical events are shown only where the system captured them."/>
    {error && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">{error}</p>}
    <section aria-label="Activity log" className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
      <AdminToolbar>
        <AdminSearchField label="Filter activity" onChange={(value) => { setAction(value); setOffset(0); }} placeholder="Filter by action, e.g. payment.approved" value={action}/>
        {loading && <span className="text-[13px] text-muted-foreground sm:ml-auto" role="status">Loading activity...</span>}
      </AdminToolbar>
      {data?.events.length ? <ol className="grid">{data.events.map((event) => {
        const EventIcon = getAdminActivityIcon(event.action, event.resource);
        const resource = getAdminActivityResourceLabel(event.resource);
        const destination = event.action.startsWith("support.") ? undefined : getAdminActivityDestination(event.resource, event.resourceId);
        return <li className={panelRowClassName + " items-start py-3.5"} key={event.id}>
          <IconTile size="sm"><EventIcon size={15}/></IconTile>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-secondary-foreground"><span className="font-semibold text-foreground">{event.actor ?? "System"}</span> <span aria-hidden="true">·</span> {getAdminActivityLabel(event.action)}</p>
            <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <code className="break-all rounded bg-muted px-1 py-px font-mono text-[11px] text-secondary-foreground">{event.action}</code>
              <span>{resource}</span>
              {destination && <Link className={"inline-flex min-h-6 items-center " + panelLinkClassName} to={destination}>Open {resource}</Link>}
            </p>
          </div>
          <time className="shrink-0 text-right text-xs leading-5 text-muted-foreground max-sm:max-w-24" dateTime={event.occurredAt}>{formatDateTime(event.occurredAt)}</time>
        </li>;
      })}</ol> : !loading && data ? <AdminEmptyState icon={<History size={20}/>} title="No matching activity recorded" description={action ? "Try a different action code, or clear the filter." : "Events appear here as administrators and customers use the platform."}/> : null}
      <AdminPagination summary={`Page window ${offset + 1}–${offset + (data?.events.length ?? 0)}`} onPrevious={() => setOffset(Math.max(0, offset - pageSize))} onNext={() => setOffset(offset + pageSize)} previousDisabled={!offset} nextDisabled={!data || data.events.length < pageSize}/>
    </section>
  </div>;
}
