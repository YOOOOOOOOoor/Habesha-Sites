import {
  AccountCategoryKeySchema,
  type AccountCategoryKey,
  type AdminAccountCategoryReviewResolution,
  type AdminCategoryPricesUpdate,
  type AdminCategoryPricing,
  type AdminCustomerAccountCategory,
  type AdminPlanCheckoutUpdate,
} from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { readAccountCategory } from "./accountCategoryService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type CategoryPricedPlanKey = "free" | "basic" | "premium";

const iso = (value: Date | string) => new Date(value).toISOString();
const amountOrNull = (value: unknown) => value === null || value === undefined ? null : Number(value);
const categoryOrNull = (value: unknown): AccountCategoryKey | null => {
  const parsed = AccountCategoryKeySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** Category prices, monthly/yearly checkout availability, active customers by category, and recent price changes. */
export async function listAdminCategoryPricing(getPool: GetPool): Promise<AdminCategoryPricing> {
  return withTransaction(async (tx) => {
    const [prices, checkout, counts, audit] = await Promise.all([
      tx.query<{ id: string; plan_key: CategoryPricedPlanKey; category_key: string; billing_period: "monthly" | "annual"; currency: "ETB"; amount: string | null; updated_at: Date }>(
        `SELECT id,plan_key,category_key,billing_period,currency,amount,updated_at FROM public.customer_plan_category_prices
         WHERE currency='ETB' ORDER BY plan_key,category_key,billing_period`),
      tx.query<{ plan_key: CategoryPricedPlanKey; monthly_checkout_enabled: boolean; annual_checkout_enabled: boolean }>(
        `SELECT plan_key,monthly_checkout_enabled,annual_checkout_enabled FROM public.customer_plans WHERE plan_key IN ('free','basic','premium') ORDER BY plan_key`),
      tx.query<{ plan_key: string; category_key: string | null; needs_review: boolean; customers: string }>(
        `SELECT assignment.plan_key, account.category_key, COALESCE(account.needs_review,false) needs_review, count(*) customers
         FROM public.customer_plan_assignments assignment
         JOIN public.users customer ON customer.id=assignment.user_id AND customer.platform_role='client' AND customer.is_active
         LEFT JOIN public.customer_account_categories account ON account.customer_id=assignment.user_id
         GROUP BY assignment.plan_key, account.category_key, COALESCE(account.needs_review,false)`),
      tx.query<{ id: string; plan_key: CategoryPricedPlanKey; category_key: string; billing_period: "monthly" | "annual"; previous_amount: string | null; new_amount: string | null; reason: string; admin_name: string | null; occurred_at: Date }>(
        `SELECT event.id,price.plan_key,price.category_key,price.billing_period,event.previous_amount,event.new_amount,event.reason,admin.display_name admin_name,event.occurred_at
         FROM public.customer_plan_category_price_audit_events event
         JOIN public.customer_plan_category_prices price ON price.id=event.category_price_id
         LEFT JOIN public.users admin ON admin.id=event.admin_user_id
         ORDER BY event.occurred_at DESC, event.id DESC LIMIT 100`),
    ]);
    return {
      prices: prices.rows.flatMap((row) => {
        const categoryKey = categoryOrNull(row.category_key);
        return categoryKey ? [{ id: row.id, planKey: row.plan_key, categoryKey, billingPeriod: row.billing_period, currency: "ETB" as const, amount: amountOrNull(row.amount), updatedAt: iso(row.updated_at) }] : [];
      }),
      checkout: checkout.rows.map((row) => ({ planKey: row.plan_key, monthlyCheckoutEnabled: row.monthly_checkout_enabled, annualCheckoutEnabled: row.annual_checkout_enabled })),
      customerCounts: counts.rows.map((row) => ({ planKey: row.plan_key, categoryKey: categoryOrNull(row.category_key), needsReview: row.needs_review, customers: Number(row.customers) })),
      audit: audit.rows.flatMap((row) => {
        const categoryKey = categoryOrNull(row.category_key);
        return categoryKey ? [{ id: row.id, planKey: row.plan_key, categoryKey, billingPeriod: row.billing_period, previousAmount: amountOrNull(row.previous_amount), newAmount: amountOrNull(row.new_amount), reason: row.reason, adminName: row.admin_name, occurredAt: iso(row.occurred_at) }] : [];
      }),
    };
  }, getPool);
}

/**
 * Saves category prices. An empty amount (null) means the category uses the plan's default price.
 * Only rows whose amount changes are written, each with an audit event. New prices apply to new
 * payment requests and renewals; existing payment requests keep the price stored at submission.
 */
export async function updateAdminCategoryPrices(getPool: GetPool, adminId: string, input: AdminCategoryPricesUpdate) {
  const seen = new Set<string>();
  for (const price of input.prices) {
    const key = `${price.planKey}:${price.categoryKey}:${price.billingPeriod}`;
    if (seen.has(key)) throw new ApiError(422, "DUPLICATE_CATEGORY_PRICE", "Each plan, category and billing period can appear only once.");
    seen.add(key);
  }
  return withTransaction(async (tx) => {
    let changed = 0;
    for (const price of input.prices) {
      const current = await tx.query<{ id: string; amount: string | null }>(
        `SELECT id,amount FROM public.customer_plan_category_prices
         WHERE plan_key=$1 AND category_key=$2 AND billing_period=$3 AND currency='ETB' FOR UPDATE`,
        [price.planKey, price.categoryKey, price.billingPeriod]);
      const row = current.rows[0];
      if (!row) throw new ApiError(404, "CATEGORY_PRICE_NOT_FOUND", "The category price was not found.");
      const previous = amountOrNull(row.amount);
      const next = price.amount === null ? null : Math.round(price.amount * 100) / 100;
      if (previous === next) continue;
      await tx.query(
        "UPDATE public.customer_plan_category_prices SET amount=$2,updated_by_user_id=$3,updated_at=clock_timestamp() WHERE id=$1",
        [row.id, next, adminId]);
      await tx.query(
        `INSERT INTO public.customer_plan_category_price_audit_events(category_price_id,admin_user_id,previous_amount,new_amount,reason)
         VALUES($1,$2,$3,$4,$5)`,
        [row.id, adminId, previous, next, input.reason.trim()]);
      changed += 1;
    }
    return { changed };
  }, getPool);
}

/** Turns checkout on or off separately for monthly and yearly billing. Renewals are not affected. */
export async function updateAdminPlanCheckout(getPool: GetPool, adminId: string, planKey: CategoryPricedPlanKey, input: AdminPlanCheckoutUpdate) {
  return withTransaction(async (tx) => {
    const current = await tx.query<{ monthly_checkout_enabled: boolean; annual_checkout_enabled: boolean }>(
      "SELECT monthly_checkout_enabled,annual_checkout_enabled FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE", [planKey]);
    const row = current.rows[0];
    if (!row) throw new ApiError(404, "PLAN_NOT_FOUND", "The plan was not found.");
    const result = { planKey, monthlyCheckoutEnabled: input.monthlyCheckoutEnabled, annualCheckoutEnabled: input.annualCheckoutEnabled };
    if (row.monthly_checkout_enabled === input.monthlyCheckoutEnabled && row.annual_checkout_enabled === input.annualCheckoutEnabled) return { ...result, updated: false };
    await tx.query("UPDATE public.customer_plans SET monthly_checkout_enabled=$2,annual_checkout_enabled=$3 WHERE plan_key=$1",
      [planKey, input.monthlyCheckoutEnabled, input.annualCheckoutEnabled]);
    await tx.query(
      `INSERT INTO public.customer_plan_checkout_audit_events(plan_key,admin_user_id,previous_monthly_enabled,previous_annual_enabled,monthly_enabled,annual_enabled,reason)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [planKey, adminId, row.monthly_checkout_enabled, row.annual_checkout_enabled, input.monthlyCheckoutEnabled, input.annualCheckoutEnabled, input.reason.trim()]);
    return { ...result, updated: true };
  }, getPool);
}

/** The customer's website category, plus the categories of the websites they own. */
export async function getAdminCustomerAccountCategory(getPool: GetPool, customerId: string): Promise<AdminCustomerAccountCategory> {
  return withTransaction(async (tx) => {
    const customer = await tx.query("SELECT 1 FROM public.users WHERE id=$1 AND platform_role='client'", [customerId]);
    if (!customer.rows[0]) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer was not found.");
    const accountCategory = await readAccountCategory(tx, customerId);
    const owned = await tx.query<{ category_key: string | null; websites: string }>(
      `SELECT public.website_account_category(membership.website_id) category_key, count(*) websites
       FROM public.website_memberships membership WHERE membership.user_id=$1 AND membership.role='owner'
       GROUP BY 1 ORDER BY 2 DESC`, [customerId]);
    return {
      customerId,
      accountCategory,
      ownedWebsiteCategories: owned.rows.map((row) => ({ categoryKey: categoryOrNull(row.category_key), websites: Number(row.websites) })),
    };
  }, getPool);
}

/**
 * Settles the website category of an account flagged for review (websites in several categories).
 * The account then pays that category's prices from its next payment request or renewal. Its
 * existing websites are kept; new websites must use the chosen category.
 */
export async function resolveAdminAccountCategoryReview(getPool: GetPool, adminId: string, customerId: string, input: AdminAccountCategoryReviewResolution) {
  return withTransaction(async (tx) => {
    const current = await readAccountCategory(tx, customerId, { lock: true });
    if (!current?.needsReview) throw new ApiError(409, "ACCOUNT_CATEGORY_NOT_UNDER_REVIEW", "This account is not waiting for a website type decision.");
    await tx.query(
      `UPDATE public.customer_account_categories
       SET category_key=$2,chosen_at=clock_timestamp(),source='admin',needs_review=false,review_categories='{}'::text[],updated_at=clock_timestamp()
       WHERE customer_id=$1`, [customerId, input.categoryKey]);
    await tx.query(
      `INSERT INTO public.customer_account_category_audit_events(customer_id,admin_user_id,action,previous_category_key,previous_review_categories,category_key,reason)
       VALUES($1,$2,'review_resolved',$3,$4,$5,$6)`,
      [customerId, adminId, current.categoryKey, current.reviewCategories, input.categoryKey, input.reason.trim()]);
    return { customerId, accountCategory: await readAccountCategory(tx, customerId) };
  }, getPool);
}
