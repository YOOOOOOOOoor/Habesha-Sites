import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { Eye, EyeOff, RefreshCw, Star } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerPortalButton, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";

export interface ModerationReview {
  id: string;
  targetType: "product" | "menu_item" | "website";
  targetId: string | null;
  targetName: string | null;
  productId: string | null;
  productName: string | null;
  productSlug: string | null;
  rating: number;
  displayName: string | null;
  body: string;
  status: string;
  createdAt: string;
}

export function filterWebsiteReviews(reviews: ModerationReview[], status: string, rating: number | null): ModerationReview[] {
  return reviews.filter((review) => (status === "" || review.status === status) && (rating === null || review.rating === rating));
}
export function moderationReviewScope(review: ModerationReview): string {
  if (review.targetType === "product") return `Product: ${review.targetName ?? review.productName ?? "Catalog product"}`;
  if (review.targetType === "menu_item") return `Menu item: ${review.targetName ?? "Menu item"}`;
  return "General website review";
}

const reviewStatuses = [{ value: "", label: "All reviews" }, { value: "approved", label: "Visible" }, { value: "hidden", label: "Hidden" }] as const;
function date(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }

export function WebsiteReviewsPage() {
  const { websiteId = "" } = useParams();
  const portal = useCustomerPortal();
  const website = portal.dashboard?.websites.find((site) => site.id === websiteId);
  const ownerAccess = website?.membershipRole === "owner";
  const reviewsEnabled = portal.entitlements?.features.find((feature) => feature.key === "customer_reviews")?.value === true;
  const [status, setStatus] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [reviews, setReviews] = useState<ModerationReview[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string>();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const lastRefresh = useRef(0);

  useEffect(() => {
    if (portal.loading) return;
    if (!ownerAccess || !reviewsEnabled) { setReviews([]); setLoading(false); return; }
    let active = true;
    setLoading(true); setError("");
    void apiClient.get(`/websites/${encodeURIComponent(websiteId)}/reviews`, { params: { status: status || undefined } })
      .then((response) => { if (active) setReviews(response.data.data.reviews as ModerationReview[]); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Reviews could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [websiteId, status, portal.loading, ownerAccess, reviewsEnabled, refreshVersion]);

  useEffect(() => {
    if (portal.loading || !ownerAccess || !reviewsEnabled) return;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastRefresh.current < 5000) return;
      lastRefresh.current = Date.now(); setRefreshVersion((version) => version + 1);
    };
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [portal.loading, ownerAccess, reviewsEnabled]);

  async function moderate(id: string, next: "approved" | "hidden") {
    setBusy(id); setError("");
    try { await apiClient.patch(`/websites/${encodeURIComponent(websiteId)}/reviews/${encodeURIComponent(id)}`, { status: next }); setRefreshVersion((version) => version + 1); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Review could not be updated."); }
    finally { setBusy(undefined); }
  }

  const visibleReviews = useMemo(() => filterWebsiteReviews(reviews, status, rating), [reviews, status, rating]);
  if (portal.loading) return <CustomerPortalState kind="loading" title="Checking review access"/>;
  if (!ownerAccess) return <CustomerPortalState kind="error" title="Website Owner access required">Only the website Owner can manage reviews.<div><Link className="mt-3 inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground" to="/customer/reviews">All reviews</Link></div></CustomerPortalState>;
  return <div className="space-y-6">
    <CustomerPortalPageHeader eyebrow="Website management" title={website?.businessName?.trim() || website?.slug || "Customer reviews"} description="Review visitor feedback and control whether each review is visible on this website." actions={<Link className="inline-flex min-h-10 items-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted" to={`/customer/websites/${encodeURIComponent(websiteId)}/editor`}>Website editor</Link>}/>
    {portal.entitlementsError ? <CustomerPortalState kind="error" title="Review access could not be confirmed">Your effective plan access could not be checked. Retry before opening review controls.<div><CustomerPortalButton className="mt-3" onClick={portal.retry} type="button" variant="outline">Check access again</CustomerPortalButton></div></CustomerPortalState> : !reviewsEnabled ? <CustomerPortalState kind="empty" title="Customer reviews are not included in your current plan">Existing reviews are retained. Upgrade to view and manage reviews for this website.<div><Link className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground" to="/customer/subscription">View plans</Link></div></CustomerPortalState> : <>
      {error && <CustomerPortalState kind="error" title="Review update or loading failed">{error}<div><CustomerPortalButton className="mt-3" onClick={() => setRefreshVersion((version) => version + 1)} type="button" variant="outline">Refresh reviews</CustomerPortalButton></div></CustomerPortalState>}
      <section aria-label="Review filters" className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"><label className="grid gap-1.5 text-xs font-semibold text-secondary-foreground" htmlFor="review-status-filter">Visibility<select className="min-h-10 rounded-lg border border-border bg-card px-3 text-sm text-foreground" id="review-status-filter" value={status} onChange={(event) => setStatus(event.target.value)}>{reviewStatuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label><label className="grid gap-1.5 text-xs font-semibold text-secondary-foreground" htmlFor="review-rating-filter">Rating<select className="min-h-10 rounded-lg border border-border bg-card px-3 text-sm text-foreground" id="review-rating-filter" value={rating ?? ""} onChange={(event) => setRating(event.target.value ? Number(event.target.value) : null)}><option value="">All ratings</option>{[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} {value === 1 ? "star" : "stars"}</option>)}</select></label><CustomerPortalButton disabled={loading} onClick={() => setRefreshVersion((version) => version + 1)} type="button" variant="outline"><RefreshCw aria-hidden="true" size={15}/>Refresh</CustomerPortalButton></section>
      {loading ? <CustomerPortalState kind="loading" title="Loading website reviews"/> : visibleReviews.length ? <><p className="text-sm text-muted-foreground" aria-live="polite">{visibleReviews.length} {visibleReviews.length === 1 ? "review" : "reviews"} shown</p><ul className="space-y-3">{visibleReviews.map((review) => <li className="rounded-xl border border-border bg-card p-4 sm:p-5" key={review.id}><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-semibold">{review.displayName || "Visitor"}</p><p className="mt-1 text-sm text-muted-foreground">{moderationReviewScope(review)}</p></div><span aria-label={`${review.rating} out of 5 stars`} className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><Star aria-hidden="true" className="fill-current" size={15}/>{review.rating}/5</span></div><p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6">{review.body}</p><div className="mt-4 flex flex-wrap items-center gap-2"><CustomerPortalStatusBadge tone={review.status === "approved" ? "success" : review.status === "rejected" ? "error" : "neutral"}>{review.status === "approved" ? "Visible" : review.status === "rejected" ? "Rejected" : "Hidden"}</CustomerPortalStatusBadge><time className="text-xs text-muted-foreground" dateTime={review.createdAt}>{date(review.createdAt)}</time></div><div className="mt-4 flex flex-wrap gap-2">{review.status === "approved" ? <CustomerPortalButton disabled={busy === review.id || Boolean(busy)} onClick={() => void moderate(review.id, "hidden")} type="button" variant="outline"><EyeOff aria-hidden="true" size={15}/>Hide review</CustomerPortalButton> : <CustomerPortalButton disabled={busy === review.id || Boolean(busy)} onClick={() => void moderate(review.id, "approved")} type="button"><Eye aria-hidden="true" size={15}/>Make visible</CustomerPortalButton>}</div></li>)}</ul></> : <CustomerPortalState kind="empty" title={status || rating !== null ? "No reviews match these filters" : "No customer reviews yet"}>{status || rating !== null ? "Change the visibility or rating filters to see more reviews." : "Visitor reviews submitted to this website will appear here."}</CustomerPortalState>}
    </>}
  </div>;
}
