import { Link } from "react-router";
import { ArrowRight, ChartNoAxesCombined, Lock } from "lucide-react";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerFirstWebsitePrompt, CustomerPortalButton, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { alertClassName } from "@/components/ui/alert";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";

export function CustomerAnalyticsPage() {
  const portal = useCustomerPortal();
  if (portal.loading && !portal.dashboard) return <CustomerPortalState kind="loading" title="Loading your websites"/>;
  if (portal.needsFirstWebsite) return <div className="space-y-5"><CustomerPortalPageHeader title="Analytics" description="Choose a website to review privacy-conscious visitor activity."/><CustomerFirstWebsitePrompt loadError={portal.dashboardError ?? portal.entitlementsError} onRetry={portal.retry}/></div>;
  if (!portal.dashboard) return <CustomerPortalState kind="error" title="Analytics access could not be checked">{portal.dashboardError ?? "Your websites could not be loaded."}<div><CustomerPortalButton className="mt-3" onClick={portal.retry} type="button" variant="outline">Try again</CustomerPortalButton></div></CustomerPortalState>;
  const owners = portal.dashboard.websites.filter((site) => site.membershipRole === "owner");
  const analyticsEnabled = portal.entitlements?.features.find((feature) => feature.key === "visitor_analytics")?.value === true;
  if (portal.entitlementsError) return <CustomerPortalState kind="error" title="Analytics access could not be confirmed">Your effective plan access could not be checked. Retry before opening analytics.<div><CustomerPortalButton className="mt-3" onClick={portal.retry} type="button" variant="outline">Check access again</CustomerPortalButton></div></CustomerPortalState>;
  return <div className="space-y-5">
    <CustomerPortalPageHeader title="Analytics" description="Choose a website to review privacy-conscious visitor activity. Analytics are available to website Owners."/>
    {!owners.length ? <CustomerPortalState kind="empty" title="No owner-managed websites">Analytics access is limited to website Owners. Websites where you are an Editor or Viewer are not shown here.</CustomerPortalState> : <>
      {!analyticsEnabled && <p className={alertClassName({ tone: "info", className: "text-sm leading-6" })}>Visits continue to be collected and stored for your websites. Your current plan does not include dashboard access; the locked preview explains the available report.</p>}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{owners.map((site) => <li className={cardClassName({ padding: "none", className: "flex min-w-0 flex-col" })} key={site.id}>
        <div className="flex min-w-0 items-start gap-3 px-4 py-4 sm:px-5"><span className="grid size-10 shrink-0 place-items-center rounded-control border border-border bg-muted text-brass"><ChartNoAxesCombined aria-hidden="true" size={18}/></span><div className="min-w-0 flex-1"><h2 className="break-words text-[15px] font-semibold text-foreground">{site.businessName?.trim() || site.slug}</h2><p className="mt-0.5 break-all text-[13px] text-muted-foreground">/site/{site.slug}</p></div><CustomerPortalStatusBadge dot tone={analyticsEnabled ? "success" : "warning"}>{analyticsEnabled ? "Available" : "Locked by plan"}</CustomerPortalStatusBadge></div>
        <div className="mt-auto border-t border-border px-4 py-3 sm:px-5"><Link className={buttonClassName({ variant: analyticsEnabled ? "primary" : "secondary", size: "sm" })} to={`/customer/websites/${encodeURIComponent(site.id)}/analytics`}>{analyticsEnabled ? "View analytics" : <><Lock aria-hidden="true" size={14}/>Open locked preview</>}{analyticsEnabled && <ArrowRight aria-hidden="true" size={14}/>}</Link></div>
      </li>)}</ul>
    </>}
  </div>;
}
