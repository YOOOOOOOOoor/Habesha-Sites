import { z } from "zod";
import { PlanEntitlementFeatureKeySchema } from "./entitlements.js";

/** The four website categories an account can have. Every website of an account uses this category. */
export const AccountCategoryKeySchema = z.enum(["restaurant", "cafe-bakery", "personal", "e-commerce"]);
export type AccountCategoryKey = z.infer<typeof AccountCategoryKeySchema>;

export const ACCOUNT_CATEGORY_LABELS: Readonly<Record<AccountCategoryKey, string>> = {
  restaurant: "Restaurant",
  "cafe-bakery": "Café & Bakery",
  personal: "Personal",
  "e-commerce": "E-commerce",
};

/** Built-in catalog templates and the account category they belong to. Generated templates use their stored category. */
export const BUILT_IN_TEMPLATE_ACCOUNT_CATEGORIES: Readonly<Record<string, AccountCategoryKey>> = {
  "modern-editorial": "cafe-bakery",
  "premium-coffee": "cafe-bakery",
  "minimal-cafe": "cafe-bakery",
  "artisan-roastery": "cafe-bakery",
  "contemporary-bistro": "cafe-bakery",
  "ethiopian-heritage": "cafe-bakery",
  "sunday-social": "cafe-bakery",
  "butter-crumb": "cafe-bakery",
  "cafe-urban": "cafe-bakery",
  "cafe-heritage": "cafe-bakery",
  "restaurant-heritage": "restaurant",
  "restaurant-modern": "restaurant",
  "personal-portfolio": "personal",
  "personal-brand": "personal",
  "personal-editorial": "personal",
  "ecommerce-brutalist": "e-commerce",
};

/** Maps a catalog template category (which has more values) to an account category, or null when it has none. */
export function accountCategoryForTemplateCategory(category: string | null | undefined): AccountCategoryKey | null {
  const parsed = AccountCategoryKeySchema.safeParse(category);
  return parsed.success ? parsed.data : null;
}

export function accountCategoryForBuiltInTemplate(templateId: string | null | undefined): AccountCategoryKey | null {
  return templateId ? BUILT_IN_TEMPLATE_ACCOUNT_CATEGORIES[templateId] ?? null : null;
}

export const AccountCategoryChangeSchema = z.object({
  from: AccountCategoryKeySchema,
  to: AccountCategoryKeySchema,
  at: z.iso.datetime(),
  payment: z.object({ paymentRequestId: z.uuid().nullable(), amount: z.number().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/u) }).strict().nullable(),
}).strict();
export type AccountCategoryChange = z.infer<typeof AccountCategoryChangeSchema>;

export const CustomerAccountCategorySchema = z.object({
  categoryKey: AccountCategoryKeySchema.nullable(),
  chosenAt: z.iso.datetime().nullable(),
  changes: z.array(AccountCategoryChangeSchema),
  source: z.enum(["customer_confirmed", "admin", "migration"]).nullable(),
  needsReview: z.boolean(),
  reviewCategories: z.array(AccountCategoryKeySchema),
}).strict();
export type CustomerAccountCategory = z.infer<typeof CustomerAccountCategorySchema>;

export const PriceSourceSchema = z.enum(["category", "default"]);
export type PriceSource = z.infer<typeof PriceSourceSchema>;

/* ---- Admin: Plans & pricing by category ---- */
const CategoryPricedPlanKeySchema = z.enum(["free", "basic", "premium"]);
const RecurringPeriodSchema = z.enum(["monthly", "annual"]);
const AdminReasonSchema = z.string().trim().min(1).max(500);
const CategoryAmountSchema = z.number().positive().max(9_999_999_999.99).refine((value) => Number.isInteger(Math.round(value * 100)) && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, "Use at most two decimal places.");

export const AdminCategoryPriceSchema = z.object({
  id: z.uuid(),
  planKey: CategoryPricedPlanKeySchema,
  categoryKey: AccountCategoryKeySchema,
  billingPeriod: RecurringPeriodSchema,
  currency: z.literal("ETB"),
  /** null: the category uses the plan's default price. */
  amount: z.number().positive().nullable(),
  updatedAt: z.iso.datetime(),
}).strict();
export type AdminCategoryPrice = z.infer<typeof AdminCategoryPriceSchema>;

export const AdminPlanCheckoutSchema = z.object({
  planKey: CategoryPricedPlanKeySchema,
  monthlyCheckoutEnabled: z.boolean(),
  annualCheckoutEnabled: z.boolean(),
}).strict();

/** Active customers on a plan, broken down by website category. categoryKey null: no category yet. */
export const AdminCategoryCustomerCountSchema = z.object({
  planKey: z.string(),
  categoryKey: AccountCategoryKeySchema.nullable(),
  needsReview: z.boolean(),
  customers: z.number().int().nonnegative(),
}).strict();

