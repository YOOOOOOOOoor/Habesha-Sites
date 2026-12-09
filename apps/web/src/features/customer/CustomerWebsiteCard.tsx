import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, Ellipsis, Eye, Globe2, Pencil, Settings, ShoppingBag, Star, Users } from "lucide-react";
import { Link } from "react-router";
import type { CustomerDashboard } from "@habesha/contracts";
import { CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";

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

export function CustomerWebsiteCard({ website, compact = false }: { website: CustomerWebsite; compact?: boolean }) {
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

  return <article className="relative flex h-full min-w-0 flex-col rounded-2xl border border-border/80 bg-card text-card-foreground">
    <div className="flex min-w-0 items-start gap-3 p-4 sm:p-5">
      <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-primary"><Globe2 size={21}/></span>
      <div className="min-w-0 flex-1 pt-0.5">
        <h2 className="break-words text-base font-semibold tracking-tight sm:text-lg">{websiteName}</h2>
        <p className="mt-1 break-all text-sm text-muted-foreground">/site/{website.slug}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <CustomerPortalStatusBadge tone={access.website.status === "publicly_accessible" ? "success" : access.website.status === "unpublished" ? "neutral" : "error"}>{websiteLabels[access.website.status]}</CustomerPortalStatusBadge>
          <CustomerPortalStatusBadge tone="neutral" className="capitalize">{website.membershipRole}</CustomerPortalStatusBadge>
        </div>
      </div>
      {hasActions && <div className="relative shrink-0" ref={menuRef}>
        <button aria-controls={menuId} aria-expanded={menuOpen} aria-haspopup="menu" aria-label={`Website actions for ${websiteName}`} className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setMenuOpen((open) => !open)} onKeyDown={openMenuFromKeyboard} ref={triggerRef} title="Website actions" type="button"><Ellipsis aria-hidden="true" size={19}/></button>
        {menuOpen && <div aria-label={`Actions for ${websiteName}`} className="absolute right-0 top-11 z-30 w-52 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg" id={menuId} onBlur={(event) => { if (!menuRef.current?.contains(event.relatedTarget as Node | null)) setMenuOpen(false); }} onKeyDown={onMenuKeyDown} role="menu">
          {hasPrimaryAccess && <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/editor`}><Pencil aria-hidden="true" size={16}/>Edit website</Link>}
          {!hasPrimaryAccess && hasViewerAccess && <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/editor`}><Eye aria-hidden="true" size={16}/>View website</Link>}
          {access.website.status === "publicly_accessible" && <a className={menuLinkClass} href={publicUrl} onClick={closeMenu} rel="noreferrer" role="menuitem" target="_blank">Open public site <ArrowUpRight aria-hidden="true" size={15}/></a>}
          {canManage && <>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/settings`}><Settings aria-hidden="true" size={16}/>Settings</Link>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/team`}><Users aria-hidden="true" size={16}/>Team</Link>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/analytics`}><ChartNoAxesCombined aria-hidden="true" size={16}/>Analytics</Link>
            <Link className={menuLinkClass} onClick={closeMenu} role="menuitem" to={`/customer/websites/${encodeURIComponent(website.id)}/reviews`}><Star aria-hidden="true" size={16}/>Reviews</Link>
          </>}
        </div>}
      </div>}
    </div>

    <div className={`flex-1 border-t border-border px-4 py-3 sm:px-5 ${compact ? "" : "space-y-4"}`}>
      {(hasPrimaryAccess || access.website.status === "publicly_accessible" || canManage) && <nav aria-label={`Quick actions for ${websiteName}`} className={`flex flex-wrap items-center gap-1.5 ${compact ? "mb-3" : ""}`}>
        {hasPrimaryAccess && <Link className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/customer/websites/${encodeURIComponent(website.id)}/editor`}><Pencil aria-hidden="true" size={14}/>Edit website</Link>}
        {access.website.status === "publicly_accessible" && <a className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 text-xs font-medium text-primary transition hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" href={publicUrl} rel="noreferrer" target="_blank"><ArrowUpRight aria-hidden="true" size={14}/>Open public site</a>}
        {(website.catalogTemplateId === "ecommerce-brutalist" || website.hasOrders) && <Link className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/customer/websites/${encodeURIComponent(website.id)}/orders`}><ShoppingBag aria-hidden="true" size={14}/>Orders</Link>}
        {canManage && <>
          <Link className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/customer/websites/${encodeURIComponent(website.id)}/settings`}><Settings aria-hidden="true" size={14}/>Settings</Link>
          <Link className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/customer/websites/${encodeURIComponent(website.id)}/team`}><Users aria-hidden="true" size={14}/>Team</Link>
          <Link className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/customer/websites/${encodeURIComponent(website.id)}/analytics`}><ChartNoAxesCombined aria-hidden="true" size={14}/>Analytics</Link>
          <Link className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={`/customer/websites/${encodeURIComponent(website.id)}/reviews`}><Star aria-hidden="true" size={14}/>Reviews</Link>
        </>}
      </nav>}
      {!compact && <div className="grid gap-3 sm:grid-cols-2">
        <section aria-label="Account coverage"><h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Account coverage</h3><div className="mt-1.5"><CustomerPortalStatusBadge tone={coverageTone(access.account.status)}>{accountLabels[access.account.status]}</CustomerPortalStatusBadge></div></section>
        <section aria-label="Website access"><h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Website status</h3><p className="mt-1.5 text-sm font-medium">{websiteLabels[access.website.status]}</p></section>
        <section className="sm:col-span-2" aria-label="Editing and publishing access"><h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Editing and publishing</h3><div className="mt-2 grid gap-2 text-sm sm:grid-cols-2"><p><span className="font-medium">Editing: {access.editing.available ? "Available" : "Unavailable"}</span>{!access.editing.available && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{access.editing.reason === "subscription_inactive" && access.account.status === "manually_deactivated" ? "Editing is unavailable because Business Plus was manually deactivated. Start an active subscription or eligible trial to regain access." : access.editing.reason === "available" ? "" : editingReasons[access.editing.reason]}</span>}</p><p><span className="font-medium">Publishing: {access.publishing.available ? "Available" : "Unavailable"}</span>{!access.publishing.available && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{access.publishing.reason === "subscription_inactive" && access.account.status === "manually_deactivated" ? "Publishing is unavailable because Business Plus was manually deactivated. Start an active subscription or eligible trial to regain access." : access.publishing.reason === "available" ? "" : publishingReasons[access.publishing.reason]}</span>}</p></div></section>
        {dates.some(([, value]) => value) && <dl className="grid gap-2 border-t border-border pt-3 text-xs sm:col-span-2 sm:grid-cols-2">{dates.flatMap(([label, value]) => value ? [<div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-0.5 font-medium">{date(value)}</dd></div>] : [])}</dl>}
      </div>}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"><span className="inline-flex items-center gap-1.5"><CalendarDays aria-hidden="true" size={13}/>Updated {date(website.updatedAt)}</span><span>{website.publishedAt ? `Published ${date(website.publishedAt)}` : "Not published yet"}</span></p>
    </div>
  </article>;
}
