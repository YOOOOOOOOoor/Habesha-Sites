import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Image, Star } from "lucide-react";
import type { CustomerReview, CustomerWebsiteReview } from "@habesha/contracts";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { fetchCustomerReviews, fetchCustomerWebsiteReviews } from "@/features/customer/customerApi";
import { CustomerFirstWebsitePrompt, CustomerPortalPageHeader, CustomerPortalState } from "@/components/CustomerPortalUI";

type WebsiteReviewEntry = CustomerWebsiteReview & { websiteId: string; websiteName: string };

function ReviewStars({ rating }: { rating: number }) {
  return <span aria-label={`${rating} out of 5 stars`} className="inline-flex items-center gap-1 text-primary"><Star aria-hidden="true" className="fill-current" size={14} />{rating}<span className="text-muted-foreground">/ 5</span></span>;
}

function reviewTarget(review: CustomerWebsiteReview) {
  if (review.targetType === "product") return review.productName ?? "Product name unavailable";
  if (review.targetType === "menu_item") return `Menu item: ${review.targetName ?? "Name unavailable"}`;
  return "Not linked to a product";
}

function SavedTestimonialCard({ review }: { review: CustomerReview }) {
  return <article className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:flex-row sm:items-start sm:p-5">
    {review.photoUrl ? <img alt={`${review.customerName}'s testimonial photo`} className="size-20 shrink-0 rounded-xl border border-border object-cover" loading="lazy" src={review.photoUrl} /> : <span aria-label="No testimonial photo" className="grid size-20 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-muted text-muted-foreground"><Image aria-hidden="true" size={20} /></span>}
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{review.customerName}</h3><ReviewStars rating={review.rating} /></div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Review text is not stored for saved testimonials.</p>
      <p className="mt-2 inline-flex rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium text-secondary-foreground">Not linked to a product</p>
      <p className="mt-2 text-xs text-muted-foreground">{review.websites.length ? `Shown on ${review.websites.map((website) => website.businessName?.trim() || website.slug).join(", ")}` : "Not selected for a website"}</p>
    </div>
  </article>;
}

