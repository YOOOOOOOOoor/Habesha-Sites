import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { createWebsite } from "../websites/websiteService.js";
import {
  accountCategoryOfTemplate,
  assertTemplateCategoryForNewWebsite,
  assertTemplateCategoryForTemplateChange,
  isCheckoutPeriodEnabled,
  listWebsiteTypePrices,
  quoteCustomerPrice,
  selectEffectiveAmount,
} from "./accountCategoryService.js";
import { createPaymentRequest, listCustomerPaymentPrices, reviewPaymentRequest } from "./paymentService.js";
import { createCustomerPlanChangeRequest } from "./subscriptionService.js";

const customerId = "00000000-0000-4000-8000-000000000001";
const adminId = "00000000-0000-4000-8000-000000000002";
const changeId = "00000000-0000-4000-8000-000000000003";
const priceId = "00000000-0000-4000-8000-000000000004";
const receiptId = "00000000-0000-4000-8000-000000000005";
const paymentId = "00000000-0000-4000-8000-000000000006";
const versionId = "00000000-0000-4000-8000-000000000007";
const categoryPriceId = "00000000-0000-4000-8000-000000000008";
const websiteId = "00000000-0000-4000-8000-000000000009";

type Handler = (sql: string, values?: unknown[]) => Record<string, unknown>[];
function poolFor(handler: Handler) {
  const statements: string[] = [];
  const parameters: Array<unknown[] | undefined> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      statements.push(sql.trim());
      parameters.push(values);
      const rows = handler(sql.trim(), values);
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, client, statements, parameters };
}

const accountRow = (category: string | null, extra: Record<string, unknown> = {}) => ({
  category_key: category, chosen_at: category ? new Date("2026-12-01T00:00:00Z") : null, category_changes: [], source: "migration",
  needs_review: category === null, review_categories: [], ...extra,
});

// ---- Category price lookup and fallback ----

test("an empty category price falls back to the plan's default price", () => {
  assert.deepEqual(selectEffectiveAmount(250, null), { amount: 250, priceSource: "default" });
  assert.deepEqual(selectEffectiveAmount(250, undefined), { amount: 250, priceSource: "default" });
  assert.deepEqual(selectEffectiveAmount(250, "0.00"), { amount: 250, priceSource: "default" }, "a zero category price is not a price");
  assert.deepEqual(selectEffectiveAmount(250, "320.00"), { amount: 320, priceSource: "category" });
});

test("category price lookup uses plan x account category x billing period", async () => {
  const mock = poolFor((sql) => {
    if (sql.includes("FROM public.customer_account_categories")) return [accountRow("restaurant")];
    if (sql.includes("FROM public.customer_plan_category_prices")) return [{ id: categoryPriceId, amount: "480.00" }];
    return [];
  });
  const quote = await quoteCustomerPrice(mock.client, { customerId, planKey: "basic", billingPeriod: "monthly", defaultAmount: 300 });
  assert.deepEqual(quote, { amount: 480, defaultAmount: 300, priceSource: "category", accountCategoryKey: "restaurant", categoryPriceId });
  const lookup = mock.statements.findIndex((sql) => sql.includes("FROM public.customer_plan_category_prices"));
  assert.deepEqual(mock.parameters[lookup], ["basic", "restaurant", "monthly"]);
});

test("accounts without a category, or waiting for review, pay the default price", async () => {
  const none = poolFor(() => []);
  assert.deepEqual(await quoteCustomerPrice(none.client, { customerId, planKey: "basic", billingPeriod: "annual", defaultAmount: 3000 }), { amount: 3000, defaultAmount: 3000, priceSource: "default", accountCategoryKey: null, categoryPriceId: null });
  const review = poolFor((sql) => sql.includes("FROM public.customer_account_categories") ? [accountRow(null, { review_categories: ["restaurant", "personal"] })] : [{ id: categoryPriceId, amount: "999.00" }]);
  const quote = await quoteCustomerPrice(review.client, { customerId, planKey: "basic", billingPeriod: "annual", defaultAmount: 3000 });
  assert.equal(quote.amount, 3000);
  assert.equal(review.statements.some((sql) => sql.includes("customer_plan_category_prices")), false, "accounts under review keep their current pricing");
});

