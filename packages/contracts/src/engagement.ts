import { z } from "zod";

export const SupportCategorySchema = z.enum(["account", "website", "billing", "technical", "other"]);
export const SupportStatusSchema = z.enum(["open", "in_progress", "waiting_for_customer", "resolved", "closed"]);
export const SupportMessageInputSchema = z.object({ body: z.string().trim().min(1).max(10000), idempotencyKey: z.uuid().optional() }).strict();
export const SupportConversationCreateSchema = z.object({ category: SupportCategorySchema, subject: z.string().trim().min(3).max(160), body: z.string().trim().min(1).max(10000), websiteId: z.uuid().optional(), idempotencyKey: z.uuid().optional() }).strict();
export const SupportConversationSchema = z.object({ id: z.uuid(), category: SupportCategorySchema, subject: z.string(), status: SupportStatusSchema, websiteId: z.uuid().nullable(), websiteSlug: z.string().nullable(), customerId: z.uuid(), customerName: z.string(), customerEmail: z.email(), priority: z.boolean().optional(), unreadForAdmin: z.boolean().optional(), assignedAdminId: z.uuid().nullable().optional(), assignedAdminName: z.string().nullable().optional(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), lastMessageAt: z.iso.datetime(), messages: z.array(z.object({ id: z.uuid(), senderType: z.enum(["customer", "admin"]), body: z.string(), createdAt: z.iso.datetime() }).strict()).optional() }).strict();
export const SupportStatusCountsSchema = z.object({ open: z.number().int().nonnegative(), in_progress: z.number().int().nonnegative(), waiting_for_customer: z.number().int().nonnegative(), resolved: z.number().int().nonnegative() }).strict();
export const SupportListQuerySchema = z.object({ status: SupportStatusSchema.optional(), category: SupportCategorySchema.optional(), priority: z.preprocess(value => value === "true" ? true : value === "false" ? false : value, z.boolean().optional()), customerId: z.uuid().optional(), search: z.string().trim().max(120).optional(), limit: z.coerce.number().int().min(1).max(100).default(25), offset: z.coerce.number().int().min(0).max(10000).default(0) }).strict();
export const SupportStatusUpdateSchema = z.object({ status: SupportStatusSchema }).strict();
export const SupportAssignmentSchema = z.object({ adminId: z.uuid().nullable() }).strict();
export const AnalyticsRangeSchema = z.enum(["7d", "30d", "90d", "year", "all"]);
export type AnalyticsRange = z.infer<typeof AnalyticsRangeSchema>;
export const AnalyticsModeSchema = z.enum(["normal", "detailed"]);
export type AnalyticsMode = z.infer<typeof AnalyticsModeSchema>;
export const AnalyticsQuerySchema = z.object({ range: AnalyticsRangeSchema.default("30d"), mode: AnalyticsModeSchema.default("normal") }).strict();
export const EcommerceAnalyticsSchema = z.object({
  totalOrders: z.number().int().nonnegative(),
  totalSales: z.number().nonnegative(),
  averageOrderValue: z.number().nonnegative(),
  productsSold: z.number().int().nonnegative(),
  newOrders: z.number().int().nonnegative(),
  fulfilledOrders: z.number().int().nonnegative(),
  statusCounts: z.array(z.object({ status: z.enum(["new", "confirmed", "fulfilled", "cancelled"]), count: z.number().int().nonnegative() }).strict()),
  productPerformance: z.array(z.object({ productId: z.uuid().nullable(), productName: z.string(), unitsSold: z.number().int().nonnegative(), revenue: z.number().nonnegative() }).strict()),
  orderTrend: z.array(z.object({ date: z.iso.date(), endDate: z.iso.date().optional(), orders: z.number().int().nonnegative(), sales: z.number().nonnegative() }).strict()),
  recentOrders: z.array(z.object({ publicReference: z.string(), status: z.enum(["new", "confirmed", "fulfilled", "cancelled"]), total: z.number().nonnegative(), createdAt: z.iso.datetime(), itemCount: z.number().int().nonnegative() }).strict()),
}).strict();
export const AnalyticsEventInputSchema = z.object({ path: z.string().trim().regex(/^\/[\w\-/]{0,511}$/u), referrer: z.string().max(2048).optional(), menuCategoryId: z.string().trim().min(1).max(120).optional(), menuItemId: z.string().trim().min(1).max(120).optional(), menuItemName: z.string().trim().min(1).max(120).optional() }).strict();
export const AnalyticsReportSchema = z.object({ enabled: z.boolean(), from: z.iso.date(), to: z.iso.date(), range: AnalyticsRangeSchema.optional(), mode: AnalyticsModeSchema.optional(), interval: z.enum(["daily", "weekly", "biweekly", "monthly"]).optional(), pageViews: z.number().int().nonnegative(), estimatedUniqueVisitors: z.number().int().nonnegative(), sessions: z.number().int().nonnegative(), productMenuItemViews: z.number().int().nonnegative(), averageViewsPerDay: z.number().nonnegative(), traffic: z.array(z.object({ date: z.iso.date(), endDate: z.iso.date().optional(), pageViews: z.number().int().nonnegative() }).strict()), weekdayTraffic: z.array(z.object({ weekday: z.number().int().min(1).max(7), pageViews: z.number().int().nonnegative() }).strict()), hourlyTraffic: z.array(z.object({ hour: z.number().int().min(0).max(23), pageViews: z.number().int().nonnegative() }).strict()), topPages: z.array(z.object({ path: z.string(), views: z.number().int().nonnegative() }).strict()), topItems: z.array(z.object({ path: z.string(), views: z.number().int().nonnegative() }).strict()), popularMenuItems: z.array(z.object({ categoryId: z.string(), itemId: z.string(), name: z.string(), views: z.number().int().nonnegative(), current: z.boolean() }).strict()).default([]), popularCategories: z.array(z.object({ categoryId: z.string(), name: z.string(), views: z.number().int().nonnegative(), current: z.boolean() }).strict()).default([]), highestRatedItems: z.array(z.object({ categoryId: z.string(), itemId: z.string(), name: z.string(), averageRating: z.number().min(0).max(5), reviewCount: z.number().int().positive(), current: z.boolean() }).strict()).default([]), sources: z.array(z.object({ category: z.enum(["direct", "search", "social", "referral"]), count: z.number().int().nonnegative() }).strict()), devices: z.array(z.object({ category: z.enum(["desktop", "mobile", "tablet", "unknown"]), count: z.number().int().nonnegative() }).strict()), previousPeriod: z.object({ from: z.iso.date(), to: z.iso.date(), pageViews: z.number().int().nonnegative(), estimatedUniqueVisitors: z.number().int().nonnegative(), sessions: z.number().int().nonnegative(), productMenuItemViews: z.number().int().nonnegative(), trackingStartedAt: z.iso.date().nullable(), traffic: z.array(z.object({ date: z.iso.date(), pageViews: z.number().int().nonnegative() }).strict()) }).strict().optional(), ecommerce: EcommerceAnalyticsSchema.optional() }).strict();
export const PublicReviewInputSchema = z.object({ rating: z.number().int().min(1).max(5), displayName: z.string().trim().min(1).max(80).optional(), body: z.string().trim().min(10).max(3000), productId: z.uuid().optional(), menuCategoryId: z.string().trim().min(1).max(120).optional(), menuItemId: z.string().trim().min(1).max(120).optional() }).strict().refine((value) => {
  const hasProduct = value.productId !== undefined;
  const hasMenuCategory = value.menuCategoryId !== undefined;
  const hasMenuItem = value.menuItemId !== undefined;
  return (hasProduct && !hasMenuCategory && !hasMenuItem) || (!hasProduct && hasMenuCategory && hasMenuItem);
}, "Choose exactly one product or menu-item review target.");
export const ReviewStatusSchema = z.enum(["approved", "rejected", "hidden"]);
export const ReviewModerationInputSchema = z.object({ status: z.enum(["approved", "hidden"]) }).strict();
export const ReviewSchema = z.object({ id: z.uuid(), rating: z.number().int().min(1).max(5), displayName: z.string().nullable(), body: z.string(), status: ReviewStatusSchema, visible: z.boolean(), createdAt: z.iso.datetime(), moderatedAt: z.iso.datetime().nullable() }).strict();
export const CustomerWebsiteReviewSchema = z.object({ id: z.uuid(), targetType: z.enum(["product", "menu_item", "website"]), targetId: z.string().nullable(), targetName: z.string().nullable(), productId: z.uuid().nullable(), productName: z.string().nullable(), productSlug: z.string().nullable(), menuCategoryId: z.string().nullable(), menuItemId: z.string().nullable(), rating: z.number().int().min(1).max(5), displayName: z.string().nullable(), body: z.string(), status: ReviewStatusSchema, visible: z.boolean(), createdAt: z.iso.datetime(), moderatedAt: z.iso.datetime().nullable() }).strict();
export const CustomerWebsiteReviewCollectionSchema = z.object({ reviews: z.array(CustomerWebsiteReviewSchema) }).strict();
export type CustomerWebsiteReview = z.infer<typeof CustomerWebsiteReviewSchema>;
export const PublicReviewsSchema = z.object({ enabled: z.boolean(), reviews: z.array(ReviewSchema), averageRating: z.number().min(0).max(5), total: z.number().int().nonnegative() }).strict();
export const PublicRatingSummarySchema = z.object({ averageRating: z.number().min(0).max(5), total: z.number().int().nonnegative() }).strict();
export const PublicRatingSummariesSchema = z.object({ enabled: z.boolean(), products: z.array(z.object({ productId: z.uuid(), ...PublicRatingSummarySchema.shape }).strict()), menuItems: z.array(z.object({ menuCategoryId: z.string().trim().min(1).max(120), menuItemId: z.string().trim().min(1).max(120), ...PublicRatingSummarySchema.shape }).strict()) }).strict();
export type PublicRatingSummaries = z.infer<typeof PublicRatingSummariesSchema>;

