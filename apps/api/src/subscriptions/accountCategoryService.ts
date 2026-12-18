import {
  ACCOUNT_CATEGORY_LABELS,
  AccountCategoryChangeSchema,
  AccountCategoryKeySchema,
  accountCategoryForBuiltInTemplate,
  accountCategoryForTemplateCategory,
  GeneratedTemplateIdSchema,
  type AccountCategoryKey,
  type CustomerAccountCategory,
  type PriceSource,
  type WebsiteTypePrices,
} from "@habesha/contracts";
import type { DatabaseQueryExecutor } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";

type Executor = Pick<DatabaseQueryExecutor, "query">;
type AccountCategoryRow = {
  category_key: string | null; chosen_at: Date | string | null; category_changes: unknown; source: string | null;
  needs_review: boolean | null; review_categories: string[] | null;
};

const iso = (value: Date | string | null) => value === null ? null : new Date(value).toISOString();

function toAccountCategory(row: AccountCategoryRow): CustomerAccountCategory {
  const changes = Array.isArray(row.category_changes) ? row.category_changes.flatMap((entry) => {
    const parsed = AccountCategoryChangeSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  }) : [];
  const source = row.source === "customer_confirmed" || row.source === "admin" || row.source === "migration" ? row.source : null;
  return {
    categoryKey: accountCategoryForTemplateCategory(row.category_key),
    chosenAt: iso(row.chosen_at),
    changes,
    source,
    needsReview: row.needs_review === true,
    reviewCategories: (row.review_categories ?? []).flatMap((key) => { const parsed = AccountCategoryKeySchema.safeParse(key); return parsed.success ? [parsed.data] : []; }),
  };
}

/** The account's category, or null when the account has none yet (no websites). */
export async function readAccountCategory(executor: Executor, customerId: string, options: { lock?: boolean } = {}): Promise<CustomerAccountCategory | null> {
  const result = await executor.query<AccountCategoryRow>(
    `SELECT category_key,chosen_at,category_changes,source,needs_review,review_categories
     FROM public.customer_account_categories WHERE customer_id=$1${options.lock ? " FOR UPDATE" : ""}`,
    [customerId],
  );
  const row = result.rows[0];
  return row ? toAccountCategory(row) : null;
}

/** A category price applies only when an admin has set it; otherwise the plan's default price is used. */
export function selectEffectiveAmount(defaultAmount: number, categoryAmount: number | string | null | undefined): { amount: number; priceSource: PriceSource } {
  const category = categoryAmount === null || categoryAmount === undefined ? null : Number(categoryAmount);
  return category !== null && Number.isFinite(category) && category > 0
    ? { amount: category, priceSource: "category" }
    : { amount: defaultAmount, priceSource: "default" };
}

export type CustomerPriceQuote = {
  amount: number;
  defaultAmount: number;
  priceSource: PriceSource;
  accountCategoryKey: AccountCategoryKey | null;
  categoryPriceId: string | null;
};

/**
 * The server's price for one plan and billing period for this customer: plan x account category x period.
 * Accounts without a category, or still waiting for admin review, pay the default plan price.
 */
export async function quoteCustomerPrice(
  executor: Executor,
  input: { customerId: string; planKey: string; billingPeriod: string; defaultAmount: number },
): Promise<CustomerPriceQuote> {
  const account = await readAccountCategory(executor, input.customerId);
  const accountCategoryKey = account?.categoryKey ?? null;
  if (!accountCategoryKey) return { amount: input.defaultAmount, defaultAmount: input.defaultAmount, priceSource: "default", accountCategoryKey: null, categoryPriceId: null };
  const price = await executor.query<{ id: string; amount: string | number | null }>(
    `SELECT id,amount FROM public.customer_plan_category_prices
     WHERE plan_key=$1 AND category_key=$2 AND billing_period=$3 AND currency='ETB' FOR SHARE`,
    [input.planKey, accountCategoryKey, input.billingPeriod],
  );
  const row = price.rows[0];
  const effective = selectEffectiveAmount(input.defaultAmount, row?.amount);
  return {
    amount: effective.amount,
    defaultAmount: input.defaultAmount,
    priceSource: effective.priceSource,
    accountCategoryKey,
    categoryPriceId: effective.priceSource === "category" ? row!.id : null,
  };
}

