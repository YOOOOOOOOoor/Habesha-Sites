import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Globe2, UserPlus } from "lucide-react";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerFirstWebsitePrompt, CustomerPortalCard, CustomerPortalCardHead, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { buttonClassName } from "@/components/ui/button";
import { fetchCustomerSubscription } from "@/features/customer/subscriptionApi";

type TeamCounts = { members: number; pendingInvitations: number; used: number; limit: number | null };
const roleLabel = (role: string) => `${role[0]?.toUpperCase() ?? ""}${role.slice(1)}`;

export function CustomerTeamPage() {
  const portal = useCustomerPortal();
  const [teamCounts, setTeamCounts] = useState<Map<string, TeamCounts>>(() => new Map());
  const [countsLoading, setCountsLoading] = useState(true);
  useEffect(() => {
    if (portal.loading || portal.needsFirstWebsite) return;
    let active = true;
    void fetchCustomerSubscription().then((summary) => {
      if (!active) return;
      setTeamCounts(new Map(summary.usage.perWebsite.map((site) => [site.websiteId, { members: site.teamMembers.members, pendingInvitations: site.teamMembers.pendingInvitations, used: site.teamMembers.used, limit: site.teamMembers.limit }])));
    }).catch(() => { if (active) setTeamCounts(new Map()); }).finally(() => { if (active) setCountsLoading(false); });
    return () => { active = false; };
  }, [portal.loading, portal.needsFirstWebsite]);
  if (portal.loading && !portal.dashboard) return <CustomerPortalState kind="loading" title="Loading your teams" />;
  if (portal.needsFirstWebsite) return <div className="space-y-5"><CustomerPortalPageHeader title="Team & Invitations" description="Manage collaborators for websites you own."/><CustomerFirstWebsitePrompt loadError={portal.dashboardError} onRetry={portal.retry}/></div>;
  if (!portal.dashboard) return <CustomerPortalState kind="error" title="Teams unavailable">{portal.dashboardError ?? "Team websites could not be loaded."}<div><button className={buttonClassName({ variant: "secondary", className: "mt-4" })} onClick={portal.retry} type="button">Try again</button></div></CustomerPortalState>;
  const sites = portal.dashboard.websites;
  const owned = sites.filter((site) => site.membershipRole === "owner");
  const collaborations = sites.filter((site) => site.membershipRole !== "owner");
  return <div className="space-y-5">
    <CustomerPortalPageHeader title="Team & Invitations" description="Invite people to help with websites you own. Each website has its own team, managed by its Owner." />
    {owned.length ? <ul aria-label="Websites with team management access" className="grid gap-4 lg:grid-cols-2">{owned.map((site) => {
      const counts = teamCounts.get(site.id);
      const name = site.businessName?.trim() || site.slug;
      const value = (count: number | undefined) => countsLoading ? "Loading" : count ?? "—";
      return <li key={site.id}><CustomerPortalCard className="flex h-full flex-col" padding="none">
        <CustomerPortalCardHead as="h2" title={<span className="flex min-w-0 items-center gap-2"><span className="break-words">{name}</span><CustomerPortalStatusBadge tone="accent">Owner</CustomerPortalStatusBadge></span>} description={`/site/${site.slug}`}/>
        <dl className="grid grid-cols-3 gap-px bg-border">
          <div className="bg-card px-4 py-3 sm:px-5"><dt className="text-[13px] text-muted-foreground">Members</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{value(counts?.members)}</dd></div>
          <div className="bg-card px-4 py-3 sm:px-5"><dt className="text-[13px] text-muted-foreground">Pending invitations</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{value(counts?.pendingInvitations)}</dd></div>
          <div className="bg-card px-4 py-3 sm:px-5"><dt className="text-[13px] text-muted-foreground">Seats used</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{countsLoading ? "Loading" : counts ? `${counts.used} of ${counts.limit ?? "unlimited"}` : "—"}</dd></div>
        </dl>
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 sm:px-5"><Link aria-label={`Manage team for ${name}`} className={buttonClassName({ size: "sm" })} to={`/customer/websites/${encodeURIComponent(site.id)}/team`}><UserPlus aria-hidden="true" size={14}/>Manage team<ArrowRight aria-hidden="true" size={14}/></Link><span className="text-xs text-muted-foreground">Invite members, change roles, and share invitation links.</span></div>
      </CustomerPortalCard></li>;
    })}</ul> : sites.length > 0 && <CustomerPortalCard><h2 className="text-[15px] font-semibold text-foreground">Team management is owner-only</h2><p className="mt-1.5 text-sm leading-6 text-muted-foreground">You can collaborate on websites where you’re an Editor or Viewer. Only the website Owner can manage its team.</p></CustomerPortalCard>}
    {collaborations.length > 0 && <CustomerPortalCard padding="none">
      <CustomerPortalCardHead title="Websites you help with" description={`You also collaborate on ${collaborations.length} website${collaborations.length === 1 ? "" : "s"}; those teams are managed by their Owners.`}/>
      <ul className="divide-y divide-border">{collaborations.map((site) => <li className="flex min-w-0 items-center gap-3 px-4 py-3 sm:px-5" key={site.id}><span className="grid size-8 shrink-0 place-items-center rounded-control border border-border bg-muted text-muted-foreground"><Globe2 aria-hidden="true" size={15}/></span><div className="min-w-0 flex-1"><p className="break-words text-sm font-medium text-foreground">{site.businessName?.trim() || site.slug}</p><p className="break-all text-xs text-muted-foreground">/site/{site.slug}</p></div><CustomerPortalStatusBadge>{roleLabel(site.membershipRole)}</CustomerPortalStatusBadge></li>)}</ul>
    </CustomerPortalCard>}
    {!sites.length && <CustomerPortalState kind="empty" title="No website teams yet">Once you own or join a website, its team access will appear here.<div><Link className={buttonClassName({ variant: "secondary", className: "mt-4" })} to="/customer/websites">View websites</Link></div></CustomerPortalState>}
  </div>;
}
