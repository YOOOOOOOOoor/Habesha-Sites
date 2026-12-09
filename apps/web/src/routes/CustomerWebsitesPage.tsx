import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Plus, Search } from "lucide-react";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerWebsiteCard } from "@/features/customer/CustomerWebsiteCard";
import { CustomerFirstWebsitePrompt, CustomerPortalButton, CustomerPortalCard, CustomerPortalPageHeader, CustomerPortalState } from "@/components/CustomerPortalUI";
import { CustomerSelect } from "@/components/CustomerSelect";

function dateLabel(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }

export function CustomerWebsitesPage() {
  const portal = useCustomerPortal();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("recent");
  const dashboard = portal.dashboard;
  const websites = useMemo(() => (dashboard?.websites ?? []).filter((site) => {
    const matchesQuery = `${site.businessName ?? ""} ${site.slug}`.toLowerCase().includes(query.trim().toLowerCase());
    const lifecycle = site.lifecycleState === "active" ? site.published ? "published" : "draft" : site.lifecycleState;
    return matchesQuery && (status === "all" || lifecycle === status);
  }).sort((a, b) => sort === "name" ? (a.businessName ?? a.slug).localeCompare(b.businessName ?? b.slug) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [dashboard?.websites, query, sort, status]);
  const createHref = dashboard?.onboardingComplete ? "/customer/onboarding?create=1" : "/customer/onboarding";
  const hasWebsites = (dashboard?.websites.length ?? 0) > 0;
  const manuallyDeactivated = dashboard?.customer.subscriptionState === "manually_deactivated";
  const trialWebsite = dashboard?.websites.find((site) => site.membershipRole === "owner" && site.access.account.status === "trial_active");
  const activeTrial = Boolean(trialWebsite);
  const trialExpiry = trialWebsite?.access.account.trialExpiresAt;
  const effectiveWebsiteAllowance = dashboard?.websiteUsage.limit === null ? "unlimited websites" : dashboard ? `${dashboard.websiteUsage.limit} websites` : "your current allowance";
  const hasQuery = query.trim().length > 0;
  const hasStatusFilter = status !== "all";

  if (portal.loading && !dashboard) return <CustomerPortalState kind="loading" title="Loading your websites"/>;
  if (!dashboard && portal.needsFirstWebsite) return <div className="space-y-5"><CustomerPortalPageHeader title="Websites"/><CustomerFirstWebsitePrompt loadError={portal.dashboardError} onRetry={portal.retry}/></div>;
  if (!dashboard) return <CustomerPortalState kind="error" title="Websites unavailable" actions={<CustomerPortalButton onClick={portal.retry} type="button" variant="outline">Try again</CustomerPortalButton>}>{portal.dashboardError ?? "Your websites could not be loaded."}</CustomerPortalState>;

  return <div className="space-y-5">
    <CustomerPortalPageHeader title="Websites" actions={hasWebsites && dashboard.websiteUsage.canCreate ? <Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={createHref}><Plus aria-hidden="true" size={16}/>Create website</Link> : undefined}/>

    {manuallyDeactivated && <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-950 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100"><strong>Assigned subscription: Unpaid draft.</strong> Paid Business Plus is manually deactivated, so its paid entitlements are inactive. {activeTrial ? `Your separate ${dashboard.plan.name} trial is active${trialExpiry ? ` through ${dateLabel(trialExpiry)}` : ""}. It provides ${dashboard.plan.name} features and limits, and your effective website allowance is ${effectiveWebsiteAllowance}.` : `An active subscription or eligible trial is required to regain subscription access. Your effective website allowance is ${effectiveWebsiteAllowance}.`}</p>}

    {hasWebsites ? <>
      <CustomerPortalCard aria-label="Website search and filters" className="space-y-4 p-4 sm:p-5">
        <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(220px,360px)] sm:items-center">
          <p className="text-sm font-medium text-secondary-foreground">{dashboard.websiteUsage.used} of {dashboard.websiteUsage.limit === null ? "unlimited" : dashboard.websiteUsage.limit} websites used</p>
          <label className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-input bg-background px-3 text-sm text-muted-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring"><Search aria-hidden="true" size={16}/><input aria-label="Search websites" autoComplete="off" className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" onChange={(event) => setQuery(event.target.value)} placeholder="Search name or address" type="search" value={query}/></label>
        </div>
        <div className="grid min-w-0 gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5 text-xs font-medium text-secondary-foreground">Publication status<CustomerSelect ariaLabel="Filter websites by status" onValueChange={setStatus} options={[{ value: "all", label: "All statuses" }, { value: "draft", label: "Draft" }, { value: "published", label: "Published" }, { value: "suspended", label: "Suspended" }, { value: "expired", label: "Expired" }]} value={status}/></label>
          <label className="grid min-w-0 gap-1.5 text-xs font-medium text-secondary-foreground sm:justify-self-end sm:w-full">Sort by<CustomerSelect ariaLabel="Sort websites" onValueChange={setSort} options={[{ value: "recent", label: "Recently updated" }, { value: "name", label: "Name" }]} value={sort}/></label>
        </div>
      </CustomerPortalCard>

      {!dashboard.websiteUsage.canCreate && <p className="rounded-xl border border-border bg-muted p-4 text-sm text-secondary-foreground">{manuallyDeactivated ? `Your effective website allowance of ${effectiveWebsiteAllowance} is fully used.` : "You’ve reached your website limit."} <Link className="font-semibold text-primary underline" to="/customer/subscription">Review Plans &amp; Billing to compare your options.</Link></p>}

      {websites.length ? <div aria-label={`${websites.length} matching websites`} className="grid auto-rows-fr gap-4 lg:grid-cols-2">{websites.map((website) => <CustomerWebsiteCard key={website.id} website={website}/>)}</div> : <CustomerPortalCard className="text-center">
        <h2 className="text-base font-semibold">{hasQuery && hasStatusFilter ? "No websites match your search and status filter" : hasQuery ? "No websites match your search" : "No websites match this status"}</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{hasQuery && hasStatusFilter ? "Try clearing the search or choosing another publication status." : hasQuery ? "Check the name or address, or clear your search." : "Choose another publication status to see more websites."}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">{hasQuery && <CustomerPortalButton onClick={() => setQuery("")} type="button" variant="outline">Clear search</CustomerPortalButton>}{hasStatusFilter && <CustomerPortalButton onClick={() => setStatus("all")} type="button" variant="ghost">Clear status filter</CustomerPortalButton>}</div>
      </CustomerPortalCard>}
    </> : <CustomerPortalCard className="border-dashed p-6 text-center sm:p-8">
      <h2 className="text-lg font-semibold">{portal.needsFirstWebsite ? "Continue setting up your website" : "No websites yet"}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{portal.needsFirstWebsite ? "Complete guided setup to bring your business online." : "Create a website for your business, or accept an invitation to collaborate on an existing one."}</p>
      {dashboard.websiteUsage.canCreate ? <Link className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to={createHref}><Plus aria-hidden="true" size={16}/>Create website</Link> : <Link className="mt-4 inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted" to="/customer/subscription">View plans</Link>}
    </CustomerPortalCard>}
  </div>;
}