/** Category prices for one account category, keyed by "planKey:billingPeriod". */
export async function readCategoryPrices(executor: Executor, categoryKey: AccountCategoryKey): Promise<Map<string, { id: string; amount: number | null }>> {
  const result = await executor.query<{ id: string; plan_key: string; billing_period: string; amount: string | number | null }>(
    "SELECT id,plan_key,billing_period,amount FROM public.customer_plan_category_prices WHERE category_key=$1 AND currency='ETB'",
    [categoryKey],
  );
  return new Map(result.rows.map((row) => [`${row.plan_key}:${row.billing_period}`, { id: String(row.id), amount: row.amount === null ? null : Number(row.amount) }]));
}

/** Whether a new purchase may use this billing period. Columns that are absent (older rows) count as available. */
export function isCheckoutPeriodEnabled(plan: { monthly_checkout_enabled?: unknown; annual_checkout_enabled?: unknown }, billingPeriod: string): boolean {
  if (billingPeriod === "monthly") return plan.monthly_checkout_enabled !== false;
  if (billingPeriod === "annual" || billingPeriod === "yearly") return plan.annual_checkout_enabled !== false;
  return false;
}

/**
 * The account category of a catalog template. Built-in templates use a fixed mapping; generated templates
 * use their stored category (generated rows without a category are Café & Bakery, as in 0071).
 */
export function accountCategoryOfTemplate(catalogTemplateId: string | null | undefined, generatedCategory?: string | null): AccountCategoryKey | null {
  if (!catalogTemplateId) return null;
  if (GeneratedTemplateIdSchema.safeParse(catalogTemplateId).success) return accountCategoryForTemplateCategory(generatedCategory ?? "cafe-bakery");
  return accountCategoryForBuiltInTemplate(catalogTemplateId);
}

function mismatch(allowed: AccountCategoryKey | readonly AccountCategoryKey[]): ApiError {
  const list = (Array.isArray(allowed) ? allowed : [allowed]) as AccountCategoryKey[];
  const names = list.map((key) => ACCOUNT_CATEGORY_LABELS[key]).join(" or ");
  return new ApiError(422, "TEMPLATE_CATEGORY_MISMATCH", `This account is set up for ${names} websites. Choose a ${names} template.`);
}

/**
 * Website creation for a customer account: the template must belong to the account's category.
 * The first website sets the account's category. Accounts waiting for admin review may only use
 * categories they already have.
 */
export async function assertTemplateCategoryForNewWebsite(
  executor: Executor,
  input: { customerId: string; templateCategory: AccountCategoryKey | null; confirmedCategory?: AccountCategoryKey; source: "customer_confirmed" | "admin" },
): Promise<{ assigned: boolean; categoryKey: AccountCategoryKey }> {
  if (!input.templateCategory) throw new ApiError(422, "TEMPLATE_CATEGORY_UNAVAILABLE", "This template does not belong to a website category that accounts can use.");
  if (input.confirmedCategory && input.confirmedCategory !== input.templateCategory) {
    throw new ApiError(422, "ACCOUNT_CATEGORY_MISMATCH", `The chosen template is a ${ACCOUNT_CATEGORY_LABELS[input.templateCategory]} template, not ${ACCOUNT_CATEGORY_LABELS[input.confirmedCategory]}.`);
  }
  const account = await readAccountCategory(executor, input.customerId, { lock: true });
  if (account?.categoryKey) {
    if (account.categoryKey !== input.templateCategory) throw mismatch(account.categoryKey);
    return { assigned: false, categoryKey: account.categoryKey };
  }
  if (account?.needsReview) {
    if (!account.reviewCategories.includes(input.templateCategory)) {
      if (account.reviewCategories.length) throw mismatch(account.reviewCategories);
      throw new ApiError(409, "ACCOUNT_CATEGORY_REVIEW_PENDING", "This account's website category is being reviewed. Contact support to add another website.");
    }
    return { assigned: false, categoryKey: input.templateCategory };
  }
  if (input.source === "customer_confirmed" && !input.confirmedCategory) {
    throw new ApiError(422, "ACCOUNT_CATEGORY_CONFIRMATION_REQUIRED", "Confirm your website type before creating your first website. It can't be changed later.");
  }
  await executor.query(
    `INSERT INTO public.customer_account_categories(customer_id,category_key,chosen_at,category_changes,source)
     VALUES($1,$2,clock_timestamp(),'[]'::jsonb,$3) ON CONFLICT (customer_id) DO NOTHING`,
    [input.customerId, input.templateCategory, input.source],
  );
  return { assigned: true, categoryKey: input.templateCategory };
}