test("an unset category price falls back to the default even when the account has a category", async () => {
  const mock = poolFor((sql) => {
    if (sql.includes("FROM public.customer_account_categories")) return [accountRow("cafe-bakery")];
    if (sql.includes("FROM public.customer_plan_category_prices")) return [{ id: categoryPriceId, amount: null }];
    return [];
  });
  const quote = await quoteCustomerPrice(mock.client, { customerId, planKey: "premium", billingPeriod: "annual", defaultAmount: 6000 });
  assert.equal(quote.amount, 6000);
  assert.equal(quote.priceSource, "default");
  assert.equal(quote.categoryPriceId, null);
  assert.equal(quote.accountCategoryKey, "cafe-bakery");
});

test("customer price list shows the account's category prices with the default beside them", async () => {
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT price.id,price.plan_key")) return [
      { id: priceId, plan_key: "basic", currency: "ETB", billing_period: "monthly", amount: "300.00", monthly_checkout_enabled: false, annual_checkout_enabled: true },
      { id: versionId, plan_key: "basic", currency: "ETB", billing_period: "annual", amount: "3000.00", monthly_checkout_enabled: false, annual_checkout_enabled: true },
    ];
    if (sql.includes("FROM public.customer_account_categories")) return [accountRow("e-commerce")];
    if (sql.startsWith("SELECT id,plan_key,billing_period,amount FROM public.customer_plan_category_prices")) return [{ id: categoryPriceId, plan_key: "basic", billing_period: "monthly", amount: "450.00" }];
    return [];
  });
  const { prices } = await listCustomerPaymentPrices(mock.getPool, customerId);
  assert.deepEqual(prices.map((price) => [price.billingPeriod, price.amount, price.defaultAmount, price.priceSource, price.checkoutAvailable]), [["monthly", 450, 300, "category", false], ["annual", 3000, 3000, "default", true]]);
  const anonymous = await listCustomerPaymentPrices(mock.getPool);
  assert.equal(anonymous.prices[0]?.amount, 300, "without a customer the list keeps today's default prices");
});

// ---- Per-period checkout availability ----

test("checkout availability is separate for monthly and yearly", () => {
  const plan = { monthly_checkout_enabled: false, annual_checkout_enabled: true };
  assert.equal(isCheckoutPeriodEnabled(plan, "monthly"), false);
  assert.equal(isCheckoutPeriodEnabled(plan, "annual"), true);
  assert.equal(isCheckoutPeriodEnabled(plan, "yearly"), true);
  assert.equal(isCheckoutPeriodEnabled({}, "monthly"), true, "missing flags mean available");
  assert.equal(isCheckoutPeriodEnabled(plan, "manual"), false);
});

// ---- Server-side price on payment requests (plan changes and renewals) ----

