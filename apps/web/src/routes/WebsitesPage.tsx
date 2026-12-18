import { useEffect, useState } from "react";
import { Ban, ExternalLink, Globe2, Plus, LoaderCircle, MoreHorizontal, Pencil, RotateCcw, Settings } from "lucide-react";
import { Menu } from "@base-ui/react/menu";
import { Link } from "react-router";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { updateWebsiteStatus } from "@/features/websites/websiteApi";
import { fetchAdminWebsites } from "@/features/admin/adminApi";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { type BadgeTone } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/panel";
import { AdminEmptyState, AdminPagination, AdminSearchField, AdminSegmented, AdminStatusBadge, AdminToolbar, adminTableHeadClassName } from "@/components/admin/AdminUI";
import { cafePresentationTemplates } from "@/templates/cafePresentationCatalog";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { cx } from "@/lib/cx";

const labels = { active: "Active", suspended: "Admin suspended", expired: "Expired" } as const;
const tones: Record<AdminWebsite["lifecycleState"], BadgeTone> = { active: "success", suspended: "warning", expired: "danger" };
const publicationTone = (state: string): BadgeTone => state === "published" ? "success" : state === "pending_approval" ? "warning" : "neutral";
const publicationLabels = { unpublished: "Unpublished", pending_approval: "Pending approval", published: "Published", suspended: "Suspended" } as const;

type AdminWebsite=Awaited<ReturnType<typeof fetchAdminWebsites>>["items"][number];
function WebsiteStatus({ website }: { website: AdminWebsite }) {
  return <AdminStatusBadge tone={tones[website.lifecycleState]}>{labels[website.lifecycleState]}</AdminStatusBadge>;
}

const templateNames = new Map<string, string>([...builtInTemplateCatalog.map((template) => [template.id, template.displayName] as const), ...cafePresentationTemplates.map((template) => [template.id, template.name] as const)]);
const templateNameOf = (website: AdminWebsite) => website.templateId ? templateNames.get(website.templateId) ?? website.templateId : undefined;
const headingClass = cx(adminTableHeadClassName, "whitespace-nowrap px-3 sm:px-3");
const initialsOf = (value: string) => value.split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join("") || "?";
const isPublicSiteLive = (website: AdminWebsite) => website.published && website.lifecycleState === "active";
const statusActionLabel = (website: AdminWebsite, pendingId?: string) => pendingId === website.id ? "Updating website status" : website.status === "suspended" ? "Reactivate website" : "Suspend website";
const menuItemClass = "flex min-h-9 w-full cursor-default select-none items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm text-foreground outline-none data-[highlighted]:bg-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 pointer-coarse:min-h-11";

function WebsiteIdentity({ website }: { website: AdminWebsite }) {
  return <div className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-control border border-border bg-muted text-secondary-foreground"><Globe2 size={16}/></span><div className="min-w-0"><Link className="block truncate text-[13px] font-semibold text-foreground hover:text-brass hover:underline" to={`/admin/websites/${website.id}/settings`}>{website.businessName ?? "Draft unavailable"}</Link><p className="truncate text-xs text-muted-foreground">/site/{website.slug}</p></div></div>;
}

function WebsiteOwner({ website }: { website: AdminWebsite }) {
  if (!website.ownerId) return <AdminStatusBadge tone="neutral">Unassigned</AdminStatusBadge>;
  return <div className="flex min-w-0 items-center gap-2"><span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full border border-border bg-muted text-[11px] font-bold text-secondary-foreground">{initialsOf(website.ownerName ?? website.ownerEmail ?? "")}</span><div className="min-w-0"><Link className="block truncate text-xs font-semibold text-foreground hover:text-brass hover:underline" to={`/admin/customers/${website.ownerId}`}>{website.ownerName}</Link><p className="truncate text-xs text-muted-foreground">{website.ownerEmail}</p></div></div>;
}

function WebsiteStatusBadges({ website }: { website: AdminWebsite }) {
  const publicationState = website.publicationState ?? (website.published ? "published" : "unpublished");
  return <div className="flex flex-wrap items-start gap-1"><AdminStatusBadge tone={publicationTone(publicationState)}>{publicationLabels[publicationState]}</AdminStatusBadge>{website.lifecycleState !== "active" && <WebsiteStatus website={website}/>}</div>;
}

