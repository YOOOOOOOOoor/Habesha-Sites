import { useEffect, useState } from "react";
import { Activity, Ban, Clock3, CreditCard, Eye, Link as LinkIcon, LoaderCircle, MoreHorizontal, PanelsTopLeft, Pencil, RotateCcw, Search, Settings, SlidersHorizontal, UserPlus, UserRound } from "lucide-react";
import { Link } from "react-router";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { updateWebsiteStatus } from "@/features/websites/websiteApi";
import { fetchAdminWebsites } from "@/features/admin/adminApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { BaseSelect } from "@/components/ui/select";

const labels = { active: "Active", suspended: "Admin suspended", expired: "Expired" } as const;
const styles = { active: "bg-emerald-100 text-emerald-800", suspended: "bg-amber-100 text-amber-900", expired: "bg-rose-100 text-rose-800" } as const;
const publicationLabels = { unpublished: "Unpublished", pending_approval: "Pending approval", published: "Published", suspended: "Suspended" } as const;
const subscriptionLabels = { awaiting_payment: "Awaiting payment", active: "Active", grace: "Grace period", expired: "Expired", cancelled: "Cancelled", manually_deactivated: "Manually deactivated" } as const;

type AdminWebsite=Awaited<ReturnType<typeof fetchAdminWebsites>>["items"][number];
function WebsiteStatus({ website }: { website: AdminWebsite }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-medium ${styles[website.lifecycleState]}`}>{labels[website.lifecycleState]}</span>;
}

const websiteColumns = [
  { label: "Website", description: "The website's name and identity.", Icon: PanelsTopLeft },
  { label: "Address", description: "The website's public URL.", Icon: LinkIcon },
  { label: "Assignment", description: "The person or account assigned to the website.", Icon: UserRound },
  { label: "Acquisition", description: "How the website/customer was created or acquired.", Icon: UserPlus },
  { label: "Subscription", description: "The website's current subscription plan and status.", Icon: CreditCard },
  { label: "Publication", description: "Whether the website is published or unpublished.", Icon: Eye },
  { label: "Lifecycle", description: "The website's current lifecycle state.", Icon: Activity },
  { label: "Last updated", description: "When the website was last updated.", Icon: Clock3 },
  { label: "Actions", description: "Available management actions for this website.", Icon: MoreHorizontal },
] as const;

function WebsiteColumnHeading({ label, description, Icon }: typeof websiteColumns[number]) {
  const isActionsColumn = label === "Actions";
  return <th scope="col" className={`${isActionsColumn ? "px-2" : "px-2.5"} py-2.5 text-left text-[10px] font-medium normal-case tracking-normal`}>
    <HoverCard><HoverCardTrigger delay={10} closeDelay={100} render={<button aria-label={label} className={`inline-flex min-h-7 w-full items-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActionsColumn ? "justify-end" : "justify-start"}`} type="button"><Icon aria-hidden="true" className="size-3.5 shrink-0"/></button>}/>
      <HoverCardContent className="flex w-64 flex-col gap-0.5"><div className="font-semibold">{label}</div><div className="text-xs leading-5 text-muted-foreground">{description}</div></HoverCardContent>
    </HoverCard>
  </th>;
}

function WebsitesTable({ items, pendingId, onStatusChange }: { items: AdminWebsite[]; pendingId?: string; onStatusChange: (website: AdminWebsite) => void }) {
  return (
    <>
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full min-w-[960px] table-fixed text-left text-xs">
        <colgroup><col className="w-[14%]"/><col className="w-[13%]"/><col className="w-[13%]"/><col className="w-[8%]"/><col className="w-[9%]"/><col className="w-[10%]"/><col className="w-[11%]"/><col className="w-[10%]"/><col className="w-[12%]"/></colgroup>
        <thead className="bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr>{websiteColumns.map((column) => <WebsiteColumnHeading key={column.label} {...column}/>)}</tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((website) => (
            <tr className="hover:bg-muted/40" key={website.id}>
              <td className="break-words px-2.5 py-3 align-top"><Link className="break-words font-medium text-primary hover:underline" to={`/admin/websites/${website.id}/settings`}>{website.businessName ?? "Draft unavailable"}</Link><p className="mt-1 break-words text-[10px] leading-4 text-muted-foreground">{website.ownerId ? <Link className="text-primary hover:underline" to={`/admin/customers/${website.ownerId}`}>{website.ownerName} · {website.ownerEmail}</Link> : "Unassigned"}</p></td>
              <td className="break-words px-2.5 py-3 align-top text-[11px] leading-4 text-muted-foreground">{website.published&&website.lifecycleState==="active"?<a className="text-primary underline" href={getPublicWebsiteUrl(website.slug)} target="_blank" rel="noreferrer">/site/{website.slug}</a>:<span>/site/{website.slug} · {website.published?"unavailable":"not published"}</span>}</td>
              <td className="break-words px-2.5 py-3 align-top text-[11px] leading-4">{website.ownerId ? "Customer assigned" : <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700">Unassigned</span>}</td>
              <td className="break-words px-2.5 py-3 align-top text-[11px] leading-4 text-muted-foreground">{website.acquisitionType === "admin_created" ? "Admin-created" : website.acquisitionType === "self_service" ? "Self-service" : "—"}</td>
              <td className="break-words px-2.5 py-3 align-top text-[11px] leading-4">{website.ownerId && website.subscriptionState ? subscriptionLabels[website.subscriptionState] : <span className="text-muted-foreground">—</span>}</td>
              <td className="px-2.5 py-3 align-top"><span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-medium ${(website.publicationState ?? (website.published ? "published" : "unpublished")) === "published" ? "bg-emerald-100 text-emerald-800" : (website.publicationState ?? "unpublished") === "pending_approval" ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-700"}`}>{publicationLabels[website.publicationState ?? (website.published ? "published" : "unpublished")]}</span></td>
              <td className="break-words px-2.5 py-3 align-top text-[11px] leading-4"><WebsiteStatus website={website} /></td>
              <td className="break-words px-2.5 py-3 align-top text-[11px] leading-4 text-muted-foreground">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(website.updatedAt))}</td>
              <td className="whitespace-nowrap px-2 py-3"><div className="flex flex-nowrap items-center justify-end gap-1">
                <HoverCard><HoverCardTrigger delay={10} closeDelay={100} render={<Link aria-label="Website settings" className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/admin/websites/${website.id}/settings`}><Settings aria-hidden="true" size={17}/></Link>}/><HoverCardContent><p className="font-semibold">Settings</p><p className="text-xs leading-5 text-muted-foreground">Configure website settings.</p></HoverCardContent></HoverCard>
                <HoverCard><HoverCardTrigger delay={10} closeDelay={100} render={<Link aria-label="Preview or edit website" className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/admin/websites/${website.id}/editor`}><Pencil aria-hidden="true" size={17}/></Link>}/><HoverCardContent><p className="font-semibold">Preview / edit</p><p className="text-xs leading-5 text-muted-foreground">Open the website editor.</p></HoverCardContent></HoverCard>
                <HoverCard><HoverCardTrigger delay={10} closeDelay={100} render={<button aria-label={pendingId === website.id ? "Updating website status" : website.status === "suspended" ? "Reactivate website" : "Suspend website"} className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50" disabled={pendingId === website.id} onClick={() => onStatusChange(website)} type="button">{pendingId === website.id ? <LoaderCircle aria-hidden="true" className="animate-spin" size={17}/> : website.status === "suspended" ? <RotateCcw aria-hidden="true" size={17}/> : <Ban aria-hidden="true" size={17}/>}</button>}/><HoverCardContent><p className="font-semibold">{website.status === "suspended" ? "Reactivate website" : "Suspend website"}</p><p className="text-xs leading-5 text-muted-foreground">{website.status === "suspended" ? "Reactivate this website." : "Suspend this website."}</p></HoverCardContent></HoverCard>
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="grid gap-3 p-3 xl:hidden">
      {items.map((website) => <WebsiteCard key={website.id} website={website} pendingId={pendingId} onStatusChange={onStatusChange}/>)}
    </div>
    </>
  );
}