export const AdminCategoryPriceAuditSchema = z.object({
  id: z.uuid(),
  planKey: CategoryPricedPlanKeySchema,
  categoryKey: AccountCategoryKeySchema,
  billingPeriod: RecurringPeriodSchema,
  previousAmount: z.number().positive().nullable(),
  newAmount: z.number().positive().nullable(),
  reason: z.string(),
  adminName: z.string().nullable(),
  occurredAt: z.iso.datetime(),
}).strict();

export const AdminCategoryPricingSchema = z.object({
  prices: z.array(AdminCategoryPriceSchema),
  checkout: z.array(AdminPlanCheckoutSchema),
  customerCounts: z.array(AdminCategoryCustomerCountSchema),
  audit: z.array(AdminCategoryPriceAuditSchema),
}).strict();
export type AdminCategoryPricing = z.infer<typeof AdminCategoryPricingSchema>;

export const AdminCategoryPricesUpdateSchema = z.object({
  prices: z.array(z.object({
    planKey: CategoryPricedPlanKeySchema,
    categoryKey: AccountCategoryKeySchema,
    billingPeriod: RecurringPeriodSchema,
    amount: CategoryAmountSchema.nullable(),
  }).strict()).min(1).max(24),
  reason: AdminReasonSchema,
}).strict();
export type AdminCategoryPricesUpdate = z.infer<typeof AdminCategoryPricesUpdateSchema>;

export const AdminPlanCheckoutUpdateSchema = z.object({
  monthlyCheckoutEnabled: z.boolean(),
  annualCheckoutEnabled: z.boolean(),
  reason: AdminReasonSchema,
}).strict();
export type AdminPlanCheckoutUpdate = z.infer<typeof AdminPlanCheckoutUpdateSchema>;

export const AdminAccountCategoryReviewResolutionSchema = z.object({
  categoryKey: AccountCategoryKeySchema,
  reason: AdminReasonSchema,
}).strict();
export type AdminAccountCategoryReviewResolution = z.infer<typeof AdminAccountCategoryReviewResolutionSchema>;

export const AdminCustomerAccountCategorySchema = z.object({
  customerId: z.uuid(),
  accountCategory: CustomerAccountCategorySchema.nullable(),
  /** Categories of the websites this customer owns, for admin review. */
  ownedWebsiteCategories: z.array(z.object({ categoryKey: AccountCategoryKeySchema.nullable(), websites: z.number().int().nonnegative() }).strict()),
}).strict();
export type AdminCustomerAccountCategory = z.infer<typeof AdminCustomerAccountCategorySchema>;

/* ---- Customer: website type step ---- */
/** A plan's price for one website type. null: that billing period is not offered. Promotions are applied at checkout. */
export const WebsiteTypePlanPriceSchema = z.object({
  planKey: CategoryPricedPlanKeySchema,
  planName: z.string(),
  monthly: z.number().positive().nullable(),
  annual: z.number().positive().nullable(),
}).strict();

export const WebsiteTypePricesSchema = z.object({
  categoryKey: AccountCategoryKeySchema,
  plans: z.array(WebsiteTypePlanPriceSchema),
}).strict();
export type WebsiteTypePrices = z.infer<typeof WebsiteTypePricesSchema>;

export const CustomerWebsiteTypesSchema = z.object({
  /** null: the account has no website type yet; the first website sets it. */
  accountCategory: CustomerAccountCategorySchema.nullable(),
  types: z.array(WebsiteTypePricesSchema),
}).strict();
export type CustomerWebsiteTypes = z.infer<typeof CustomerWebsiteTypesSchema>;

/** Website types a customer may create a website in. Empty while an account is under review with no usable type. */
export function allowedWebsiteTypes(account: CustomerAccountCategory | null): AccountCategoryKey[] {
  if (account?.categoryKey) return [account.categoryKey];
  if (account?.needsReview) return [...account.reviewCategories];
  return [...AccountCategoryKeySchema.options];
}

/* ---- Customer: Plans & Billing and homepage ---- */
/** Website type prices for the public homepage. Same prices a new account of that type would pay. */
export const PublicWebsiteTypePricesSchema = z.object({
  types: z.array(WebsiteTypePricesSchema),
}).strict();
export type PublicWebsiteTypePrices = z.infer<typeof PublicWebsiteTypePricesSchema>;

/** A temporary change to one of the customer's limits or features, active now or starting later. */
export const CustomerTemporaryLimitSchema = z.object({
  featureKey: PlanEntitlementFeatureKeySchema,
  value: z.union([z.boolean(), z.number().int().nonnegative(), z.null()]),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  status: z.enum(["active", "scheduled"]),
}).strict();
export type CustomerTemporaryLimit = z.infer<typeof CustomerTemporaryLimitSchema>;
export const CustomerTemporaryLimitsSchema = z.object({ limits: z.array(CustomerTemporaryLimitSchema) }).strict();
export type CustomerTemporaryLimits = z.infer<typeof CustomerTemporaryLimitsSchema>;