/** Row actions. The suspend item runs the same flow as before: confirmation dialog for suspending, prompt for reactivating. */
function WebsiteActionsMenu({ website, pendingId, onStatusChange }: { website: AdminWebsite; pendingId?: string; onStatusChange: (website: AdminWebsite) => void }) {
  const live = isPublicSiteLive(website);
  const suspended = website.status === "suspended";
  return <Menu.Root>
    <Menu.Trigger aria-label={`Actions for ${website.businessName ?? website.slug}`} className="inline-flex size-8 shrink-0 items-center justify-center rounded-control text-secondary-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[popup-open]:bg-muted pointer-coarse:size-11">{pendingId === website.id ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={16}/> : <MoreHorizontal aria-hidden="true" size={16}/>}</Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner align="end" className="z-50 outline-none" sideOffset={4}>
        <Menu.Popup className="min-w-56 rounded-control border border-border bg-popover p-1 text-popover-foreground shadow-overlay outline-none">
          {live
            ? <Menu.LinkItem className={menuItemClass} href={getPublicWebsiteUrl(website.slug)} rel="noreferrer" target="_blank"><ExternalLink aria-hidden="true" className="text-muted-foreground" size={15}/>View website</Menu.LinkItem>
            : <Menu.Item className={menuItemClass} disabled><ExternalLink aria-hidden="true" className="text-muted-foreground" size={15}/><span className="grid">View website<span className="text-xs text-muted-foreground">{website.published ? "Site unavailable" : "Not published"}</span></span></Menu.Item>}
          <Menu.LinkItem aria-label="Preview or edit website" className={menuItemClass} closeOnClick render={<Link to={`/admin/websites/${website.id}/editor`}/>}><Pencil aria-hidden="true" className="text-muted-foreground" size={15}/><span className="grid">Open in editor<span className="text-xs text-muted-foreground">Preview / edit</span></span></Menu.LinkItem>
          <Menu.Separator className="my-1 h-px bg-border"/>
          <Menu.Item aria-label={statusActionLabel(website, pendingId)} className={cx(menuItemClass, !suspended && "text-danger data-[highlighted]:bg-danger-soft")} disabled={pendingId === website.id} onClick={() => onStatusChange(website)}>{suspended ? <RotateCcw aria-hidden="true" size={15}/> : <Ban aria-hidden="true" size={15}/>}{suspended ? "Reactivate" : "Suspend"}</Menu.Item>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}

function WebsitesTable({ items, pendingId, onStatusChange }: { items: AdminWebsite[]; pendingId?: string; onStatusChange: (website: AdminWebsite) => void }) {
  return (
    <>
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full min-w-[860px] table-fixed text-left text-xs">
        <colgroup><col className="w-[28%]"/><col className="w-[24%]"/><col className="w-[14%]"/><col className="w-[17%]"/><col className="w-[12%]"/><col className="w-[5%]"/></colgroup>
        <thead><tr><th className={headingClass} scope="col">Website</th><th className={headingClass} scope="col">Owner</th><th className={headingClass} scope="col">Template</th><th className={headingClass} scope="col">Status</th><th className={headingClass} scope="col">Last updated</th><th className={cx(headingClass, "text-right")} scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody className="divide-y divide-border">
          {items.map((website) => <tr className="transition-colors hover:bg-surface-secondary" key={website.id}>
            <td className="px-3 py-3"><WebsiteIdentity website={website}/></td>
            <td className="px-3 py-3"><WebsiteOwner website={website}/></td>
            <td className="truncate px-3 py-3 text-[13px] text-secondary-foreground">{templateNameOf(website) ?? <span className="text-muted-foreground">—</span>}</td>
            <td className="px-3 py-3"><WebsiteStatusBadges website={website}/></td>
            <td className="px-3 py-3 text-muted-foreground">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(website.updatedAt))}</td>
            <td className="px-3 py-3 text-right"><WebsiteActionsMenu website={website} pendingId={pendingId} onStatusChange={onStatusChange}/></td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4 xl:hidden">
      {items.map((website) => <WebsiteCard key={website.id} website={website} pendingId={pendingId} onStatusChange={onStatusChange}/>)}
    </div>
    </>
  );
}

