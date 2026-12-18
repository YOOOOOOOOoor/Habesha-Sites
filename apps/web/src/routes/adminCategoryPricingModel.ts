import { ACCOUNT_CATEGORY_LABELS, AccountCategoryKeySchema, type AccountCategoryKey, type AdminCategoryPricing, type AdminCategoryPricesUpdate, type PlanPricingAdmin } from "@habesha/contracts";
import { commercialPlanKeys, recurringPriceForPeriod, type CommercialPlanKey, type RecurringBillingPeriod } from "./adminPricingModel.js";

export const accountCategoryKeys = AccountCategoryKeySchema.options;
export const recurringPeriods: RecurringBillingPeriod[] = ["monthly", "annual"];
export type CategoryPriceKey = `${CommercialPlanKey}:${AccountCategoryKey}:${RecurringBillingPeriod}`;
export type CategoryPriceDraft = Partial<Record<CategoryPriceKey, string>>;

export const categoryPriceKey = (planKey: CommercialPlanKey, categoryKey: AccountCategoryKey, period: RecurringBillingPeriod): CategoryPriceKey => `${planKey}:${categoryKey}:${period}`;

/** Text-field values for the grid: an empty string means "use the default price". */
export function categoryPriceDraftFrom(pricing: AdminCategoryPricing): CategoryPriceDraft {
  const draft: CategoryPriceDraft = {};
  for (const price of pricing.prices) draft[categoryPriceKey(price.planKey, price.categoryKey, price.billingPeriod)] = price.amount === null ? "" : String(price.amount);
  return draft;
}

/** The plan's current default (ETB) price for a period, or undefined when none is active. */
export function defaultPriceFor(pricing: PlanPricingAdmin, planKey: CommercialPlanKey, period: RecurringBillingPeriod): number | undefined {
  const prices = pricing.prices.filter((price) => price.planKey === planKey && price.isActive && price.currency === "ETB" && price.amount > 0);
  return recurringPriceForPeriod(prices, period)?.amount;
}

/** Parses a field value: null for empty, undefined when invalid (not a positive amount with at most two decimals). */
export function parseCategoryAmount(value: string | undefined): number | null | undefined {
  const text = (value ?? "").trim();
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/u.test(text)) return undefined;
  const amount = Number(text);
  return amount > 0 && amount <= 9_999_999_999.99 ? amount : undefined;
}

/** The price a customer of this category pays: the category price when set, else the default. */
export function effectiveCategoryPrice(defaultAmount: number | undefined, value: string | undefined): number | undefined {
  const parsed = parseCategoryAmount(value);
  return typeof parsed === "number" ? parsed : defaultAmount;
}

export type CategoryPriceChanges = { updates: AdminCategoryPricesUpdate["prices"]; invalid: CategoryPriceKey[] };

export function categoryPriceChanges(original: CategoryPriceDraft, draft: CategoryPriceDraft): CategoryPriceChanges {
  const updates: AdminCategoryPricesUpdate["prices"] = [];
  const invalid: CategoryPriceKey[] = [];
  for (const planKey of commercialPlanKeys) for (const categoryKey of accountCategoryKeys) for (const billingPeriod of recurringPeriods) {
    const key = categoryPriceKey(planKey, categoryKey, billingPeriod);
    if (!(key in draft)) continue;
    const next = parseCategoryAmount(draft[key]);
    if (next === undefined) { invalid.push(key); continue; }
    if (next !== (parseCategoryAmount(original[key]) ?? null)) updates.push({ planKey, categoryKey, billingPeriod, amount: next });
  }
  return { updates, invalid };
}

/** Percentage a yearly price saves over twelve monthly payments, or null when it saves nothing. */
export function yearlySavingPercent(monthly: number | undefined, yearly: number | undefined): number | null {
  if (!monthly || !yearly) return null;
  const saving = Math.round((1 - yearly / (monthly * 12)) * 100);
  return saving > 0 ? saving : null;
}

export type PriceOrderWarning = { categoryKey: AccountCategoryKey | "default"; period: RecurringBillingPeriod; professional: number; businessPlus: number };

/** Places where Business Plus would cost less than Professional. */
export function priceOrderWarnings(pricing: PlanPricingAdmin, draft: CategoryPriceDraft): PriceOrderWarning[] {
  const warnings: PriceOrderWarning[] = [];
  for (const period of recurringPeriods) {
    const basicDefault = defaultPriceFor(pricing, "basic", period);
    const premiumDefault = defaultPriceFor(pricing, "premium", period);
    if (basicDefault !== undefined && premiumDefault !== undefined && premiumDefault < basicDefault) warnings.push({ categoryKey: "default", period, professional: basicDefault, businessPlus: premiumDefault });
    for (const categoryKey of accountCategoryKeys) {
      const professional = effectiveCategoryPrice(basicDefault, draft[categoryPriceKey("basic", categoryKey, period)]);
      const businessPlus = effectiveCategoryPrice(premiumDefault, draft[categoryPriceKey("premium", categoryKey, period)]);
      if (professional === undefined || businessPlus === undefined || businessPlus >= professional) continue;
      if (basicDefault !== undefined && premiumDefault !== undefined && premiumDefault < basicDefault && professional === basicDefault && businessPlus === premiumDefault) continue;
      warnings.push({ categoryKey, period, professional, businessPlus });
    }
  }
  return warnings;
}

export type PlanCustomerBreakdown = { total: number; byCategory: Record<AccountCategoryKey, number>; noType: number; needsReview: number };

/** Active customers on a plan, by website category. */
export function customerBreakdown(pricing: AdminCategoryPricing, planKey: string): PlanCustomerBreakdown {
  const breakdown: PlanCustomerBreakdown = { total: 0, byCategory: { restaurant: 0, "cafe-bakery": 0, personal: 0, "e-commerce": 0 }, noType: 0, needsReview: 0 };
  for (const row of pricing.customerCounts) {
    if (row.planKey !== planKey) continue;
    breakdown.total += row.customers;
    if (row.categoryKey) breakdown.byCategory[row.categoryKey] += row.customers;
    else if (row.needsReview) breakdown.needsReview += row.customers;
    else breakdown.noType += row.customers;
  }
  return breakdown;
}

export const categoryLabel = (key: AccountCategoryKey) => ACCOUNT_CATEGORY_LABELS[key];