function paymentPool(options: { requestType: "plan_change" | "renewal"; billingPeriod?: string; monthlyCheckout?: boolean; category?: string | null; categoryAmount?: string | null }) {
  let inserted: unknown[] | undefined;
  const period = options.billingPeriod ?? "monthly";
  const mock = poolFor((sql, values) => {
    if (sql.startsWith("SELECT requested_plan_key")) return [{ requested_plan_key: "basic", status: "awaiting_payment", request_type: options.requestType }];
    if (sql.startsWith("SELECT subscription.customer_id")) return [{ cancel_at_period_end: false, scheduled_downgrade_plan_key: null, scheduled_downgrade_applied_at: null, renewal_billing_period: period, current_billing_period: period }];
    if (sql.startsWith("SELECT price.id,price.plan_key,price.billing_period")) return [{ id: priceId, plan_key: "basic", billing_period: period, amount: "300.00", currency: "ETB", current_price_version_id: versionId, monthly_checkout_enabled: options.monthlyCheckout ?? true, annual_checkout_enabled: true }];
    if (sql.includes("FROM public.customer_account_categories")) return options.category === undefined ? [] : [accountRow(options.category)];
    if (sql.includes("FROM public.customer_plan_category_prices")) return [{ id: categoryPriceId, amount: options.categoryAmount ?? null }];
    if (sql.startsWith("SELECT 1 FROM public.payment_accounts")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT id FROM public.payment_receipts")) return [{ id: receiptId }];
    if (sql.startsWith("INSERT INTO public.customer_payment_requests")) {
      inserted = values;
      return [{ id: paymentId, plan_change_request_id: changeId, plan_key: "basic", price_id: priceId, billing_period: period, amount: String(values?.[6]), currency: "ETB", method: "cbe", transaction_reference: "TRX-12345", receipt_id: receiptId, status: "pending", submitted_at: new Date("2026-12-01T00:00:00Z"), reviewed_by_user_id: null, reviewed_at: null, rejection_reason: null, pricing_snapshot: JSON.parse(String(values?.[11])), account_category_key: values?.[12] }];
    }
    return [];
  });
  return { ...mock, inserted: () => inserted };
}

test("payment requests are priced by the server from the account's category, never by the client", async () => {
  const mock = paymentPool({ requestType: "plan_change", category: "restaurant", categoryAmount: "420.00" });
  // The client can only name a price row; the request body has no amount field at all.
  const result = await createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "TRX-12345", receiptId }, customerId, mock.getPool);
  assert.equal(result.amount, 420);
  assert.equal(mock.inserted()?.[6], 420, "stored amount is the category price");
  assert.equal(mock.inserted()?.[12], "restaurant", "category is stored with the payment request");
  assert.equal(mock.inserted()?.[13], categoryPriceId);
  assert.equal(result.accountCategoryKey, "restaurant");
  assert.equal(result.pricingSnapshot?.defaultAmount, 300);
  assert.equal(result.pricingSnapshot?.priceSource, "category");
  assert.equal(result.pricingSnapshot?.originalAmount, 420);
});

test("renewal payment requests are priced from the account's category too", async () => {
  const mock = paymentPool({ requestType: "renewal", billingPeriod: "annual", category: "personal", categoryAmount: "2500.00" });
  const result = await createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "telebirr", transactionReference: "RENEW-1234", receiptId }, customerId, mock.getPool);
  assert.equal(result.amount, 2500);
  assert.equal(mock.inserted()?.[12], "personal");
});

test("without a category price the payment request keeps today's price", async () => {
  const mock = paymentPool({ requestType: "plan_change", category: "cafe-bakery", categoryAmount: null });
  const result = await createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "TRX-22222", receiptId }, customerId, mock.getPool);
  assert.equal(result.amount, 300);
  assert.equal(mock.inserted()?.[13], null);
  assert.equal(result.pricingSnapshot?.priceSource, "default");
});

test("a new purchase is refused when checkout is closed for its billing period, but a renewal still goes through", async () => {
  const closed = paymentPool({ requestType: "plan_change", monthlyCheckout: false });
  await assert.rejects(createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "TRX-33333", receiptId }, customerId, closed.getPool), (error: unknown) => error instanceof ApiError && error.code === "CHECKOUT_PERIOD_UNAVAILABLE");
  assert.equal(closed.inserted(), undefined);
  const renewal = paymentPool({ requestType: "renewal", monthlyCheckout: false });
  const result = await createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "TRX-44444", receiptId }, customerId, renewal.getPool);
  assert.equal(result.status, "pending");
});

// ---- Server-side price on plan requests ----

