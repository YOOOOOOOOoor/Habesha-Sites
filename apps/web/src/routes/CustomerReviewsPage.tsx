import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Image } from "lucide-react";
import type { CustomerReview, CustomerWebsiteReview } from "@habesha/contracts";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { fetchCustomerReviews, fetchCustomerWebsiteReviews } from "@/features/customer/customerApi";
import { CustomerFirstWebsitePrompt, CustomerPortalAvatar, CustomerPortalCard, CustomerPortalPageHeader, CustomerPortalRating, CustomerPortalSegmented, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { CustomerSelect } from "@/components/CustomerSelect";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";

type WebsiteReviewEntry = CustomerWebsiteReview & { websiteId: string; websiteName: string };
type VisibilityFilter = "all" | "visible" | "hidden";
const reviewDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));

function reviewTarget(review: CustomerWebsiteReview) {
  if (review.targetType === "product") return review.productName ?? "Product name unavailable";
  if (review.targetType === "menu_item") return `Menu item: ${review.targetName ?? "Name unavailable"}`;
  return "Not linked to a product";
}

function SavedTestimonialRow({ review }: { review: CustomerReview }) {
  return <li className="flex min-w-0 items-start gap-3 px-4 py-3.5 sm:px-5">
    {review.photoUrl ? <img alt={`${review.customerName}'s testimonial photo`} className="size-10 shrink-0 rounded-full border border-border object-cover" loading="lazy" src={review.photoUrl} /> : <span aria-label="No testimonial photo" className="grid size-10 shrink-0 place-items-center rounded-full border border-dashed border-border bg-muted text-muted-foreground" role="img"><Image aria-hidden="true" size={15} /></span>}
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 className="text-sm font-semibold text-foreground">{review.customerName}</h3><CustomerPortalRating rating={review.rating} /></div>
      <p className="mt-1 text-[13px] text-muted-foreground">{review.websites.length ? `Shown on ${review.websites.map((website) => website.businessName?.trim() || website.slug).join(", ")}` : "Not selected for a website"}</p>
    </div>
  </li>;
}

function WebsiteReviewRow({ entry }: { entry: WebsiteReviewEntry }) {
  const visibility = entry.visible ? "Visible on website" : entry.status === "rejected" ? "Rejected" : "Hidden";
  const name = entry.displayName?.trim() || "Visitor";
  return <li className="flex min-w-0 flex-wrap items-start gap-3 px-4 py-3.5 sm:flex-nowrap sm:px-5">
    <CustomerPortalAvatar name={name}/>
    <div className="min-w-0 flex-1 basis-[calc(100%-2.75rem)] sm:basis-auto">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 className="text-sm font-semibold text-foreground">{name}</h3><CustomerPortalRating rating={entry.rating} /><span className="text-xs text-muted-foreground">{reviewTarget(entry)} · {entry.websiteName} · <time dateTime={entry.createdAt}>{reviewDate(entry.createdAt)}</time></span></div>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-secondary-foreground">{entry.body}</p>
    </div>
    <div className="flex shrink-0 items-center gap-2 max-sm:ml-11"><CustomerPortalStatusBadge dot tone={entry.visible ? "success" : entry.status === "rejected" ? "error" : "neutral"}>{visibility}</CustomerPortalStatusBadge><Link aria-label={`Manage reviews for ${entry.websiteName}`} className={buttonClassName({ variant: "ghost", size: "sm" })} to={`/customer/websites/${encodeURIComponent(entry.websiteId)}/reviews`}>Manage<ArrowRight aria-hidden="true" size={13}/></Link></div>
  </li>;
}

