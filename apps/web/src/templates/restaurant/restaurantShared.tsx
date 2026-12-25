import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { bundledRestaurantPhotoUrl, type SharedWebsiteContentV1, type SharedMenuModule } from "@habesha/contracts";
import { RatingSummary, PublicRatingSummariesProvider, usePublicMenuItemRating, usePublicRatingSummaryState } from "@/features/customer/PublicRatingSummaries";
import { PublicEngagement } from "@/features/customer/PublicEngagement";
import type { PublicRendererContext } from "../rendererRegistry";

export interface RestaurantRuntime {
  context: PublicRendererContext;
  content: SharedWebsiteContentV1;
  basePath: string;
  slug: string;
  path: string;
  menu?: SharedMenuModule;
  imageUrl(source?: string | null): string | undefined;
  go(path: string): void;
}

export function restaurantCopyText(content: SharedWebsiteContentV1, key: string, fallback: string): string {
  return content.modules.restaurant?.rendererCopy?.[key] ?? fallback;
}

export function restaurantAppearanceStyle(content: SharedWebsiteContentV1): CSSProperties {
  const appearance = content.modules.restaurant?.appearance;
  if (!appearance) return {};
  const { palette, typography, sectionSpacing } = appearance;
  return {
    "--restaurant-ink": palette.text,
    "--restaurant-muted": palette.mutedText,
    "--restaurant-paper": palette.background,
    "--restaurant-panel": palette.surface,
    "--restaurant-accent": palette.accent,
    "--restaurant-primary": palette.primary,
    "--restaurant-rule": palette.border,
    "--restaurant-heading-font": `"${typography.headingFont}", Georgia, serif`,
    "--restaurant-body-font": `"${typography.bodyFont}", Arial, sans-serif`,
    "--restaurant-section-spacing-scale": sectionSpacing === "compact" ? ".8" : sectionSpacing === "spacious" ? "1.2" : "1",
  } as CSSProperties;
}

export function restaurantImageAlt(content: SharedWebsiteContentV1, source?: string): string {
  if (!source) return "";
  const candidates = [
    content.identity.logo,
    content.hero?.image,
    content.introduction?.image,
    ...(content.gallery ?? []),
    ...(content.modules.menu?.categories.flatMap((category) => category.items.map((item) => item.image)) ?? []),
    ...(content.modules.team?.members.map((member) => member.image) ?? []),
  ];
  return candidates.find((candidate) => candidate?.url === source)?.alt ?? "";
}

export function useRestaurantRuntime(context: PublicRendererContext): RestaurantRuntime {
  const content = context.content as SharedWebsiteContentV1;
  const route = useMemo(() => new URL(context.navigation.path, "https://habesha.invalid").pathname, [context.navigation.path]);
  const match = /^\/site\/([^/]+)/u.exec(route);
  const slug = match ? decodeURIComponent(match[1]!) : "restaurant";
  const basePath = `/site/${encodeURIComponent(slug)}`;
  return {
    context,
    content,
    basePath,
    slug,
    path: route.startsWith(basePath) ? route.slice(basePath.length) || "/" : route,
    menu: content.modules.menu,
    imageUrl(source) {
      const normalized = typeof source === "string" ? source.trim() : "";
      if (!normalized) return undefined;
      return context.media.resolve(bundledRestaurantPhotoUrl(normalized));
    },
    go(path) { context.navigation.navigate(path.startsWith("/site/") ? path : `${basePath}${path === "/" ? "" : path}`); },
  };
}

export function RestaurantRatingProvider({ runtime, children, fetchRatings = true }: { runtime: RestaurantRuntime; children: ReactNode; fetchRatings?: boolean }) {
  return <PublicRatingSummariesProvider slug={runtime.slug} fetchRatings={fetchRatings}>{children}</PublicRatingSummariesProvider>;
}

export function MenuItemRating({ categoryId, itemId, compact = false }: { categoryId: string; itemId: string; compact?: boolean }) {
  const summary = usePublicMenuItemRating(categoryId, itemId);
  const { loading } = usePublicRatingSummaryState();
  return <span className={compact ? "restaurant-rating restaurant-rating--compact" : "restaurant-rating"}>{loading ? <span role="status">Loading rating…</span> : <RatingSummary summary={summary} />}</span>;
}

export function MenuItemReviews({ runtime, categoryId, itemId, itemName }: { runtime: RestaurantRuntime; categoryId: string; itemId: string; itemName: string }) {
  return <div className="restaurant-reviews"><PublicEngagement slug={runtime.slug} path={runtime.path} menuCategoryId={categoryId} menuItemId={itemId} itemName={itemName} /></div>;
}

export function menuItemPath(categoryId: string, itemId: string): string {
  return `/menu/${encodeURIComponent(categoryId)}/${encodeURIComponent(itemId)}`;
}

export function decodeMenuRoute(path: string, menu?: SharedMenuModule) {
  const match = /^\/menu\/([^/]+)\/([^/]+)\/?$/u.exec(path);
  if (!match || !menu) return undefined;
  let categoryId: string;
  let itemId: string;
  try { categoryId = decodeURIComponent(match[1]!); itemId = decodeURIComponent(match[2]!); }
  catch { return undefined; }
  const category = menu.categories.find((entry) => entry.id === categoryId);
  const item = category?.items.find((entry) => entry.id === itemId);
  return category && item ? { category, item } : undefined;
}

export function RestaurantImage({ runtime, source, alt = "", className = "", priority = false }: { runtime: RestaurantRuntime; source?: string | null; alt?: string; className?: string; priority?: boolean }) {
  const normalizedSource = typeof source === "string" ? source.trim() : "";
  const url = runtime.imageUrl(normalizedSource);
  const [failedSource, setFailedSource] = useState<string>();
  useEffect(() => setFailedSource(undefined), [normalizedSource, url]);
  if (!url || failedSource === normalizedSource) return <div className={`restaurant-image-fallback ${className}`} aria-hidden="true"><span>At the table</span></div>;
  return <img className={className} src={url} alt={alt} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} onError={() => setFailedSource(normalizedSource)} />;
}