function planRequestPool(options: { requestedPlan: string; amount: string; category?: string; categoryAmount?: string | null; monthly?: boolean; annual?: boolean }) {
  const createdAt = new Date("2026-12-01T00:00:00Z");
  return poolFor((sql, values) => {
    if (sql.startsWith("SELECT acquisition_type,subscription_state")) return [{ acquisition_type: "self_signup", subscription_state: "active", subscription_plan_key: "legacy_free", subscription_started_at: null, subscription_expires_at: null, trial_state: "none", trial_started_at: null, trial_expires_at: null, trial_ended_at: null, trial_duration_seconds: null, trial_plan_key: null, trial_configuration_version_id: null, lifecycle_suspended: false, account_suspended: false }];
    if (sql.startsWith("SELECT assignment.plan_key")) return [{ plan_key: "legacy_free" }];
    if (sql.startsWith("SELECT price.amount")) return [{ amount: options.amount, billing_period: "annual", monthly_checkout_enabled: options.monthly ?? true, annual_checkout_enabled: options.annual ?? true }];
    if (sql.includes("FROM public.customer_account_categories")) return options.category ? [accountRow(options.category)] : [];
    if (sql.includes("FROM public.customer_plan_category_prices")) return [{ id: categoryPriceId, amount: options.categoryAmount ?? null }];
    if (sql.startsWith("INSERT INTO public.customer_plan_change_requests")) return [{ id: values?.[0], current_plan_key: "legacy_free", requested_plan_key: values?.[3], status: values?.[6], request_type: values?.[4], message: null, created_at: createdAt, decided_at: null, decision_reason: null, cancelled_at: null, closed_at: null, close_reason: null }];
    return [];
  });
}

test("a plan request is priced from the account's category: a category price on Essential means payment is needed", async () => {
  const mock = planRequestPool({ requestedPlan: "free", amount: "0.00", category: "restaurant", categoryAmount: "150.00" });
  const result = await createCustomerPlanChangeRequest(customerId, "free", undefined, mock.getPool);
  assert.equal(result.status, "awaiting_payment");
  assert.equal(mock.statements.some((sql) => sql.startsWith("UPDATE public.customer_plan_assignments")), false);
});

test("a plan request is refused when checkout is closed for both billing periods", async () => {
  const mock = planRequestPool({ requestedPlan: "basic", amount: "300.00", monthly: false, annual: false });
  await assert.rejects(createCustomerPlanChangeRequest(customerId, "basic", undefined, mock.getPool), (error: unknown) => error instanceof ApiError && error.code === "PLAN_CHECKOUT_UNAVAILABLE");
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT INTO public.customer_plan_change_requests")), false);
});

// ---- Price lock ----

test("approving a payment uses the price saved at submission, even if category prices changed since", async () => {
  let status = "pending";
  const saved = { id: paymentId, plan_change_request_id: changeId, customer_id: customerId, plan_key: "basic", price_id: priceId, billing_period: "annual", amount: "2800.00", currency: "ETB", method: "cbe", transaction_reference: "TRX-12345", receipt_id: receiptId, status: "pending", submitted_at: new Date("2026-11-01T00:00:00Z"), reviewed_by_user_id: null, reviewed_at: null, rejection_reason: null, pricing_snapshot: null, account_category_key: "restaurant" };
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...saved, status }];
    if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [{ customer_id: customerId, status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "basic", request_type: "plan_change" }];
    if (sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments")) return [{ plan_key: "free" }];
    if (sql.startsWith("SELECT 1 FROM public.customer_plans") || sql.startsWith("SELECT 1 FROM public.customer_plan_prices")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT subscription_state,subscription_started_at")) return [{ subscription_state: "awaiting_payment", subscription_started_at: null, subscription_expires_at: null }];
    if (sql.startsWith("SELECT clock_timestamp()")) return [{ verified_at: new Date("2026-12-01T00:00:00Z") }];
    if (sql.startsWith("INSERT INTO public.customer_subscription_events")) return [{ id: "event-id" }];
    if (sql.startsWith("INSERT INTO public.customer_subscriptions")) return [{ id: "subscription-id", current_period_id: null }];
    if (sql.startsWith("SELECT version.id,version.display_name")) return [{ id: "configuration-id", display_name: "Professional", feature_snapshot: { website_limit: 5 } }];
    if (sql.startsWith("SELECT billing_period,price_version_id FROM public.customer_payment_requests")) return [{ billing_period: "annual", price_version_id: versionId }];
    if (sql.startsWith("SELECT coalesce(max(sequence_number)")) return [{ next_sequence: 1 }];
    if (sql.startsWith("UPDATE public.customer_payment_requests SET status='approved'")) { status = "approved"; return []; }
    return [];
  });
  const result = await reviewPaymentRequest(paymentId, adminId, "approve", undefined, mock.getPool);
  assert.equal(result.amount, 2800);
  assert.equal(result.accountCategoryKey, "restaurant");
  assert.equal(mock.statements.some((sql) => sql.includes("customer_plan_category_prices") || sql.includes("customer_account_categories")), false, "approval never re-prices a submitted payment");
  assert.equal(mock.statements.some((sql) => /UPDATE public\.customer_payment_requests SET [^;]*amount/u.test(sql)), false);
});