function WebsiteReviewCard({ entry }: { entry: WebsiteReviewEntry }) {
  const visibility = entry.visible ? "Visible on website" : entry.status === "rejected" ? "Rejected" : "Hidden";
  return <article className="min-w-0 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h3 className="font-semibold">{entry.displayName?.trim() || "Visitor"}</h3><p className="mt-1 text-xs text-muted-foreground">{entry.websiteName}</p></div>
      <ReviewStars rating={entry.rating} />
    </div>
    <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6">{entry.body}</p>
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="inline-flex max-w-full rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium text-secondary-foreground">{reviewTarget(entry)}</span>
      <span className={`inline-flex rounded-full border border-border px-2.5 py-1 text-xs font-medium ${entry.visible ? "bg-muted text-secondary-foreground" : "bg-secondary text-muted-foreground"}`}>{visibility}</span>
      <time className="text-xs text-muted-foreground" dateTime={entry.createdAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(entry.createdAt))}</time>
    </div>
  </article>;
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

  return <div className="mx-auto max-w-5xl space-y-6">
    <CustomerPortalPageHeader eyebrow="Workspace" title="Customer reviews" description="Visitor reviews and your saved testimonials are separate records. Review feedback by website and manage visibility where permitted."/>
    {needsFirstWebsite && <CustomerFirstWebsitePrompt loadError={!dashboard ? dashboardError : undefined} onRetry={retry}/>}
    {portalLoading ? <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground" role="status">Checking plan access…</p> : !dashboard && !needsFirstWebsite ? <CustomerPortalState kind="error" title="Review access could not be checked">{dashboardError ?? "Your website access could not be loaded."}<div><button className="mt-3 font-semibold text-primary underline" onClick={retry} type="button">Try again</button></div></CustomerPortalState> : entitlementsError ? <CustomerPortalState kind="error" title="Review access could not be checked">{entitlementsError}<div><button className="mt-3 font-semibold text-primary underline" onClick={retry} type="button">Try again</button></div></CustomerPortalState> : !enabled && !needsFirstWebsite ? <section className="rounded-2xl border border-border bg-muted p-6"><h2 className="text-lg font-semibold">Customer reviews are not included in your current plan</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Your existing review data is retained. Upgrade to view website reviews and saved testimonials.</p><Link className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/subscription">View plans</Link></section> : <>
      {error && <p className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted p-3 text-sm text-secondary-foreground" role="status">{error}<button className="min-h-9 rounded-lg border border-border px-3 font-semibold text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => setRefreshVersion((version) => version + 1)} type="button">Refresh reviews</button></p>}
      <div aria-label="Customer review sections" className="flex flex-wrap gap-2 border-b border-border" role="tablist" onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = tab === "visitor" ? "testimonials" : "visitor";
        setTab(next);
        document.getElementById(`reviews-tab-${next}`)?.focus();
      }}>
        <button aria-controls="visitor-reviews-panel" aria-selected={tab === "visitor"} className={`min-h-11 border-b-2 px-3 text-sm font-semibold ${tab === "visitor" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`} id="reviews-tab-visitor" onClick={() => setTab("visitor")} role="tab" tabIndex={tab === "visitor" ? 0 : -1} type="button">Visitor reviews <span className="ml-1 text-xs">{loading ? "…" : websiteReviews.length}</span></button>
        <button aria-controls="saved-testimonials-panel" aria-selected={tab === "testimonials"} className={`min-h-11 border-b-2 px-3 text-sm font-semibold ${tab === "testimonials" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`} id="reviews-tab-testimonials" onClick={() => setTab("testimonials")} role="tab" tabIndex={tab === "testimonials" ? 0 : -1} type="button">Saved testimonials <span className="ml-1 text-xs">{loading ? "…" : savedTestimonials.length}</span></button>
      </div>
      {tab === "visitor" ? <section aria-labelledby="reviews-tab-visitor" className="space-y-3" id="visitor-reviews-panel" role="tabpanel" tabIndex={0}>
        <p className="text-sm leading-6 text-muted-foreground">Visitor reviews are grouped with their website and existing product or menu-item association. Visibility changes are managed from each website.</p>
        {loading ? <CustomerPortalState kind="loading" title="Loading visitor reviews"/> : websiteReviews.length ? <div className="grid gap-3">{websiteReviews.map((entry) => <div className="space-y-2" key={`${entry.websiteId}-${entry.id}`}><WebsiteReviewCard entry={entry}/><Link className="inline-flex min-h-9 items-center text-sm font-semibold text-primary hover:underline" to={`/customer/websites/${encodeURIComponent(entry.websiteId)}/reviews`}>Manage reviews for {entry.websiteName}</Link></div>)}</div> : error ? <CustomerPortalState kind="error" title="Some visitor reviews could not be loaded">Retry to check all websites again.</CustomerPortalState> : <CustomerPortalState kind="empty" title="No visitor reviews yet">New customer-submitted feedback will appear here.</CustomerPortalState>}
      </section> : <section aria-labelledby="reviews-tab-testimonials" className="space-y-3" id="saved-testimonials-panel" role="tabpanel" tabIndex={0}>
        <p className="text-sm leading-6 text-muted-foreground">Saved testimonials can be selected in a website editor. Their records include a name, rating, optional photo, and website selections; they do not store review text or product links.</p>
        {loading ? <CustomerPortalState kind="loading" title="Loading saved testimonials"/> : savedTestimonials.length ? <div className="grid gap-3 sm:grid-cols-2">{savedTestimonials.map((review) => <SavedTestimonialCard key={review.id} review={review}/>)}</div> : error ? <CustomerPortalState kind="error" title="Saved testimonials could not be loaded">Retry to check this collection again.</CustomerPortalState> : <CustomerPortalState kind="empty" title="No saved testimonials"/>}
      </section>}
    </>}
  </div>;
}
