import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ArrowUpRight } from "lucide-react";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerFirstWebsitePrompt, CustomerPortalCard, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge, CustomerPortalTable } from "@/components/CustomerPortalUI";
import { fetchCustomerSubscription } from "@/features/customer/subscriptionApi";

export function CustomerTeamPage() {
  const portal = useCustomerPortal();
  const [teamCounts, setTeamCounts] = useState<Map<string, { members: number; pendingInvitations: number }>>(() => new Map());
  const [countsLoading, setCountsLoading] = useState(true);
  useEffect(() => {
    if (portal.loading || portal.needsFirstWebsite) return;
    let active = true;
    void fetchCustomerSubscription().then((summary) => {
      if (!active) return;
      setTeamCounts(new Map(summary.usage.perWebsite.map((site) => [site.websiteId, { members: site.teamMembers.members, pendingInvitations: site.teamMembers.pendingInvitations }])));
    }).catch(() => { if (active) setTeamCounts(new Map()); }).finally(() => { if (active) setCountsLoading(false); });
    return () => { active = false; };
  }, [portal.loading, portal.needsFirstWebsite]);
  if (portal.loading && !portal.dashboard) return <CustomerPortalState kind="loading" title="Loading your teams" />;
  if (portal.needsFirstWebsite) return <div className="space-y-5"><CustomerPortalPageHeader eyebrow="Workspace" title="Team & Invitations" description="Manage collaborators for websites you own."/><CustomerFirstWebsitePrompt loadError={portal.dashboardError} onRetry={portal.retry}/></div>;
  if (!portal.dashboard) return <CustomerPortalState kind="error" title="Teams unavailable">{portal.dashboardError ?? "Team websites could not be loaded."}<div><button className="mt-4 font-semibold text-primary underline" onClick={portal.retry} type="button">Try again</button></div></CustomerPortalState>;
  const sites = portal.dashboard.websites;
  const owned = sites.filter((site) => site.membershipRole === "owner");
  const collaborations = sites.filter((site) => site.membershipRole !== "owner").length;
  return <div className="space-y-6">
    <CustomerPortalPageHeader eyebrow="Workspace" title="Team & Invitations" description="Manage collaborators for websites you own." />
    {owned.length ? <><div className="hidden xl:block"><CustomerPortalTable caption="Websites with team management access">
      <thead><tr><th scope="col">Website</th><th scope="col">Your role</th><th scope="col">Members</th><th scope="col">Pending invitations</th><th scope="col">Actions</th></tr></thead>
      <tbody>{owned.map((site) => <tr key={site.id}>
        <td><span className="font-semibold text-foreground">{site.businessName?.trim() || site.slug}</span><span className="mt-1 block text-xs text-muted-foreground">/site/{site.slug}</span></td>
        <td><CustomerPortalStatusBadge tone="accent">Owner</CustomerPortalStatusBadge></td>
        <td>{countsLoading ? "Loading" : teamCounts.get(site.id)?.members ?? "—"}</td><td>{countsLoading ? "Loading" : teamCounts.get(site.id)?.pendingInvitations ?? "—"}</td>
        <td><Link className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground" to={`/customer/websites/${encodeURIComponent(site.id)}/team`}>Manage team <ArrowUpRight aria-hidden="true" size={14}/></Link></td>
      </tr>)}</tbody>
    </CustomerPortalTable></div><ul className="space-y-3 xl:hidden">{owned.map((site) => { const counts = teamCounts.get(site.id); return <li className="rounded-xl border border-border bg-card p-4" key={site.id}><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-semibold">{site.businessName?.trim() || site.slug}</p><p className="mt-1 break-all text-xs text-muted-foreground">/site/{site.slug}</p></div><CustomerPortalStatusBadge tone="accent">Owner</CustomerPortalStatusBadge></div><p className="mt-3 text-sm text-muted-foreground">{countsLoading ? "Loading team counts" : `${counts?.members ?? "—"} members · ${counts?.pendingInvitations ?? "—"} pending invitations`}</p><Link className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground" to={`/customer/websites/${encodeURIComponent(site.id)}/team`}>Manage team <ArrowUpRight aria-hidden="true" size={14}/></Link></li>; })}</ul></> : <CustomerPortalCard><h2 className="text-base font-semibold">Team management is owner-only</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">You can collaborate on websites where you’re an Editor or Viewer. Only the website Owner can manage its team.</p></CustomerPortalCard>}
    {collaborations > 0 && <p className="text-sm text-muted-foreground">You also collaborate on {collaborations} website{collaborations === 1 ? "" : "s"}; those teams are managed by their Owners.</p>}
    {!sites.length && <CustomerPortalState kind="empty" title="No website teams yet">Once you own or join a website, its team access will appear here.<div><Link className="mt-4 inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted" to="/customer/websites">View websites</Link></div></CustomerPortalState>}
  </div>;
}
