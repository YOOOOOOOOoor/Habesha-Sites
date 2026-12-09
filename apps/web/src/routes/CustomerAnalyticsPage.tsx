import { Link } from "react-router";
import { ChartNoAxesCombined } from "lucide-react";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerFirstWebsitePrompt, CustomerPortalButton, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";

export function CustomerAnalyticsPage() {
  const portal = useCustomerPortal();
  if (portal.loading && !portal.dashboard) return <CustomerPortalState kind="loading" title="Loading your websites"/>;
  if (portal.needsFirstWebsite) return <div className="space-y-5"><CustomerPortalPageHeader eyebrow="Workspace" title="Analytics" description="Choose a website to review privacy-conscious visitor activity."/><CustomerFirstWebsitePrompt loadError={portal.dashboardError ?? portal.entitlementsError} onRetry={portal.retry}/></div>;
  if (!portal.dashboard) return <CustomerPortalState kind="error" title="Analytics access could not be checked">{portal.dashboardError ?? "Your websites could not be loaded."}<div><CustomerPortalButton className="mt-3" onClick={portal.retry} type="button" variant="outline">Try again</CustomerPortalButton></div></CustomerPortalState>;
  const owners = portal.dashboard.websites.filter((site) => site.membershipRole === "owner");
  const analyticsEnabled = portal.entitlements?.features.find((feature) => feature.key === "visitor_analytics")?.value === true;
  if (portal.entitlementsError) return <CustomerPortalState kind="error" title="Analytics access could not be confirmed">Your effective plan access could not be checked. Retry before opening analytics.<div><CustomerPortalButton className="mt-3" onClick={portal.retry} type="button" variant="outline">Check access again</CustomerPortalButton></div></CustomerPortalState>;
  return <div className="space-y-6">
    <CustomerPortalPageHeader eyebrow="Workspace" title="Analytics" description="Choose a website to review privacy-conscious visitor activity."/>
    {!owners.length ? <CustomerPortalState kind="empty" title="No owner-managed websites">Analytics access is limited to website Owners. Websites where you are an Editor or Viewer are not shown here.</CustomerPortalState> : <>
      {!analyticsEnabled && <p className="rounded-xl border border-border bg-muted p-4 text-sm leading-6 text-secondary-foreground">Visits continue to be collected and stored for your websites. Your current plan does not include dashboard access; the locked preview explains the available report.</p>}
      <ul className="grid gap-4 md:grid-cols-2">{owners.map((site) => <li className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5" key={site.id}><div className="flex items-start justify-between gap-3"><span className="flex size-10 items-center justify-center rounded-lg bg-muted text-primary"><ChartNoAxesCombined aria-hidden="true" size={18}/></span><CustomerPortalStatusBadge tone={analyticsEnabled ? "success" : "warning"}>{analyticsEnabled ? "Available" : "Locked by plan"}</CustomerPortalStatusBadge></div><h2 className="mt-4 break-words text-lg font-semibold">{site.businessName?.trim() || site.slug}</h2><p className="mt-1 break-all text-sm text-muted-foreground">/site/{site.slug}</p><Link className={`mt-5 inline-flex min-h-10 w-fit items-center gap-2 rounded-lg px-4 text-sm font-semibold ${analyticsEnabled ? "bg-primary text-primary-foreground hover:bg-primary-hover" : "border border-border text-foreground hover:bg-muted"}`} to={`/customer/websites/${encodeURIComponent(site.id)}/analytics`}>{analyticsEnabled ? "View analytics" : "Open locked preview"}</Link></li>)}</ul>
    </>}
  </div>;
}
