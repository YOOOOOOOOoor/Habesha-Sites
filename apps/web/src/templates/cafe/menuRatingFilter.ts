import type { PublicRatingSummary } from "@/features/customer/PublicRatingSummaries";

export type MenuRatingFilter = "" | "no-rating" | "1" | "2" | "3" | "4" | "5";
export interface MenuFilterItem { name: string; description: string; categoryId: string; price: number; }
export interface MenuFilterCriteria { search?: string; categoryId?: string; minimumPrice?: string; maximumPrice?: string; rating?: MenuRatingFilter; }

export function menuItemMatchesRating(summary: PublicRatingSummary | undefined, filter: MenuRatingFilter): boolean {
  if (filter === "") return true;
  if (filter === "no-rating") return !summary || summary.total === 0;
  return Boolean(summary && summary.averageRating >= Number(filter));
}

export function filterCafeMenuItems<Item extends MenuFilterItem>(
  items: readonly Item[],
  criteria: MenuFilterCriteria,
  getRating: (item: Item) => PublicRatingSummary | undefined,
): Item[] {
  const query = criteria.search?.trim().toLocaleLowerCase() ?? "";
  const min = criteria.minimumPrice?.trim() ? Number(criteria.minimumPrice) : undefined;
  const max = criteria.maximumPrice?.trim() ? Number(criteria.maximumPrice) : undefined;
  return items.filter((item) => {
    const matchesText = !query || `${item.name} ${item.description}`.toLocaleLowerCase().includes(query);
    const matchesCategory = !criteria.categoryId || item.categoryId === criteria.categoryId;
    const matchesMin = min === undefined || !Number.isFinite(min) || item.price >= min;
    const matchesMax = max === undefined || !Number.isFinite(max) || item.price <= max;
    return matchesText && matchesCategory && matchesMin && matchesMax && menuItemMatchesRating(getRating(item), criteria.rating ?? "");
  });
}