// ---- Template category ----

test("templates map to the four account categories", () => {
  assert.equal(accountCategoryOfTemplate("restaurant-heritage"), "restaurant");
  assert.equal(accountCategoryOfTemplate("cafe-urban"), "cafe-bakery");
  assert.equal(accountCategoryOfTemplate("personal-brand"), "personal");
  assert.equal(accountCategoryOfTemplate("ecommerce-brutalist"), "e-commerce");
  assert.equal(accountCategoryOfTemplate("interior-studio"), null, "Furniture & Interior is not an account category");
  assert.equal(accountCategoryOfTemplate("generated-sunrise-bakery"), "cafe-bakery");
  assert.equal(accountCategoryOfTemplate("generated-sunrise-bakery", "restaurant"), "restaurant");
});

test("the first website sets the account's category", async () => {
  const mock = poolFor(() => []);
  const result = await assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "cafe-bakery", confirmedCategory: "cafe-bakery", source: "customer_confirmed" });
  assert.deepEqual(result, { assigned: true, categoryKey: "cafe-bakery" });
  const insert = mock.statements.findIndex((sql) => sql.startsWith("INSERT INTO public.customer_account_categories"));
  assert.ok(insert >= 0);
  assert.deepEqual(mock.parameters[insert], [customerId, "cafe-bakery", "customer_confirmed"]);
  assert.match(mock.statements[insert]!, /'\[\]'::jsonb/u, "change history starts empty");
  assert.match(mock.statements.find((sql) => sql.includes("FROM public.customer_account_categories"))!, /FOR UPDATE/u);
});

test("a customer's first website needs the website type confirmed; an admin creating it does not", async () => {
  const mock = poolFor(() => []);
  await assert.rejects(assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "restaurant", source: "customer_confirmed" }), (error: unknown) => error instanceof ApiError && error.code === "ACCOUNT_CATEGORY_CONFIRMATION_REQUIRED");
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT")), false);
  const admin = await assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "restaurant", source: "admin" });
  assert.equal(admin.assigned, true);
  const later = poolFor((sql) => sql.includes("FROM public.customer_account_categories") ? [accountRow("restaurant")] : []);
  assert.deepEqual(await assertTemplateCategoryForNewWebsite(later.client, { customerId, templateCategory: "restaurant", source: "customer_confirmed" }), { assigned: false, categoryKey: "restaurant" }, "later websites need no confirmation");
});

test("website type prices use the category price when set, the default otherwise, and hide closed periods", async () => {
  const mock = poolFor((sql) => {
    if (sql.includes("FROM public.customer_plan_prices")) return [
      { plan_key: "basic", display_name: "Professional", billing_period: "annual", amount: "7500.00", monthly_checkout_enabled: true, annual_checkout_enabled: false },
      { plan_key: "basic", display_name: "Professional", billing_period: "monthly", amount: "750.00", monthly_checkout_enabled: true, annual_checkout_enabled: false },
    ];
    if (sql.includes("FROM public.customer_plan_category_prices")) return [{ plan_key: "basic", category_key: "cafe-bakery", billing_period: "monthly", amount: "650.00" }, { plan_key: "basic", category_key: "restaurant", billing_period: "monthly", amount: null }];
    return [];
  });
  const types = await listWebsiteTypePrices(mock.client);
  assert.deepEqual(types.map((type) => type.categoryKey), ["restaurant", "cafe-bakery", "personal", "e-commerce"]);
  assert.deepEqual(types.find((type) => type.categoryKey === "cafe-bakery")?.plans, [{ planKey: "basic", planName: "Professional", monthly: 650, annual: null }]);
  assert.deepEqual(types.find((type) => type.categoryKey === "restaurant")?.plans, [{ planKey: "basic", planName: "Professional", monthly: 750, annual: null }]);
});