export function CustomerReviewsPage() {
  const { dashboard, dashboardError, retry, entitlements, entitlementsError, needsFirstWebsite, loading: portalLoading } = useCustomerPortal();
  const enabled = entitlements?.features.find((feature) => feature.key === "customer_reviews")?.value === true;
  const [websiteReviews, setWebsiteReviews] = useState<WebsiteReviewEntry[]>([]);
  const [savedTestimonials, setSavedTestimonials] = useState<CustomerReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [tab, setTab] = useState<"visitor" | "testimonials">("visitor");
  const [websiteFilter, setWebsiteFilter] = useState("all");
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>("all");
  const hasLoaded = useRef(false);
  const lastRefresh = useRef(0);

  useEffect(() => {
    if (portalLoading) return;
    if (!dashboard) {
      setWebsiteReviews([]);
      if (!needsFirstWebsite || !enabled) { setSavedTestimonials([]); setLoading(false); return; }
      let active = true;
      setError("");
      void fetchCustomerReviews().then((reviews) => { if (active) setSavedTestimonials(reviews); }).catch(() => { if (active) setError("Saved testimonials could not be loaded. Try refreshing the page."); }).finally(() => { if (active) { hasLoaded.current = true; setLoading(false); } });
      return () => { active = false; };
    }
    if (!enabled) { setWebsiteReviews([]); setSavedTestimonials([]); setLoading(false); return; }
    let active = true;
    const ownedWebsites = dashboard?.websites.filter((website) => website.membershipRole === "owner") ?? [];
    if (!hasLoaded.current) setLoading(true);
    setError("");
    void Promise.allSettled([
      fetchCustomerReviews(),
      ...ownedWebsites.map(async (website) => ({ website, reviews: await fetchCustomerWebsiteReviews(website.id) })),
    ]).then((results) => {
      if (!active) return;
      const [testimonialsResult, ...websiteResults] = results;
      setSavedTestimonials(testimonialsResult?.status === "fulfilled" ? testimonialsResult.value as CustomerReview[] : []);
      const loaded: WebsiteReviewEntry[] = [];
      let failedWebsites = 0;
      for (const result of websiteResults) {
        if (result.status === "rejected") { failedWebsites += 1; continue; }
        const { website, reviews } = result.value as { website: NonNullable<typeof dashboard>["websites"][number]; reviews: CustomerWebsiteReview[] };
        for (const review of reviews) loaded.push({ ...review, websiteId: website.id, websiteName: website.businessName?.trim() || website.slug });
      }
      loaded.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
      setWebsiteReviews(loaded);
      if (testimonialsResult?.status === "rejected" || failedWebsites > 0) setError("Some reviews could not be loaded. Try refreshing the page.");
      hasLoaded.current = true;
      setLoading(false);
    });
    return () => { active = false; };
  }, [dashboard, enabled, needsFirstWebsite, portalLoading, refreshVersion]);

  useEffect(() => {
    if (portalLoading || !enabled) return;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastRefresh.current < 5_000) return;
      lastRefresh.current = Date.now();
      setRefreshVersion((version) => version + 1);
    };
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [enabled, portalLoading]);

  const ownedSites = dashboard?.websites.filter((website) => website.membershipRole === "owner") ?? [];
  const siteReviews = websiteFilter === "all" ? websiteReviews : websiteReviews.filter((entry) => entry.websiteId === websiteFilter);
  const visibleReviews = siteReviews.filter((entry) => entry.visible);
  const shownReviews = visibilityFilter === "all" ? siteReviews : visibilityFilter === "visible" ? visibleReviews : siteReviews.filter((entry) => !entry.visible);
  const averageRating = visibleReviews.length ? visibleReviews.reduce((sum, entry) => sum + entry.rating, 0) / visibleReviews.length : 0;
  const tabClass = (active: boolean) => `inline-flex min-h-11 items-center gap-2 px-1 text-sm font-semibold transition-colors ${active ? "text-foreground shadow-[inset_0_-2px_0_var(--foreground)]" : "text-muted-foreground hover:text-foreground"}`;
  const countChip = (count: number) => <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-secondary-foreground">{loading ? "…" : count}</span>;
  const showWebsiteFilter = enabled && ownedSites.length > 1;

  return <div className="space-y-5">
    <CustomerPortalPageHeader title="Customer reviews" description="Visitor reviews and your saved testimonials are separate records. Read feedback across your websites; visibility is managed on each website." actions={showWebsiteFilter ? <CustomerSelect ariaLabel="Filter reviews by website" className="w-full min-w-0 sm:w-56" onValueChange={setWebsiteFilter} options={[{ value: "all", label: "All websites" }, ...ownedSites.map((website) => ({ value: website.id, label: website.businessName?.trim() || website.slug }))]} value={websiteFilter}/> : undefined}/>
    {needsFirstWebsite && <CustomerFirstWebsitePrompt loadError={!dashboard ? dashboardError : undefined} onRetry={retry}/>}
    {portalLoading ? <p className={cardClassName({ className: "text-sm text-muted-foreground" })} role="status">Checking plan access…</p> : !dashboard && !needsFirstWebsite ? <CustomerPortalState kind="error" title="Review access could not be checked">{dashboardError ?? "Your website access could not be loaded."}<div><button className={buttonClassName({ variant: "secondary", className: "mt-3" })} onClick={retry} type="button">Try again</button></div></CustomerPortalState> : entitlementsError ? <CustomerPortalState kind="error" title="Review access could not be checked">{entitlementsError}<div><button className={buttonClassName({ variant: "secondary", className: "mt-3" })} onClick={retry} type="button">Try again</button></div></CustomerPortalState> : !enabled && !needsFirstWebsite ? <CustomerPortalCard><h2 className="text-[15px] font-semibold text-foreground">Customer reviews are not included in your current plan</h2><p className="mt-1.5 text-sm leading-6 text-muted-foreground">Your existing review data is retained. Upgrade to view website reviews and saved testimonials.</p><Link className={buttonClassName({ className: "mt-4" })} to="/customer/subscription">View plans</Link></CustomerPortalCard> : <>
      {error && <p className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warning/30 bg-warning-soft p-3 text-sm text-foreground" role="status">{error}<button className={buttonClassName({ variant: "secondary", size: "sm" })} onClick={() => setRefreshVersion((version) => version + 1)} type="button">Refresh reviews</button></p>}
      <div aria-label="Customer review sections" className="flex flex-wrap gap-5 border-b border-border" role="tablist" onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = tab === "visitor" ? "testimonials" : "visitor";
        setTab(next);
        document.getElementById(`reviews-tab-${next}`)?.focus();
      }}>
        <button aria-controls="visitor-reviews-panel" aria-selected={tab === "visitor"} className={tabClass(tab === "visitor")} id="reviews-tab-visitor" onClick={() => setTab("visitor")} role="tab" tabIndex={tab === "visitor" ? 0 : -1} type="button">Visitor reviews {countChip(siteReviews.length)}</button>
        <button aria-controls="saved-testimonials-panel" aria-selected={tab === "testimonials"} className={tabClass(tab === "testimonials")} id="reviews-tab-testimonials" onClick={() => setTab("testimonials")} role="tab" tabIndex={tab === "testimonials" ? 0 : -1} type="button">Saved testimonials {countChip(savedTestimonials.length)}</button>
      </div>
      {tab === "visitor" ? <section aria-labelledby="reviews-tab-visitor" className="space-y-3" id="visitor-reviews-panel" role="tabpanel" tabIndex={0}>
        <p className="text-[13px] leading-5 text-muted-foreground">Visitor reviews are grouped with their website and existing product or menu-item association. Visibility changes are managed from each website.</p>
        <CustomerPortalCard padding="none">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
            <CustomerPortalSegmented label="Filter reviews by visibility" onChange={setVisibilityFilter} options={[{ value: "all", label: `All ${siteReviews.length}` }, { value: "visible", label: `Visible ${visibleReviews.length}` }, { value: "hidden", label: `Hidden ${siteReviews.length - visibleReviews.length}` }]} value={visibilityFilter}/>
            {visibleReviews.length > 0 && <p className="inline-flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground"><CustomerPortalRating rating={Number(averageRating.toFixed(1))}/><strong className="font-semibold tabular-nums text-foreground">{averageRating.toFixed(1)}</strong>average from {visibleReviews.length} visible {visibleReviews.length === 1 ? "review" : "reviews"}</p>}
          </div>
          {loading ? <CustomerPortalState className="m-4" kind="loading" title="Loading visitor reviews"/> : shownReviews.length ? <ul className="divide-y divide-border">{shownReviews.map((entry) => <WebsiteReviewRow entry={entry} key={`${entry.websiteId}-${entry.id}`}/>)}</ul> : error && !websiteReviews.length ? <CustomerPortalState className="m-4" kind="error" title="Some visitor reviews could not be loaded">Retry to check all websites again.</CustomerPortalState> : siteReviews.length ? <CustomerPortalState className="m-4" kind="empty" title="No reviews match this filter">Choose another visibility filter to see more reviews.</CustomerPortalState> : <CustomerPortalState className="m-4" kind="empty" title="No visitor reviews yet">New customer-submitted feedback will appear here.</CustomerPortalState>}
        </CustomerPortalCard>
      </section> : <section aria-labelledby="reviews-tab-testimonials" className="space-y-3" id="saved-testimonials-panel" role="tabpanel" tabIndex={0}>
        <p className="text-[13px] leading-5 text-muted-foreground">Saved testimonials can be selected in a website editor. Their records include a name, rating, optional photo, and website selections; they do not store review text or product links.</p>
        <CustomerPortalCard padding="none">
          {loading ? <CustomerPortalState className="m-4" kind="loading" title="Loading saved testimonials"/> : savedTestimonials.length ? <ul className="divide-y divide-border">{savedTestimonials.map((review) => <SavedTestimonialRow key={review.id} review={review}/>)}</ul> : error ? <CustomerPortalState className="m-4" kind="error" title="Saved testimonials could not be loaded">Retry to check this collection again.</CustomerPortalState> : <CustomerPortalState className="m-4" kind="empty" title="No saved testimonials"/>}
        </CustomerPortalCard>
      </section>}
    </>}
  </div>;
}
