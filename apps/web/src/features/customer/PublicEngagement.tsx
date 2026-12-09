import { useEffect, useState, type FormEvent } from "react";
import { apiClient } from "@/lib/apiClient";

interface Review { id: string; rating: number; displayName: string | null; body: string; createdAt: string; }
interface ReviewsData { enabled: boolean; reviews: Review[]; averageRating: number; total: number; }
export type PublicReviewTarget = { productId: string } | { menuCategoryId: string; menuItemId: string };
export type PublicReviewSubmission = { rating: number; displayName?: string; body: string } & PublicReviewTarget;

export function publicReviewSubmission(input: { rating: number; displayName: string; body: string }, scope: PublicReviewTarget): PublicReviewSubmission {
  return { rating: input.rating, ...(input.displayName.trim() ? { displayName: input.displayName.trim() } : {}), body: input.body.trim(), ...scope };
}

export function PublicReviewsDisplay({ data }: { data: ReviewsData }) {
  return <>
    {data.total > 0 && <p className="public-review-summary"><strong>{data.averageRating.toFixed(1)}</strong> out of 5 <span aria-hidden="true">·</span> {data.total} {data.total === 1 ? "review" : "reviews"}</p>}
    {data.reviews.map((review) => <article className="public-review-card" key={review.id}>
      <div className="public-review-card-heading"><strong className="public-review-stars" aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</strong>
        <time dateTime={review.createdAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(review.createdAt))}</time></div>
      <p className="public-review-body">{review.body}</p><span className="public-review-name">{review.displayName?.trim() || "Visitor"}</span>
    </article>)}
    {data.reviews.length === 0 && <div className="public-review-empty"><p>No reviews yet. Be the first to leave a review!</p></div>}
  </>;
}

export function PublicReviewsPreview(_props: { businessName: string }) {
  return <section className="public-review-panel public-review-preview" aria-label="Review section preview">
    <div className="public-review-heading"><h2>Customer Reviews</h2><button className="public-review-add" type="button" onClick={(event) => event.preventDefault()}>Add a Review</button></div>
    <div className="public-review-empty"><p>No reviews yet. Be the first to leave a review!</p></div>
  </section>;
}

export function PublicReviewForm({ onSubmit, submitting = false, error = "" }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; submitting?: boolean; error?: string }) {
  return <form id="public-review-form" onSubmit={onSubmit} className="public-review-form">
    <div><h3>Share your experience</h3><p>Your review will appear here as soon as it is submitted.</p></div>
    <label htmlFor="public-review-name">Your name <span>(optional)</span></label><input id="public-review-name" name="displayName" autoComplete="name" maxLength={80} placeholder="How should we address you?" />
    <label htmlFor="public-review-rating">Your rating</label>
    <select id="public-review-rating" name="rating" defaultValue="5" required>{[5, 4, 3, 2, 1].map((value) => <option value={value} key={value}>{value} out of 5 stars</option>)}</select>
    <label htmlFor="public-review-body">Your review</label>
    <textarea id="public-review-body" name="body" required minLength={10} maxLength={3000} placeholder="Tell us what you enjoyed (10–3,000 characters)." />
    <button className="public-review-submit" type="submit" disabled={submitting}>{submitting ? "Submitting…" : "Submit review"}</button>
    {error && <p className="public-review-alert" role="alert">{error}</p>}
  </form>;
}

async function fetchReviews(slug: string, scope: PublicReviewTarget): Promise<ReviewsData> {
  const params = scope;
  const response = await apiClient.get(`/public/websites/${encodeURIComponent(slug)}/reviews`, { params });
  return response.data.data as ReviewsData;
}

export function PublicEngagement({ slug, path, showReviews = true, productId, productName, menuCategoryId, menuItemId, itemName }: { slug: string; path: string; showReviews?: boolean; productId?: string; productName?: string; menuCategoryId?: string; menuItemId?: string; itemName?: string }) {
  const [data, setData] = useState<ReviewsData>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const scope: PublicReviewTarget | undefined = productId
    ? { productId }
    : menuCategoryId && menuItemId ? { menuCategoryId, menuItemId } : undefined;
  const subjectName = productName ?? itemName;

  useEffect(() => {
    let active = true;
    const trackingKey = `hs_analytics_tracked:${slug}:${path}`;
    let shouldTrack = true;
    try { shouldTrack = sessionStorage.getItem(trackingKey) !== "1"; if (shouldTrack) sessionStorage.setItem(trackingKey, "1"); } catch { /* Storage may be unavailable; the server still rate-limits requests. */ }
    if (shouldTrack) void apiClient.post(`/public/websites/${encodeURIComponent(slug)}/track`, { path, referrer: document.referrer || undefined, ...(menuCategoryId && menuItemId && itemName ? { menuCategoryId, menuItemId, menuItemName: itemName } : {}) }).catch(() => undefined);
    if (showReviews && scope) {
      setLoading(true); setData(undefined); setError("");
      void fetchReviews(slug, scope).then((reviews) => { if (active) { setData(reviews); setError(""); } })
        .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Reviews are temporarily unavailable."); })
        .finally(() => { if (active) setLoading(false); });
    } else setLoading(false);
    return () => { active = false; };
  }, [slug, path, showReviews, productId, menuCategoryId, menuItemId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (!scope) { setError("Reviews are only available for a product or menu item."); return; }
    const formElement = event.currentTarget;
    if (!formElement.reportValidity()) return;
    const form = new FormData(formElement);
    setSubmitting(true); setMessage(""); setError("");
    try {
      await apiClient.post(`/public/websites/${encodeURIComponent(slug)}/reviews`, publicReviewSubmission({
        rating: Number(form.get("rating")),
        displayName: String(form.get("displayName") ?? ""),
        body: String(form.get("body") ?? ""),
      }, scope));
      formElement.reset();
      setFormOpen(false);
      setMessage("Thank you. Your review is now published.");
      // Refresh the public list so the new review and rating appear immediately.
      try { setData(await fetchReviews(slug, scope)); }
      catch { setError("Your review was submitted, but the review list could not be refreshed."); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your review could not be submitted. Please try again.");
    } finally { setSubmitting(false); }
  }

  if (!showReviews || !scope || (!loading && data?.enabled === false)) return null;
  const empty = Boolean(data && data.reviews.length === 0);
  return <section className="public-review-panel" aria-labelledby="public-reviews-title">
    <div className="public-review-heading">
      <div>{!empty && <p className="public-review-eyebrow">{subjectName ? `Reviews for ${subjectName}` : "From our guests"}</p>}<h2 id="public-reviews-title">{empty ? "Customer Reviews" : subjectName ? `${subjectName} reviews` : "Customer reviews"}</h2>
        {loading ? <p className="public-review-summary" role="status">Loading reviews…</p> : null}
      </div>
      <button className="public-review-add" type="button" onClick={() => { setFormOpen((open) => !open); setError(""); }} aria-expanded={formOpen} aria-controls="public-review-form">
        {formOpen ? "Close review form" : "Add a Review"}
      </button>
    </div>
    {data && <PublicReviewsDisplay data={data} />}
    {error && (!data || !formOpen) && <p className="public-review-alert" role="alert">{error}</p>}
    {message && <p className="public-review-success" role="status">{message}</p>}
    {formOpen && <PublicReviewForm onSubmit={submit} submitting={submitting} error={error} />}
  </section>;
}
