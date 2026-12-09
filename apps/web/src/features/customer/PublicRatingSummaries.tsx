import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { PublicRatingSummariesSchema, type PublicRatingSummaries } from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";

export interface PublicRatingSummary { averageRating: number; total: number; }
export function meetsMinimumProductRating(summary: PublicRatingSummary | undefined, minimumRating: number | null): boolean {
  return minimumRating === null || Boolean(summary && summary.averageRating >= minimumRating);
}
interface RatingState { products: Map<string, PublicRatingSummary>; menuItems: Map<string, PublicRatingSummary>; loading: boolean; error: boolean; }
const emptyRatingState: RatingState = { products: new Map(), menuItems: new Map(), loading: false, error: false };
const RatingContext = createContext<RatingState>(emptyRatingState);

export function PublicRatingSummariesProvider({ slug, children, initialSummaries, fetchRatings = true }: { slug: string; children?: ReactNode; initialSummaries?: PublicRatingSummaries; fetchRatings?: boolean }) {
  const [response, setResponse] = useState<PublicRatingSummaries | undefined>(initialSummaries);
  const [loading, setLoading] = useState(!initialSummaries);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!fetchRatings || !slug.trim()) {
      setLoading(false);
      setError(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(false);
    void apiClient.get(`/public/websites/${encodeURIComponent(slug)}/ratings`)
      .then((result) => PublicRatingSummariesSchema.parse(result.data.data))
      .then((value) => { if (active) setResponse(value); })
      .catch(() => { if (active) { setResponse(undefined); setError(true); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [fetchRatings, slug]);
  const state = useMemo<RatingState>(() => ({
    products: new Map(response?.enabled ? response.products.map((item) => [item.productId, { averageRating: item.averageRating, total: item.total }]) : []),
    menuItems: new Map(response?.enabled ? response.menuItems.map((item) => [`${item.menuCategoryId}/${item.menuItemId}`, { averageRating: item.averageRating, total: item.total }]) : []),
    loading,
    error,
  }), [response, loading, error]);
  return <RatingContext.Provider value={state}>{children}</RatingContext.Provider>;
}

export function usePublicProductRating(productId: string): PublicRatingSummary | undefined {
  return useContext(RatingContext).products.get(productId);
}

export function usePublicMenuItemRating(categoryId: string, itemId: string): PublicRatingSummary | undefined {
  return useContext(RatingContext).menuItems.get(`${categoryId}/${itemId}`);
}

export function usePublicRatingSummaryState(): RatingState {
  return useContext(RatingContext);
}

export function RatingSummary({ summary }: { summary?: PublicRatingSummary }) {
  const { error } = usePublicRatingSummaryState();
  const unavailable = !summary && error;
  if (unavailable) return <span className="public-product-rating" aria-label="Ratings unavailable">Ratings unavailable</span>;
  return <span className="public-product-rating" aria-label={summary ? `${summary.averageRating.toFixed(1)} out of 5 stars, ${summary.total} ${summary.total === 1 ? "review" : "reviews"}` : "No ratings yet"}>
    {summary ? <><span aria-hidden="true">★</span> {summary.averageRating.toFixed(1)} · {summary.total} {summary.total === 1 ? "review" : "reviews"}</> : <span>No ratings yet</span>}
  </span>;
}
