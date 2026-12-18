import { useMemo, useState } from "react";
import { Link } from "react-router";
import { CircleAlert, Plus, Search } from "lucide-react";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerWebsiteCard } from "@/features/customer/CustomerWebsiteCard";
import { useWebsitePublications } from "@/features/customer/useCustomerOverviewData";
import { CustomerFirstWebsitePrompt, CustomerPortalButton, CustomerPortalCard, CustomerPortalPageHeader, CustomerPortalSegmented, CustomerPortalState } from "@/components/CustomerPortalUI";
import { CustomerSelect } from "@/components/CustomerSelect";
import { buttonClassName } from "@/components/ui/button";
import { alertClassName } from "@/components/ui/alert";

function dateLabel(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }
type RoleFilter = "all" | "owner" | "shared";
const roleOptions = [{ value: "all", label: "All" }, { value: "owner", label: "Owner" }, { value: "shared", label: "Editor & Viewer" }] as const;

export function CustomerWebsitesPage() {
  const portal = useCustomerPortal();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<RoleFilter>("all");
  const [sort, setSort] = useState("recent");
  const dashboard = portal.dashboard;
  const publications = useWebsitePublications(dashboard?.websites);
  const websites = useMemo(() => (dashboard?.websites ?? []).filter((site) => {
    const matchesQuery = `${site.businessName ?? ""} ${site.slug}`.toLowerCase().includes(query.trim().toLowerCase());
    const matchesRole = role === "all" || (role === "owner" ? site.membershipRole === "owner" : site.membershipRole !== "owner");
    return matchesQuery && matchesRole;
  }).sort((a, b) => sort === "name" ? (a.businessName ?? a.slug).localeCompare(b.businessName ?? b.slug) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [dashboard?.websites, query, role, sort]);
  const createHref = dashboard?.onboardingComplete ? "/customer/onboarding?create=1" : "/customer/onboarding";
  const hasWebsites = (dashboard?.websites.length ?? 0) > 0;
  const manuallyDeactivated = dashboard?.customer.subscriptionState === "manually_deactivated";
  const trialWebsite = dashboard?.websites.find((site) => site.membershipRole === "owner" && site.access.account.status === "trial_active");
  const activeTrial = Boolean(trialWebsite);
  const trialExpiry = trialWebsite?.access.account.trialExpiresAt;
  const effectiveWebsiteAllowance = dashboard?.websiteUsage.limit === null ? "unlimited websites" : dashboard ? `${dashboard.websiteUsage.limit} websites` : "your current allowance";
  const hasQuery = query.trim().length > 0;
  const hasRoleFilter = role !== "all";

  if (portal.loading && !dashboard) return <CustomerPortalState kind="loading" title="Loading your websites"/>;
  if (!dashboard && portal.needsFirstWebsite) return <div className="space-y-5"><CustomerPortalPageHeader title="Websites"/><CustomerFirstWebsitePrompt loadError={portal.dashboardError} onRetry={portal.retry}/></div>;
  if (!dashboard) return <CustomerPortalState kind="error" title="Websites unavailable" actions={<CustomerPortalButton onClick={portal.retry} type="button" variant="outline">Try again</CustomerPortalButton>}>{portal.dashboardError ?? "Your websites could not be loaded."}</CustomerPortalState>;

  const owned = dashboard.websites.filter((site) => site.membershipRole === "owner").length;
  const editing = dashboard.websites.filter((site) => site.membershipRole === "editor").length;
  const viewing = dashboard.websites.filter((site) => site.membershipRole === "viewer").length;
  const countLine = [`${dashboard.websites.length} ${dashboard.websites.length === 1 ? "website" : "websites"}`, `${owned} owned`, editing ? `${editing} as Editor` : "", viewing ? `${viewing} as Viewer` : ""].filter(Boolean).join(" · ");
  const usageLine = `${dashboard.websiteUsage.used} of ${dashboard.websiteUsage.limit === null ? "unlimited" : dashboard.websiteUsage.limit} websites used`;
  const createLink = <Link className={buttonClassName()} to={createHref}><Plus aria-hidden="true" size={16}/>Create website</Link>;

  return <div className="space-y-5">
    <CustomerPortalPageHeader title="Websites" description="Websites you own or help edit." actions={hasWebsites && dashboard.websiteUsage.canCreate ? createLink : undefined}/>

    {manuallyDeactivated && <p className={alertClassName({ tone: "danger", className: "px-4 py-3" })}><strong>Assigned subscription: Unpaid draft.</strong> Paid Business Plus is manually deactivated, so its paid features are inactive. {activeTrial ? `Your separate ${dashboard.plan.name} trial is active${trialExpiry ? ` through ${dateLabel(trialExpiry)}` : ""}. It provides ${dashboard.plan.name} features and limits, and your effective website allowance is ${effectiveWebsiteAllowance}.` : `An active subscription or eligible trial is required to regain subscription access. Your effective website allowance is ${effectiveWebsiteAllowance}.`}</p>}

    {hasWebsites && !dashboard.websiteUsage.canCreate && <section aria-label="Website limit" className={alertClassName({ tone: "warning", className: "flex flex-wrap items-center justify-between gap-3 px-4 py-3.5" })}>
      <div className="flex min-w-0 items-start gap-2.5"><CircleAlert aria-hidden="true" className="mt-0.5 shrink-0" size={16}/><p className="min-w-0 text-sm leading-6 text-foreground">{manuallyDeactivated ? <><strong className="font-semibold">Your effective website allowance of {effectiveWebsiteAllowance} is fully used.</strong> To create another website, start an active subscription or upgrade your plan.</> : <><strong className="font-semibold">You have reached the website limit on your current plan.</strong> To create another website, upgrade your plan. Your existing websites are not affected.</>}</p></div>
      <Link className={buttonClassName({ variant: "secondary", size: "sm" })} to="/customer/subscription">Compare plans</Link>
    </section>}

    {hasWebsites ? <>
      <section aria-label="Website search and filters" className="flex min-w-0 flex-wrap items-center gap-2.5">
        <label className="flex min-h-10 w-full min-w-0 items-center gap-2 rounded-control border border-input bg-card px-3 text-sm text-muted-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring sm:w-72"><Search aria-hidden="true" size={16}/><input aria-label="Search websites" autoComplete="off" className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" onChange={(event) => setQuery(event.target.value)} placeholder="Search websites" type="search" value={query}/></label>
        <CustomerPortalSegmented label="Filter websites by your role" onChange={setRole} options={roleOptions} value={role}/>
        <div className="w-44"><CustomerSelect ariaLabel="Sort websites" onValueChange={setSort} options={[{ value: "recent", label: "Recently updated" }, { value: "name", label: "Name" }]} value={sort}/></div>
        <p className="w-full text-[13px] text-muted-foreground lg:ml-auto lg:w-auto lg:text-right">{countLine}<span className="block lg:inline"><span aria-hidden="true" className="max-lg:hidden"> · </span>{usageLine}</span></p>
      </section>

      {websites.length ? <div aria-label={`${websites.length} matching websites`} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{websites.map((website) => <CustomerWebsiteCard key={website.id} unpublishedChanges={publications[website.id]?.hasUnpublishedChanges} website={website}/>)}</div> : <CustomerPortalCard className="text-center">
        <h2 className="text-base font-semibold">{hasQuery && hasRoleFilter ? "No websites match your search and filter" : hasQuery ? "No websites match your search" : "No websites match this filter"}</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{hasQuery && hasRoleFilter ? "Try clearing the search or choosing All." : hasQuery ? "Check the name or address, or clear your search." : "Choose All to see every website."}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">{hasQuery && <CustomerPortalButton onClick={() => setQuery("")} type="button" variant="outline">Clear search</CustomerPortalButton>}{hasRoleFilter && <CustomerPortalButton onClick={() => setRole("all")} type="button" variant="ghost">Show all websites</CustomerPortalButton>}</div>
      </CustomerPortalCard>}
    </> : <CustomerPortalCard className="border-dashed text-center">
      <h2 className="text-lg font-semibold">{portal.needsFirstWebsite ? "Continue setting up your website" : "No websites yet"}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{portal.needsFirstWebsite ? "Complete guided setup to bring your business online." : "Create a website for your business, or accept an invitation to collaborate on an existing one."}</p>
      <div className="mt-4">{dashboard.websiteUsage.canCreate ? createLink : <Link className={buttonClassName({ variant: "secondary" })} to="/customer/subscription">View plans</Link>}</div>
    </CustomerPortalCard>}
  </div>;
}