function WebsiteCard({ website, pendingId, onStatusChange }: { website: AdminWebsite; pendingId?: string; onStatusChange: (website: AdminWebsite) => void }) {
  const publicationState = website.publicationState ?? (website.published ? "published" : "unpublished");
  const acquisitionLabel = website.acquisitionType === "admin_created" ? "Admin-created" : website.acquisitionType === "self_service" ? "Self-service" : "-";
  const updatedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(website.updatedAt));
  return <article className="min-w-0 rounded-xl border border-border bg-background/50 p-3 sm:p-4">
    <header className="flex min-w-0 items-start justify-between gap-3"><div className="min-w-0"><Link className="break-words text-sm font-semibold text-primary hover:underline" to={`/admin/websites/${website.id}/settings`}>{website.businessName ?? "Draft unavailable"}</Link><p className="mt-1 break-words text-xs leading-5 text-muted-foreground">{website.ownerId ? <Link className="text-primary hover:underline" to={`/admin/customers/${website.ownerId}`}>{website.ownerName} · {website.ownerEmail}</Link> : "Unassigned"}</p></div><WebsiteStatus website={website}/></header>
    <div className="mt-3 min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Website URL</p>{website.published&&website.lifecycleState==="active"?<a className="mt-0.5 block break-words text-xs text-primary underline" href={getPublicWebsiteUrl(website.slug)} target="_blank" rel="noreferrer">/site/{website.slug}</a>:<p className="mt-0.5 break-words text-xs text-muted-foreground">/site/{website.slug} · {website.published?"unavailable":"not published"}</p>}</div>
    <dl className="mt-3 grid min-w-0 grid-cols-2 gap-x-3 gap-y-3 text-xs sm:grid-cols-3">
      <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Customer assignment</dt><dd className="mt-0.5 break-words">{website.ownerId ? <Link className="text-primary hover:underline" to={`/admin/customers/${website.ownerId}`}>Customer assigned</Link> : <span className="text-muted-foreground">Unassigned</span>}</dd></div>
      <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Creation source</dt><dd className="mt-0.5 break-words">{acquisitionLabel}</dd></div>
      <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Subscription</dt><dd className="mt-0.5 break-words">{website.ownerId && website.subscriptionState ? subscriptionLabels[website.subscriptionState] : <span className="text-muted-foreground">-</span>}</dd></div>
      <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Publishing status</dt><dd className="mt-0.5"><span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-medium ${publicationState === "published" ? "bg-emerald-100 text-emerald-800" : publicationState === "pending_approval" ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-700"}`}>{publicationLabels[publicationState]}</span></dd></div>
      <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Last updated</dt><dd className="mt-0.5 break-words">{updatedDate}</dd></div>
    </dl>
    <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
      <Link aria-label="Website settings" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/admin/websites/${website.id}/settings`}><Settings aria-hidden="true" size={16}/>Settings</Link>
      <Link aria-label="Preview or edit website" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/admin/websites/${website.id}/editor`}><Pencil aria-hidden="true" size={16}/>Edit</Link>
      <button aria-label={pendingId === website.id ? "Updating website status" : website.status === "suspended" ? "Reactivate website" : "Suspend website"} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50" disabled={pendingId === website.id} onClick={() => onStatusChange(website)} type="button">{pendingId === website.id ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16}/> : website.status === "suspended" ? <RotateCcw aria-hidden="true" size={16}/> : <Ban aria-hidden="true" size={16}/>}<span>{website.status === "suspended" ? "Activate" : "Suspend"}</span></button>
    </div>
  </article>;
}

