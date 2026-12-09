import type { ReactNode } from "react";
import { Coffee } from "lucide-react";
import { Link } from "react-router";

export function PortalHeaderFrame({ brandHref, brandLabel = "Habesha Sites", brandCaption, brandAction, actions }: { brandHref: string; brandLabel?: string; brandCaption?: string; brandAction?: ReactNode; actions: ReactNode }) {
  return <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-card/95 px-4 backdrop-blur sm:px-7">
    <div className="flex min-w-0 items-center gap-2">
      <Link aria-label={`${brandLabel} home`} className="inline-flex items-center gap-2.5 rounded-lg text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring" to={brandHref}>
        <PortalBrandMark />
        <span><span className="block text-[15px] font-semibold tracking-[-0.02em]">{brandLabel}</span>{brandCaption && <span className="mt-0.5 block text-[10px] text-muted-foreground">{brandCaption}</span>}</span>
      </Link>
      {brandAction}
    </div>
    <div className="flex items-center gap-2">{actions}</div>
  </header>;
}

export function PortalBrandMark({ className = "", brand = false, compact = false }: { className?: string; brand?: boolean; compact?: boolean }) {
  return <span className={`flex ${compact ? "size-8" : "size-9"} items-center justify-center rounded-xl ${brand ? "bg-primary text-primary-foreground" : "bg-muted text-primary"} ${className}`}><Coffee aria-hidden="true" size={19} /></span>;
}
