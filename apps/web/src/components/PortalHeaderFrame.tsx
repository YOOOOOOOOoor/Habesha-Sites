import type { ReactNode } from "react";
import { Link } from "react-router";

/**
 * Top bar of the portal content column: mobile menu and brand on small screens,
 * a section / page breadcrumb on desktop, and page-wide actions on the right.
 */
export function PortalHeaderFrame({ brandHref, brandLabel = "Habesha Sites", section, sectionHref, title, leading, actions }: {
  brandHref: string; brandLabel?: string; section?: string; sectionHref?: string; title?: string; leading?: ReactNode; actions: ReactNode;
}) {
  return <header className="portal-topbar">
    {leading}
    <Link aria-label={`${brandLabel} home`} className="inline-flex min-w-0 items-center gap-2 rounded-full text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:hidden" to={brandHref}>
      <PortalBrandMark compact/>
      <span className="truncate text-[17px] font-bold tracking-[-0.045em]">{brandLabel}</span>
    </Link>
    {title && <nav aria-label="Breadcrumb" className="portal-crumbs">
      {section && (sectionHref ? <Link to={sectionHref}>{section}</Link> : <span>{section}</span>)}
      {section && <span aria-hidden="true">/</span>}
      <span aria-current="page">{title}</span>
    </nav>}
    <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2.5">{actions}</div>
  </header>;
}

/** Brand block at the top of a portal sidebar. The name fades out in the icon rail. */
export function PortalSidebarBrand({ href, label = "Habesha Sites" }: { href: string; label?: string }) {
  return <div className="portal-brand">
    <Link aria-label={`${label} home`} className="portal-brand-link" data-tip={label} to={href}>
      <PortalBrandMark/>
      <span className="portal-brand-text"><span>{label}</span></span>
    </Link>
  </div>;
}

/** The four-petal Habesha Sites mark. Its colour comes from the text colour of .portal-brand-mark. */
export function BrandPetals({ className }: { className?: string }) {
  return <svg aria-hidden="true" className={className} fill="currentColor" focusable="false" viewBox="0 0 40 40">{[0, 90, 180, 270].map((turn) => <path d="M20 19C-3 18 3 1 13 3Q21 4 20 19" key={turn} transform={`rotate(${turn} 20 20)`}/>)}</svg>;
}

export function PortalBrandMark({ className = "", compact = false }: { className?: string; brand?: boolean; compact?: boolean }) {
  return <span className={`portal-brand-mark ${compact ? "size-7" : "size-8"} ${className}`}><BrandPetals/></span>;
}

/** Initials for the sidebar user chip, from a name or an email address. */
export function portalInitials(value?: string) {
  const source = (value ?? "").split("@")[0]!.replace(/[._-]+/gu, " ").trim();
  const parts = source.split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts.length === 1 ? parts[0]!.slice(0, 2) : `${parts[0]![0]}${parts.at(-1)![0]}`).toUpperCase();
}
