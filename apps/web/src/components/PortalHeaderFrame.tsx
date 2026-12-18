import type { ReactNode } from "react";
import { ChevronRight, Coffee } from "lucide-react";
import { Link } from "react-router";

/**
 * Top bar of the portal content column: mobile menu and brand on small screens,
 * a section / page breadcrumb on desktop, and page-wide actions on the right.
 */
export function PortalHeaderFrame({ brandHref, brandLabel = "Ethio Sites", section, sectionHref, title, leading, actions }: {
  brandHref: string; brandLabel?: string; section?: string; sectionHref?: string; title?: string; leading?: ReactNode; actions: ReactNode;
}) {
  return <header className="portal-topbar">
    {leading}
    <Link aria-label={`${brandLabel} home`} className="inline-flex min-w-0 items-center gap-2 rounded-lg text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:hidden" to={brandHref}>
      <PortalBrandMark compact/>
      <span className="truncate text-[15px] font-bold tracking-[-0.02em]">{brandLabel}</span>
    </Link>
    {title && <nav aria-label="Breadcrumb" className="portal-crumbs">
      {section && (sectionHref ? <Link to={sectionHref}>{section}</Link> : <span>{section}</span>)}
      {section && <ChevronRight aria-hidden="true" size={14}/>}
      <span aria-current="page">{title}</span>
    </nav>}
    <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>
  </header>;
}

/** Brand block at the top of a portal sidebar. The caption fades out in the icon rail. */
export function PortalSidebarBrand({ href, caption, label = "Ethio Sites" }: { href: string; caption?: string; label?: string }) {
  return <div className="portal-brand">
    <Link aria-label={`${label} home`} className="portal-brand-link" data-tip={label} to={href}>
      <PortalBrandMark/>
      <span className="portal-brand-text"><span>{label}</span>{caption && <small>{caption}</small>}</span>
    </Link>
  </div>;
}

export function PortalBrandMark({ className = "", compact = false }: { className?: string; brand?: boolean; compact?: boolean }) {
  return <span className={`portal-brand-mark ${compact ? "size-8" : "size-9"} ${className}`}><Coffee aria-hidden="true" size={compact ? 17 : 19} strokeWidth={2}/></span>;
}

/** Initials for the sidebar user chip, from a name or an email address. */
export function portalInitials(value?: string) {
  const source = (value ?? "").split("@")[0]!.replace(/[._-]+/gu, " ").trim();
  const parts = source.split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts.length === 1 ? parts[0]!.slice(0, 2) : `${parts[0]![0]}${parts.at(-1)![0]}`).toUpperCase();
}
