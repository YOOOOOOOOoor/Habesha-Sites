import { Link } from "react-router";
import { ChartNoAxesCombined } from "lucide-react";
import { CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";

export function LockedAnalyticsPreview({ from, to }: { from: string; to: string }) {
  return <section aria-label="Visitor analytics plan preview" className="rounded-xl border border-border bg-card p-5 sm:p-7">
    <div className="mx-auto max-w-2xl text-center"><span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-muted text-primary"><ChartNoAxesCombined aria-hidden="true" size={23}/></span><CustomerPortalStatusBadge className="mx-auto mt-4" tone="warning">Dashboard locked</CustomerPortalStatusBadge><h2 className="mt-3 text-xl font-semibold">Your analytics history is being collected</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Upgrade your plan to unlock historical visitor reports. No report values are shown while analytics access is locked.</p><p className="mt-3 text-xs text-muted-foreground">Selected period: {from} to {to} (UTC)</p><Link className="mt-5 inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/subscription">View plans</Link></div>
  </section>;
}
