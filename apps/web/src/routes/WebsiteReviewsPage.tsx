import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { Eye, EyeOff, RefreshCw } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { notify } from "@/lib/notify";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerPortalAvatar, CustomerPortalButton, CustomerPortalCard, CustomerPortalPageHeader, CustomerPortalRating, CustomerPortalSegmented, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { CustomerSelect } from "@/components/CustomerSelect";
import { buttonClassName } from "@/components/ui/button";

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
    setBusy(id);
    try { await apiClient.patch(`/websites/${encodeURIComponent(websiteId)}/reviews/${encodeURIComponent(id)}`, { status: next }); setRefreshVersion((version) => version + 1); }
    catch (cause) { notify.failure(cause, "Review could not be updated.", { retry: () => void moderate(id, next) }); }
    finally { setBusy(undefined); }
  }

  const visibleReviews = useMemo(() => filterWebsiteReviews(reviews, status, rating), [reviews, status, rating]);
  if (portal.loading) return <CustomerPortalState kind="loading" title="Checking review access"/>;
  if (!ownerAccess) return <CustomerPortalState kind="error" title="Website Owner access required">Only the website Owner can manage reviews.<div><Link className={buttonClassName({ variant: "secondary", className: "mt-3" })} to="/customer/reviews">All reviews</Link></div></CustomerPortalState>;
  const shownOnSite = visibleReviews.filter((review) => review.status === "approved");
  const averageRating = shownOnSite.length ? shownOnSite.reduce((sum, review) => sum + review.rating, 0) / shownOnSite.length : 0;
  return <div className="space-y-5">
    <CustomerPortalPageHeader title={website?.businessName?.trim() || website?.slug || "Customer reviews"} description="Review visitor feedback and control whether each review is visible on this website." actions={<><Link className={buttonClassName({ variant: "secondary" })} to="/customer/reviews">All reviews</Link><Link className={buttonClassName({ variant: "secondary" })} to={`/customer/websites/${encodeURIComponent(websiteId)}/editor`}>Website editor</Link></>}/>
    {portal.entitlementsError ? <CustomerPortalState kind="error" title="Review access could not be confirmed">Your effective plan access could not be checked. Retry before opening review controls.<div><CustomerPortalButton className="mt-3" onClick={portal.retry} type="button" variant="outline">Check access again</CustomerPortalButton></div></CustomerPortalState> : !reviewsEnabled ? <CustomerPortalState kind="empty" title="Customer reviews are not included in your current plan">Existing reviews are retained. Upgrade to view and manage reviews for this website.<div><Link className={buttonClassName({ className: "mt-3" })} to="/customer/subscription">View plans</Link></div></CustomerPortalState> : <>
      {error && <CustomerPortalState kind="error" title="Reviews could not be loaded">{error}<div><CustomerPortalButton className="mt-3" onClick={() => setRefreshVersion((version) => version + 1)} type="button" variant="outline">Refresh reviews</CustomerPortalButton></div></CustomerPortalState>}
      <CustomerPortalCard padding="none">
        <section aria-label="Review filters" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
          <CustomerPortalSegmented label="Visibility" onChange={setStatus} options={reviewStatuses} value={status as (typeof reviewStatuses)[number]["value"]}/>
          <div className="w-40"><CustomerSelect ariaLabel="Rating" onValueChange={(value) => setRating(value === "all" ? null : Number(value))} options={[{ value: "all", label: "All ratings" }, ...[5, 4, 3, 2, 1].map((value) => ({ value: String(value), label: `${value} ${value === 1 ? "star" : "stars"}` }))]} value={rating === null ? "all" : String(rating)}/></div>
          <button aria-label="Refresh reviews" className={buttonClassName({ variant: "secondary", className: "w-9 px-0 pointer-coarse:w-11" })} disabled={loading} onClick={() => setRefreshVersion((version) => version + 1)} type="button"><RefreshCw aria-hidden="true" size={15}/></button>
          {!loading && shownOnSite.length > 0 && <p className="inline-flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground sm:ml-auto"><CustomerPortalRating rating={Number(averageRating.toFixed(1))}/><strong className="font-semibold tabular-nums text-foreground">{averageRating.toFixed(1)}</strong>average of {shownOnSite.length} visible {shownOnSite.length === 1 ? "review" : "reviews"}</p>}
        </section>
        {loading ? <CustomerPortalState className="m-4" kind="loading" title="Loading website reviews"/> : visibleReviews.length ? <>
          <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground sm:px-5" aria-live="polite">{visibleReviews.length} {visibleReviews.length === 1 ? "review" : "reviews"} shown</p>
          <ul className="divide-y divide-border">{visibleReviews.map((review) => { const name = review.displayName || "Visitor"; return <li className="flex min-w-0 flex-wrap items-start gap-3 px-4 py-3.5 sm:flex-nowrap sm:px-5" key={review.id}>
            <CustomerPortalAvatar name={name}/>
            <div className="min-w-0 flex-1 basis-[calc(100%-2.75rem)] sm:basis-auto">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="break-words text-sm font-semibold text-foreground">{name}</p><CustomerPortalRating rating={review.rating}/><span className="text-xs text-muted-foreground">{moderationReviewScope(review)} · <time dateTime={review.createdAt}>{date(review.createdAt)}</time></span></div>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-secondary-foreground">{review.body}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2 max-sm:ml-11"><CustomerPortalStatusBadge dot tone={review.status === "approved" ? "success" : review.status === "rejected" ? "error" : "neutral"}>{review.status === "approved" ? "Visible" : review.status === "rejected" ? "Rejected" : "Hidden"}</CustomerPortalStatusBadge>{review.status === "approved" ? <CustomerPortalButton className="min-h-8 px-3 text-[13px]" disabled={busy === review.id || Boolean(busy)} onClick={() => void moderate(review.id, "hidden")} type="button" variant="outline"><EyeOff aria-hidden="true" size={14}/>Hide review</CustomerPortalButton> : <CustomerPortalButton className="min-h-8 px-3 text-[13px]" disabled={busy === review.id || Boolean(busy)} onClick={() => void moderate(review.id, "approved")} type="button"><Eye aria-hidden="true" size={14}/>Make visible</CustomerPortalButton>}</div>
          </li>; })}</ul>
        </> : <CustomerPortalState className="m-4" kind="empty" title={status || rating !== null ? "No reviews match these filters" : "No customer reviews yet"}>{status || rating !== null ? "Change the visibility or rating filters to see more reviews." : "Visitor reviews submitted to this website will appear here."}</CustomerPortalState>}
      </CustomerPortalCard>
    </>}
  </div>;
}
