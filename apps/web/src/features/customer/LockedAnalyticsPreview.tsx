import { Link } from "react-router";
import { ChartNoAxesCombined } from "lucide-react";
import { CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";

export function LockedAnalyticsPreview({ from, to }: { from: string; to: string }) {
  return <section aria-label="Visitor analytics plan preview" className={cardClassName({ padding: "none", className: "px-5 py-10 sm:px-8 sm:py-14" })}>
    <div className="mx-auto max-w-xl text-center"><span className="mx-auto grid size-11 place-items-center rounded-control border border-border bg-muted text-brass"><ChartNoAxesCombined aria-hidden="true" size={20}/></span><CustomerPortalStatusBadge className="mx-auto mt-4" dot tone="warning">Dashboard locked</CustomerPortalStatusBadge><h2 className="mt-3 text-lg font-semibold text-foreground">Your analytics history is being collected</h2><p className="mt-1.5 text-sm leading-6 text-muted-foreground">Upgrade your plan to unlock historical visitor reports. No report values are shown while analytics access is locked.</p><p className="mt-2 text-xs text-muted-foreground">Selected period: {from} to {to} (UTC)</p><Link className={buttonClassName({ className: "mt-5" })} to="/customer/subscription">View plans</Link></div>
  </section>;
}