/**
 * Changing a website's template: the new template must stay in the account's category (free within it).
 * Without an account category (no owner, or an account under review), the website keeps its current category.
 */
export async function assertTemplateCategoryForTemplateChange(
  executor: Executor,
  input: { websiteId: string; currentCategory: AccountCategoryKey | null; requestedCategory: AccountCategoryKey | null },
): Promise<void> {
  if (!input.requestedCategory) throw new ApiError(422, "TEMPLATE_CATEGORY_UNAVAILABLE", "This template does not belong to a website category that accounts can use.");
  const owner = await executor.query<{ user_id: string }>(
    "SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner' ORDER BY created_at LIMIT 1",
    [input.websiteId],
  );
  const ownerId = owner.rows[0]?.user_id;
  const account = ownerId ? await readAccountCategory(executor, ownerId) : null;
  const allowed = account?.categoryKey ?? input.currentCategory;
  if (allowed && allowed !== input.requestedCategory) throw mismatch(allowed);
}

/**
 * Plan prices for every website type, for the customer's website type step. Uses the same rules as
 * checkout: active, public plans with a purchasable ETB price; a category price replaces the default
 * when set; a period whose checkout is turned off is shown as unavailable (null).
 */
export async function listWebsiteTypePrices(executor: Executor): Promise<WebsiteTypePrices[]> {
  const base = await executor.query<{ plan_key: string; display_name: string; billing_period: "monthly" | "annual"; amount: string; monthly_checkout_enabled: boolean; annual_checkout_enabled: boolean }>(
    `SELECT price.plan_key,plan.display_name,price.billing_period,price.amount,plan.monthly_checkout_enabled,plan.annual_checkout_enabled
     FROM public.customer_plan_prices price
     JOIN public.customer_plans plan USING(plan_key)
     JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable
     WHERE price.is_active AND plan.is_active AND plan.is_public AND price.amount > 0 AND price.currency='ETB'
       AND price.billing_period IN ('monthly','annual') AND price.plan_key IN ('free','basic','premium')
     ORDER BY CASE price.plan_key WHEN 'free' THEN 0 WHEN 'basic' THEN 1 ELSE 2 END, price.billing_period`);
  const category = await executor.query<{ plan_key: string; category_key: string; billing_period: string; amount: string | null }>(
    "SELECT plan_key,category_key,billing_period,amount FROM public.customer_plan_category_prices WHERE currency='ETB'");
  const categoryAmount = new Map(category.rows.map((row) => [`${row.plan_key}:${row.category_key}:${row.billing_period}`, row.amount]));
  return AccountCategoryKeySchema.options.map((categoryKey) => {
    const plans = new Map<string, WebsiteTypePrices["plans"][number]>();
    for (const row of base.rows) {
      const planKey = row.plan_key as WebsiteTypePrices["plans"][number]["planKey"];
      const plan = plans.get(planKey) ?? { planKey, planName: row.display_name, monthly: null, annual: null };
      if (isCheckoutPeriodEnabled(row, row.billing_period)) {
        plan[row.billing_period] = selectEffectiveAmount(Number(row.amount), categoryAmount.get(`${planKey}:${categoryKey}:${row.billing_period}`)).amount;
      }
      plans.set(planKey, plan);
    }
    return { categoryKey, plans: [...plans.values()].filter((plan) => plan.monthly !== null || plan.annual !== null) };
  });
}