export function WebsitesPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "suspended" | "expired">("all");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Awaited<ReturnType<typeof fetchAdminWebsites>>>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingStatusId, setPendingStatusId] = useState<string>();
  const [statusError, setStatusError] = useState<string>();
  const [suspensionTarget, setSuspensionTarget] = useState<AdminWebsite>();

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(undefined);
    void fetchAdminWebsites({ q: search || undefined, status, limit: 10, offset: (page-1)*10 })
      .then((data) => { if (current) setResult(data); })
      .catch((cause: unknown) => { if (current) setError(cause instanceof Error ? cause.message : "Websites could not be loaded."); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [search, status, page, reloadKey]);

  const changeStatus = (value: typeof status) => { setStatus(value); setPage(1); };
  const applyWebsiteStatus = async (website: AdminWebsite, next: "active" | "suspended", reason: string) => {
    setPendingStatusId(website.id);
    setStatusError(undefined);
    try {
      await updateWebsiteStatus(website.id, next, reason);
      setReloadKey((value) => value + 1);
      return true;
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : "Website status could not be changed.");
      return false;
    } finally {
      setPendingStatusId(undefined);
    }
  };
  const toggleWebsiteStatus = async (website: AdminWebsite) => {
    if (website.status !== "suspended") {
      setSuspensionTarget(website);
      return;
    }
    if (!window.confirm(`Reactivate ${website.businessName ?? website.slug}?`)) return;
    const reason = window.prompt("Reason for reactivate:")?.trim();
    if (!reason) return;
    await applyWebsiteStatus(website, "active", reason);
  };
  const confirmWebsiteSuspension = async () => {
    if (!suspensionTarget || pendingStatusId) return;
    const website = suspensionTarget;
    const reason = window.prompt("Reason for suspend:")?.trim();
    if (!reason) { setSuspensionTarget(undefined); return; }
    if (await applyWebsiteStatus(website, "suspended", reason)) setSuspensionTarget(undefined);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-sm font-medium text-primary">Workspace</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Websites</h1><p className="mt-2 text-muted-foreground">Search and manage your website profiles.</p></div>
        <Link className="rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-primary-foreground hover:opacity-90" to="/admin/websites/new">Create website</Link>
      </div>

      <section className="rounded-2xl border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:p-5">
          <label className="relative flex min-w-0 flex-1">
            <span className="sr-only">Search websites</span><Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-muted-foreground" size={17} />
            <input className="admin-search-input min-w-0 w-full rounded-lg border border-input bg-background py-2.5 pl-10 pr-3 text-sm" onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search name or address" value={search} />
          </label>
          <label className="flex min-w-0 items-center gap-2 text-sm"><SlidersHorizontal aria-hidden="true" className="shrink-0 text-muted-foreground" size={16}/><span className="sr-only">Filter by status</span><BaseSelect ariaLabel="Filter by status" className="min-w-40" onValueChange={(value) => changeStatus(value as typeof status)} options={[{ value: "all", label: "All statuses" }, { value: "active", label: "Active" }, { value: "suspended", label: "Admin suspended" }, { value: "expired", label: "Expired" }]} value={status}/></label>
        </div>
        {loading && <p className="p-8 text-center text-sm text-muted-foreground" role="status">Loading websites…</p>}
        {error && <div className="p-6 text-sm text-destructive" role="alert"><p>{error}</p><button className="mt-2 underline" onClick={() => setReloadKey((value) => value + 1)} type="button">Retry</button></div>}
        {statusError && <p className="px-5 py-3 text-sm text-destructive" role="alert">{statusError}</p>}
        {!loading && !error && result && (result.items.length > 0
          ? <WebsitesTable items={result.items} pendingId={pendingStatusId} onStatusChange={(website) => void toggleWebsiteStatus(website)} />
          : <div className="px-6 py-14 text-center"><h2 className="font-medium">No websites found</h2><p className="mt-1 text-sm text-muted-foreground">Try another search or create your first website.</p><Link className="mt-4 inline-block text-sm font-medium text-primary hover:underline" to="/admin/websites/new">Create a website</Link></div>)}
        {!loading && !error && result && result.pagination.totalItems > 0 && (
          <div className="flex items-center justify-between border-t border-border px-2.5 py-3 text-sm">
            <p className="text-muted-foreground">Page {result.pagination.page} of {Math.max(1, result.pagination.totalPages)} · {result.pagination.totalItems} websites</p>
            <div className="flex gap-2"><button className="rounded-md border border-border px-3 py-1.5 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} type="button">Previous</button><button className="rounded-md border border-border px-3 py-1.5 disabled:opacity-40" disabled={page >= result.pagination.totalPages} onClick={() => setPage((value) => value + 1)} type="button">Next</button></div>
          </div>
        )}
      </section>
      <AlertDialog open={Boolean(suspensionTarget)} onOpenChange={(open) => { if (!open && !pendingStatusId) setSuspensionTarget(undefined); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Suspend this website?</AlertDialogTitle>
            <AlertDialogDescription>{suspensionTarget && <><strong className="font-semibold text-foreground">{suspensionTarget.businessName ?? suspensionTarget.slug}</strong> will be suspended and unavailable to public visitors. Its content and publication history will remain stored.</>}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(pendingStatusId)} onClick={() => setSuspensionTarget(undefined)}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={Boolean(pendingStatusId)} onClick={() => void confirmWebsiteSuspension()}>{pendingStatusId ? "Suspending…" : "Suspend website"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