function WebsiteCard({ website, pendingId, onStatusChange }: { website: AdminWebsite; pendingId?: string; onStatusChange: (website: AdminWebsite) => void }) {
  const updatedDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(website.updatedAt));
  return <article className="flex min-w-0 flex-col rounded-card border border-border bg-card p-4">
    <header className="flex min-w-0 items-start justify-between gap-3"><WebsiteIdentity website={website}/><WebsiteStatusBadges website={website}/></header>
    <dl className="mt-4 grid min-w-0 grid-cols-2 gap-x-3 gap-y-3 border-t border-border pt-3 text-xs">
      <div className="col-span-2 min-w-0"><dt className="mb-1 text-xs font-medium text-muted-foreground">Owner</dt><dd className="min-w-0"><WebsiteOwner website={website}/></dd></div>
      <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">Template</dt><dd className="mt-0.5 break-words text-[13px]">{templateNameOf(website) ?? "—"}</dd></div>
      <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">Last updated</dt><dd className="mt-0.5 break-words text-[13px]">{updatedDate}</dd></div>
    </dl>
    <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
      {isPublicSiteLive(website) && <a className={buttonClassName({ variant: "secondary", size: "sm" })} href={getPublicWebsiteUrl(website.slug)} rel="noreferrer" target="_blank"><ExternalLink aria-hidden="true" size={14}/>View website</a>}
      <Link aria-label="Preview or edit website" className={buttonClassName({ variant: "secondary", size: "sm" })} to={`/admin/websites/${website.id}/editor`}><Pencil aria-hidden="true" size={14}/>Open in editor</Link>
      <Link aria-label="Website settings" className={buttonClassName({ variant: "secondary", size: "sm" })} to={`/admin/websites/${website.id}/settings`}><Settings aria-hidden="true" size={14}/>Settings</Link>
      <button aria-label={statusActionLabel(website, pendingId)} className={buttonClassName({ variant: "secondary", size: "sm", className: website.status === "suspended" ? "" : "text-danger" })} disabled={pendingId === website.id} onClick={() => onStatusChange(website)} type="button">{pendingId === website.id ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={14}/> : website.status === "suspended" ? <RotateCcw aria-hidden="true" size={14}/> : <Ban aria-hidden="true" size={14}/>}{website.status === "suspended" ? "Reactivate" : "Suspend"}</button>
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
      <PageHeader title="Websites" description="Search and manage your website profiles." actions={<Link className={buttonClassName({})} to="/admin/websites/new"><Plus aria-hidden="true" size={16}/>Create website</Link>}/>

      <section className={cardClassName({ padding: "none", className: "overflow-hidden" })}>
        <AdminToolbar label="Website filters">
          <AdminSearchField className="w-full sm:w-72" label="Search websites" onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Search name or address" value={search}/>
          <AdminSegmented className="max-sm:grid max-sm:w-full max-sm:grid-cols-2" label="Filter by status" onChange={changeStatus} options={[{ value: "all", label: "All" , ariaLabel: "All statuses" }, { value: "active", label: "Active" }, { value: "suspended", label: "Admin suspended" }, { value: "expired", label: "Expired" }]} value={status}/>
          {result && <span className="ml-auto text-[13px] text-muted-foreground max-sm:w-full">{result.pagination.totalItems} websites</span>}
        </AdminToolbar>
        {loading && <p className="p-8 text-center text-sm text-muted-foreground" role="status">Loading websites…</p>}
        {error && <div className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-danger/25 bg-danger-soft p-4 text-sm text-danger" role="alert"><p>{error}</p><button className={buttonClassName({ variant: "destructive", size: "sm" })} onClick={() => setReloadKey((value) => value + 1)} type="button">Retry</button></div>}
        {statusError && <p className="mx-4 mt-4 rounded-control border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">{statusError}</p>}
        {!loading && !error && result && (result.items.length > 0
          ? <WebsitesTable items={result.items} pendingId={pendingStatusId} onStatusChange={(website) => void toggleWebsiteStatus(website)} />
          : <AdminEmptyState icon={<Globe2 size={18}/>} title="No websites found" description="Try another search or create your first website." action={<Link className={buttonClassName({ variant: "secondary", size: "sm" })} to="/admin/websites/new">Create a website</Link>}/>)}
        {!loading && !error && result && result.pagination.totalItems > 0 && (
          <AdminPagination summary={`Page ${result.pagination.page} of ${Math.max(1, result.pagination.totalPages)} · ${result.pagination.totalItems} websites`} onPrevious={() => setPage((value) => value - 1)} onNext={() => setPage((value) => value + 1)} previousDisabled={page <= 1} nextDisabled={page >= result.pagination.totalPages}/>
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
