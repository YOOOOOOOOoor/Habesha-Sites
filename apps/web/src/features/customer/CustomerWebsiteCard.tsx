import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChartNoAxesCombined, ChevronDown, CircleAlert, Ellipsis, ExternalLink, Eye, Pencil, Settings, ShoppingBag, Star, Users } from "lucide-react";
import { Link } from "react-router";
import type { CustomerDashboard } from "@habesha/contracts";
import { CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { buttonClassName } from "@/components/ui/button";
import { WebsiteThumbnail, websiteTemplateName } from "./WebsiteThumbnail";
import { guidance } from "@/content/guidance";

type CustomerWebsite = CustomerDashboard["websites"][number];
function date(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }

const accountLabels: Record<CustomerWebsite["access"]["account"]["status"], string> = {
  paid_active: "Paid subscription active", paid_grace: "Paid grace period", paid_expired: "Paid subscription expired",
  trial_active: "Trial active", trial_expired: "Trial expired", manually_deactivated: "Subscription manually deactivated", account_suspended: "Account suspended",
  no_active_coverage: "No active coverage", owner_unavailable: "Account unavailable",
};
const websiteLabels: Record<CustomerWebsite["access"]["website"]["status"], string> = {
  publicly_accessible: "Published and publicly accessible", unpublished: "Unpublished",
  administrator_suspended: "Suspended by an administrator", account_expiry_suspension: "Unavailable because account coverage ended",
  website_expired: "Website unavailable", account_restricted: "Restricted by account status", owner_unavailable: "Account unavailable",
};
const shortWebsiteLabels: Record<CustomerWebsite["access"]["website"]["status"], string> = {
  publicly_accessible: "Published", unpublished: "Draft", administrator_suspended: "Suspended", account_expiry_suspension: "Unavailable",
  website_expired: "Expired", account_restricted: "Restricted", owner_unavailable: "Unavailable",
};
const editingReasons: Record<Exclude<CustomerWebsite["access"]["editing"]["reason"], "available">, string> = {
  account_suspended: "Editing is unavailable while the account is suspended.", paid_grace: "Editing is paused during the paid grace period.",
  membership_read_only: "Your website access is read-only.", subscription_inactive: "Editing is unavailable because there is no active subscription.",
  trial_expired: "Editing is unavailable because the trial has ended.", owner_unavailable: "Editing is unavailable because the account cannot be accessed.",
};
const publishingReasons: Record<Exclude<CustomerWebsite["access"]["publishing"]["reason"], "available">, string> = {
  account_suspended: "Publishing is unavailable while the account is suspended.", paid_grace: "Publishing is paused during the paid grace period.",
  membership_not_owner: "Only the website owner can publish changes.", subscription_inactive: "Publishing is unavailable because there is no active subscription.",
  trial_expired: "Publishing is unavailable because the trial has ended.", owner_unavailable: "Publishing is unavailable because the account cannot be accessed.",
};

function coverageTone(status: CustomerWebsite["access"]["account"]["status"]) {
  if (status === "paid_active" || status === "trial_active") return "success" as const;
  if (status === "paid_grace" || status === "trial_expired") return "warning" as const;
  if (status === "paid_expired" || status === "manually_deactivated" || status === "account_suspended") return "error" as const;
  return "neutral" as const;
}

/**
 * Image-led website card. `compact` (Overview) leaves out the access and management details; `unpublishedChanges`
 * comes from the website's publication state when the page has loaded it.
 */
export function CustomerWebsiteCard({ website, compact = false, unpublishedChanges }: { website: CustomerWebsite; compact?: boolean; unpublishedChanges?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const publicUrl = getPublicWebsiteUrl(website.slug);
  const websiteName = website.businessName?.trim() || website.slug;
  const canManage = website.membershipRole === "owner";
  const canEdit = website.membershipRole === "owner" || website.membershipRole === "editor";
  const access = website.access;
  const dates = [
    ["Subscription expiry", access.account.subscriptionExpiresAt],
    ["Grace period ends", access.account.graceEndsAt],
    ["Trial expires", access.account.trialExpiresAt],
    ["Website expiry", access.website.expiresAt],
  ] as const;
  const hasPrimaryAccess = access.editing.available && canEdit;
  const hasViewerAccess = website.membershipRole === "viewer";
  const hasActions = hasPrimaryAccess || hasViewerAccess || access.website.status === "publicly_accessible" || canManage;

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [menuOpen]);

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]') ?? [])];
    const currentIndex = items.indexOf(document.activeElement as HTMLAnchorElement);
    if (event.key === "Escape") {
      event.preventDefault(); setMenuOpen(false); triggerRef.current?.focus(); return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : currentIndex < 0 ? event.key === "ArrowDown" ? 0 : items.length - 1 : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[nextIndex]?.focus();
    }
  };

  const openMenuFromKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape" && menuOpen) {
      event.preventDefault(); setMenuOpen(false); triggerRef.current?.focus(); return;
    }
    if (event.key !== "ArrowDown" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault(); setMenuOpen(true);
    window.setTimeout(() => menuRef.current?.querySelector<HTMLAnchorElement>('[role="menuitem"]')?.focus(), 0);
  };

  const menuLinkClass = "flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";
  const closeMenu = () => setMenuOpen(false);
  const manageLinkClass = "inline-flex min-h-8 items-center gap-1.5 rounded-control border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-10";
  const websiteStatus = access.website.status;
  const isPublic = websiteStatus === "publicly_accessible";
  const tone = coverageTone(access.account.status);
  const statusLine = isPublic ? website.publishedAt ? `Published ${date(website.publishedAt)}` : websiteLabels[websiteStatus] : websiteStatus === "unpublished" ? "Not published yet. Visitors cannot see this website." : websiteLabels[websiteStatus];
  const hasOrders = website.catalogTemplateId === "ecommerce-brutalist" || website.hasOrders;
  const templateName = websiteTemplateName(website);

  return <article className="relative flex h-full min-w-0 flex-col rounded-card border border-border bg-card text-card-foreground shadow-raised">
    <WebsiteThumbnail className="rounded-t-card border-b border-border" website={website}>
      <span className="absolute left-2.5 top-2.5 rounded-full bg-card shadow-raised"><CustomerPortalStatusBadge dot tone={isPublic ? "success" : websiteStatus === "unpublished" ? "neutral" : "error"}>{shortWebsiteLabels[websiteStatus]}</CustomerPortalStatusBadge></span>
    </WebsiteThumbnail>
    <div className="flex min-w-0 items-start gap-3 px-4 pt-3.5 sm:px-5 sm:pt-4">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <h2 className="min-w-0 break-words text-[15px] font-semibold tracking-tight">{websiteName}</h2>
          <CustomerPortalStatusBadge tone={canManage ? "accent" : "neutral"} className="shrink-0 capitalize">{website.membershipRole}</CustomerPortalStatusBadge>
        </div>
        <p className="mt-0.5 break-all text-[13px] text-muted-foreground">/site/{website.slug}{templateName ? <> <span aria-hidden="true">·</span> {templateName}</> : null} <span aria-hidden="true">·</span> Updated {date(website.updatedAt)}</p>
      </div>
    </div>
    <div className="flex-1 space-y-2 px-4 pb-4 pt-2.5 sm:px-5">
      {unpublishedChanges && <p className="flex items-start gap-1.5 text-[13px] leading-5 text-warning"><CircleAlert aria-hidden="true" className="mt-0.5 shrink-0" size={14}/>{isPublic ? "Unpublished changes: visitors still see the last published version." : "Draft changes saved, not published yet."}</p>}
      {website.membershipRole !== "owner" && <p className="text-[13px] leading-5 text-muted-foreground">{website.membershipRole === "editor" ? "You can edit content. Publishing, billing, team and settings belong to the Owner." : "You can preview this website. Editing belongs to the Owner and Editors."}</p>}
      <p className="min-w-0 text-[13px] leading-5 text-secondary-foreground">{statusLine}</p>
      {tone !== "success" && <p className={`flex items-start gap-1.5 text-[13px] leading-5 ${tone === "error" ? "text-danger" : tone === "warning" ? "text-warning" : "text-muted-foreground"}`}><CircleAlert aria-hidden="true" className="mt-0.5 shrink-0" size={14}/>{accountLabels[access.account.status]}</p>}
    </div>

    {!compact && <details className="group border-t border-border">
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-4 text-[13px] font-medium text-secondary-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5 [&::-webkit-details-marker]:hidden">Access, dates and management<ChevronDown aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" size={15}/></summary>
      <div className="space-y-3 px-4 pb-4 sm:px-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <section aria-label="Account coverage"><h3 className="text-xs font-medium text-muted-foreground">Account coverage</h3><div className="mt-1"><CustomerPortalStatusBadge tone={tone}>{accountLabels[access.account.status]}</CustomerPortalStatusBadge></div></section>
          <section aria-label="Website access"><h3 className="text-xs font-medium text-muted-foreground">Website status</h3><p className="mt-1 text-[13px] font-medium">{websiteLabels[websiteStatus]}</p></section>
          <section className="sm:col-span-2" aria-label="Editing and publishing access"><h3 className="text-xs font-medium text-muted-foreground">Editing and publishing</h3><div className="mt-1 grid gap-2 text-[13px] sm:grid-cols-2"><p><span className="font-medium">Editing: {access.editing.available ? "Available" : "Unavailable"}</span>{!access.editing.available && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{access.editing.reason === "subscription_inactive" && access.account.status === "manually_deactivated" ? "Editing is unavailable because Business Plus was manually deactivated. Start an active subscription or eligible trial to regain access." : access.editing.reason === "available" ? "" : editingReasons[access.editing.reason]}</span>}</p><p><span className="font-medium">Publishing: {access.publishing.available ? "Available" : "Unavailable"}</span>{!access.publishing.available && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{access.publishing.reason === "subscription_inactive" && access.account.status === "manually_deactivated" ? "Publishing is unavailable because Business Plus was manually deactivated. Start an active subscription or eligible trial to regain access." : access.publishing.reason === "available" ? "" : publishingReasons[access.publishing.reason]}</span>}</p></div></section>
          {dates.some(([, value]) => value) && <dl className="grid gap-2 text-xs sm:col-span-2 sm:grid-cols-2">{dates.flatMap(([label, value]) => value ? [<div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-0.5 font-medium">{date(value)}</dd></div>] : [])}</dl>}
        </div>
        {(hasOrders || canManage || hasPrimaryAccess) && <nav aria-label={`Manage ${websiteName}`} className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
          {hasOrders && <Link className={manageLinkClass} to={`/customer/websites/${encodeURIComponent(website.id)}/orders`}><ShoppingBag aria-hidden="true" size={14}/>Orders</Link>}
          {hasPrimaryAccess && <Link className={manageLinkClass} to={`/customer/websites/${encodeURIComponent(website.id)}/editor`}><Pencil aria-hidden="true" size={14}/>{guidance.actions.editWebsite}</Link>}
          {canManage && <>
            <Link className={manageLinkClass} to={`/customer/websites/${encodeURIComponent(website.id)}/settings`}><Settings aria-hidden="true" size={14}/>Settings</Link>
            <Link className={manageLinkClass} to={`/customer/websites/${encodeURIComponent(website.id)}/team`}><Users aria-hidden="true" size={14}/>Team</Link>
            <Link className={manageLinkClass} to={`/customer/websites/${encodeURIComponent(website.id)}/analytics`}><ChartNoAxesCombined aria-hidden="true" size={14}/>Analytics</Link>
            <Link className={manageLinkClass} to={`/customer/websites/${encodeURIComponent(website.id)}/reviews`}><Star aria-hidden="true" size={14}/>Reviews</Link>
          </>}
        </nav>}
      </div>
    </details>}

    <div className="flex min-h-14 items-center gap-1.5 border-t border-border px-4 py-2.5 sm:px-5">
      {hasPrimaryAccess && <Link className={buttonClassName({ variant: "secondary", size: "sm" })} to={`/customer/websites/${encodeURIComponent(website.id)}/editor`}><Pencil aria-hidden="true" size={14}/>{guidance.actions.editWebsite}</Link>}
      {isPublic && <a aria-label={`View website: ${websiteName} (opens public site in a new tab)`} className={buttonClassName({ variant: "ghost", size: "sm" })} href={publicUrl} rel="noreferrer" target="_blank"><ExternalLink aria-hidden="true" size={14}/>View website</a>}
      {hasActions && <div className="relative ml-auto shrink-0" ref={menuRef}>
        <button aria-controls={menuId} aria-expanded={menuOpen} aria-haspopup="menu" aria-label={`Website actions for ${websiteName}`} className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setMenuOpen((open) => !open)} onKeyDown={openMenuFromKeyboard} ref={triggerRef} title="Website actions" type="button"><Ellipsis aria-hidden="true" size={19}/></button>
        {menuOpen && <div aria-label={`Actions for ${websiteName}`} className="absolute bottom-11 right-0 z-30 w-56 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-overlay" id={menuId} onBlur={(event) => { if (!menuRef.current?.contains(event.relatedTarget as Node | null)) setMenuOpen(false); }} onKeyDown={onMenuKeyDown} role="menu">
          {hasPrimaryAccess && <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/editor`}><Pencil aria-hidden="true" size={16}/>{guidance.actions.editWebsite}</Link>}
          {!hasPrimaryAccess && hasViewerAccess && <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/editor`}><Eye aria-hidden="true" size={16}/>View website</Link>}
          {access.website.status === "publicly_accessible" && <a aria-label={`View website: ${websiteName} (opens public site in a new tab)`} className={menuLinkClass} href={publicUrl} onClick={closeMenu} rel="noreferrer" role="menuitem" target="_blank"><ExternalLink aria-hidden="true" size={16}/>View website</a>}
          {canManage && <>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/settings`}><Settings aria-hidden="true" size={16}/>Settings</Link>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/team`}><Users aria-hidden="true" size={16}/>Team</Link>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/analytics`}><ChartNoAxesCombined aria-hidden="true" size={16}/>Analytics</Link>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/reviews`}><Star aria-hidden="true" size={16}/>Reviews</Link>
          </>}
        </div>}
      </div>}
    </div>
  </article>;
}