export const CustomerReviewInputSchema = z.object({ customerName: z.string().trim().min(1).max(100), rating: z.number().int().min(1).max(5), photoAssetId: z.uuid().nullable().optional() }).strict();
export const CustomerReviewSchema = z.object({ id: z.uuid(), customerName: z.string(), rating: z.number().int().min(1).max(5), photoAssetId: z.uuid().nullable(), photoUrl: z.string().nullable(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), websites: z.array(z.object({ id: z.uuid(), slug: z.string(), businessName: z.string().nullable() }).strict()) }).strict();
export const CustomerReviewCollectionSchema = z.object({ reviews: z.array(CustomerReviewSchema) }).strict();
export const CustomerReviewPhotoSchema = z.object({ id: z.uuid(), mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]), width: z.number().int().positive(), height: z.number().int().positive(), sizeBytes: z.number().int().positive(), imageUrl: z.string(), createdAt: z.iso.datetime() }).strict();
export const CustomerReviewSnapshotSchema = z.object({ id: z.uuid(), customerName: z.string().min(1).max(100), rating: z.number().int().min(1).max(5), photoUrl: z.string().nullable(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() }).strict();
export const WebsiteCustomerReviewsSchema = z.object({ selectedReviewIds: z.array(z.uuid()).max(20).default([]), items: z.array(CustomerReviewSnapshotSchema).max(20).default([]) }).strict();
export const CustomerReviewSelectionInputSchema = z.object({ reviewIds: z.array(z.uuid()).max(20) }).strict().refine((value) => new Set(value.reviewIds).size === value.reviewIds.length, "A review can only be selected once per website.");
export type CustomerReviewInput = z.infer<typeof CustomerReviewInputSchema>;
export type CustomerReview = z.infer<typeof CustomerReviewSchema>;
export type CustomerReviewPhoto = z.infer<typeof CustomerReviewPhotoSchema>;