test("website creation rejects a template from another category", async () => {
  const mock = poolFor((sql) => sql.includes("FROM public.customer_account_categories") ? [accountRow("restaurant")] : []);
  await assert.rejects(assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "e-commerce", source: "customer_confirmed" }), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_CATEGORY_MISMATCH" && error.statusCode === 422);
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT")), false);
  const same = await assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "restaurant", source: "customer_confirmed" });
  assert.equal(same.assigned, false);
});

test("website creation rejects a confirmed category that does not match the template", async () => {
  const mock = poolFor(() => []);
  await assert.rejects(assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "personal", confirmedCategory: "restaurant", source: "customer_confirmed" }), (error: unknown) => error instanceof ApiError && error.code === "ACCOUNT_CATEGORY_MISMATCH");
  await assert.rejects(assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: null, source: "admin" }), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_CATEGORY_UNAVAILABLE");
});

test("accounts waiting for review can only add websites in categories they already have", async () => {
  const mock = poolFor((sql) => sql.includes("FROM public.customer_account_categories") ? [accountRow(null, { review_categories: ["restaurant", "personal"] })] : []);
  assert.equal((await assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "personal", source: "customer_confirmed" })).assigned, false);
  await assert.rejects(assertTemplateCategoryForNewWebsite(mock.client, { customerId, templateCategory: "e-commerce", source: "customer_confirmed" }), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_CATEGORY_MISMATCH");
});

test("the website creation endpoint service rejects another category before anything is written", async () => {
  const mock = poolFor((sql) => {
    if (sql.includes("FROM public.users WHERE id = $1 AND platform_role = 'client'")) return [{ id: customerId }];
    if (sql.startsWith("SELECT is_visible FROM public.platform_template_visibility")) return [{ is_visible: true }];
    if (sql.includes("FROM public.customer_account_categories")) return [accountRow("restaurant")];
    return [];
  });
  await assert.rejects(
    createWebsite({ slug: "second-site", businessName: "Shop", description: "A store.", catalogTemplateId: "ecommerce-brutalist" }, customerId, mock.getPool, customerId, async () => undefined),
    (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_CATEGORY_MISMATCH",
  );
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT INTO public.websites")), false);
  assert.equal(mock.statements.at(-1), "ROLLBACK");
});

test("changing a template stays inside the account's category; switching within it is allowed", async () => {
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT user_id FROM public.website_memberships")) return [{ user_id: customerId }];
    if (sql.includes("FROM public.customer_account_categories")) return [accountRow("e-commerce")];
    return [];
  });
  await assert.rejects(assertTemplateCategoryForTemplateChange(mock.client, { websiteId, currentCategory: "e-commerce", requestedCategory: "cafe-bakery" }), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_CATEGORY_MISMATCH");
  await assertTemplateCategoryForTemplateChange(mock.client, { websiteId, currentCategory: "e-commerce", requestedCategory: "e-commerce" });
});

test("a website without an owner category keeps its current category when its template changes", async () => {
  const mock = poolFor(() => []);
  await assertTemplateCategoryForTemplateChange(mock.client, { websiteId, currentCategory: "cafe-bakery", requestedCategory: "cafe-bakery" });
  await assert.rejects(assertTemplateCategoryForTemplateChange(mock.client, { websiteId, currentCategory: "cafe-bakery", requestedCategory: "restaurant" }), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_CATEGORY_MISMATCH");
});
