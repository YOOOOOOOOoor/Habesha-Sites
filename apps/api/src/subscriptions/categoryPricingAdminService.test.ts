import assert from "node:assert/strict";
import test from "node:test";
import type { QueryResult } from "pg";
import { AdminCategoryPricesUpdateSchema, AdminCategoryPricingSchema } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import {
  getAdminCustomerAccountCategory,
  listAdminCategoryPricing,
  resolveAdminAccountCategoryReview,
  updateAdminCategoryPrices,
  updateAdminPlanCheckout,
} from "./categoryPricingAdminService.js";

const adminId = "00000000-0000-4000-8000-00000000000a";
const customerId = "00000000-0000-4000-8000-00000000000b";
const priceId = "00000000-0000-4000-8000-00000000000c";
const eventId = "00000000-0000-4000-8000-00000000000d";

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
  return { getPool: () => pool, statements, parameters };
}
const writes = (statements: string[]) => statements.filter((sql) => /^(UPDATE|INSERT)/u.test(sql));

test("category pricing lists prices, per-period checkout, customers by category and recent changes", async () => {
  const mock = poolFor((sql) => {
    if (sql.includes("FROM public.customer_plan_category_prices") && sql.startsWith("SELECT id")) return [
      { id: priceId, plan_key: "basic", category_key: "cafe-bakery", billing_period: "monthly", currency: "ETB", amount: "650.00", updated_at: new Date("2026-12-01T00:00:00Z") },
      { id: eventId, plan_key: "basic", category_key: "restaurant", billing_period: "monthly", currency: "ETB", amount: null, updated_at: new Date("2026-12-01T00:00:00Z") },
    ];
    if (sql.includes("monthly_checkout_enabled,annual_checkout_enabled FROM public.customer_plans")) return [{ plan_key: "basic", monthly_checkout_enabled: true, annual_checkout_enabled: false }];
    if (sql.includes("FROM public.customer_plan_assignments")) return [
      { plan_key: "basic", category_key: "cafe-bakery", needs_review: false, customers: "2" },
      { plan_key: "basic", category_key: null, needs_review: false, customers: "1" },
      { plan_key: "basic", category_key: null, needs_review: true, customers: "1" },
    ];
    if (sql.includes("customer_plan_category_price_audit_events")) return [
      { id: eventId, plan_key: "basic", category_key: "cafe-bakery", billing_period: "monthly", previous_amount: null, new_amount: "650.00", reason: "2027 pricing", admin_name: "Admin", occurred_at: new Date("2026-12-02T00:00:00Z") },
    ];
    return [];
  });
  const result = AdminCategoryPricingSchema.parse(await listAdminCategoryPricing(mock.getPool));
  assert.equal(result.prices[0]?.amount, 650);
  assert.equal(result.prices[1]?.amount, null, "an empty category price is listed as null (uses the default)");
  assert.deepEqual(result.checkout, [{ planKey: "basic", monthlyCheckoutEnabled: true, annualCheckoutEnabled: false }]);
  assert.deepEqual(result.customerCounts.map((row) => [row.categoryKey, row.needsReview, row.customers]), [["cafe-bakery", false, 2], [null, false, 1], [null, true, 1]]);
  assert.deepEqual(result.audit.map((event) => [event.previousAmount, event.newAmount]), [[null, 650]]);
});

test("saving category prices writes only changed rows, each with an audit event", async () => {
  const current: Record<string, string | null> = { "basic:cafe-bakery:monthly": "650.00", "basic:cafe-bakery:annual": null, "premium:personal:monthly": "900.00" };
  const mock = poolFor((sql, values) => {
    if (sql.includes("FROM public.customer_plan_category_prices") && sql.includes("FOR UPDATE")) {
      const key = (values ?? []).slice(0, 3).join(":");
      return key in current ? [{ id: `${priceId.slice(0, -2)}${String(Object.keys(current).indexOf(key)).padStart(2, "0")}`, amount: current[key] }] : [];
    }
    return [];
  });
  const result = await updateAdminCategoryPrices(mock.getPool, adminId, {
    reason: " 2027 pricing ",
    prices: [
      { planKey: "basic", categoryKey: "cafe-bakery", billingPeriod: "monthly", amount: 650 },
      { planKey: "basic", categoryKey: "cafe-bakery", billingPeriod: "annual", amount: 6500 },
      { planKey: "premium", categoryKey: "personal", billingPeriod: "monthly", amount: null },
    ],
  });
  assert.equal(result.changed, 2, "an unchanged price is not rewritten");
  const written = writes(mock.statements);
  assert.equal(written.filter((sql) => sql.startsWith("UPDATE public.customer_plan_category_prices")).length, 2);
  const audits = mock.parameters.filter((_, index) => mock.statements[index]?.includes("INSERT INTO public.customer_plan_category_price_audit_events"));
  assert.deepEqual(audits.map((values) => values?.slice(2)), [[null, 6500, "2027 pricing"], [900, null, "2027 pricing"]]);
});

test("saving category prices rejects duplicates and unknown rows without writing", async () => {
  const mock = poolFor(() => []);
  const price = { planKey: "basic" as const, categoryKey: "restaurant" as const, billingPeriod: "monthly" as const, amount: 700 };
  await assert.rejects(updateAdminCategoryPrices(mock.getPool, adminId, { reason: "x", prices: [price, price] }), (error: unknown) => error instanceof ApiError && error.code === "DUPLICATE_CATEGORY_PRICE");
  await assert.rejects(updateAdminCategoryPrices(mock.getPool, adminId, { reason: "x", prices: [price] }), (error: unknown) => error instanceof ApiError && error.code === "CATEGORY_PRICE_NOT_FOUND");
  assert.equal(writes(mock.statements).length, 0);
});

test("the price update contract requires a reason, positive amounts and at most two decimals", () => {
  const price = { planKey: "basic", categoryKey: "restaurant", billingPeriod: "monthly" };
  assert.equal(AdminCategoryPricesUpdateSchema.safeParse({ reason: "Update", prices: [{ ...price, amount: 700.5 }] }).success, true);
  assert.equal(AdminCategoryPricesUpdateSchema.safeParse({ reason: "Update", prices: [{ ...price, amount: null }] }).success, true);
  assert.equal(AdminCategoryPricesUpdateSchema.safeParse({ reason: " ", prices: [{ ...price, amount: 700 }] }).success, false);
  assert.equal(AdminCategoryPricesUpdateSchema.safeParse({ reason: "Update", prices: [{ ...price, amount: 0 }] }).success, false);
  assert.equal(AdminCategoryPricesUpdateSchema.safeParse({ reason: "Update", prices: [{ ...price, amount: 700.555 }] }).success, false);
  assert.equal(AdminCategoryPricesUpdateSchema.safeParse({ reason: "Update", prices: [{ ...price, planKey: "test_plan", amount: 700 }] }).success, false);
  assert.equal(AdminCategoryPricesUpdateSchema.safeParse({ reason: "Update", prices: [{ ...price, categoryKey: "furniture-interior", amount: 700 }] }).success, false);
});

test("checkout availability changes per billing period and is audited; no change writes nothing", async () => {
  const mock = poolFor((sql) => sql.includes("FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE") ? [{ monthly_checkout_enabled: true, annual_checkout_enabled: true }] : []);
  const unchanged = await updateAdminPlanCheckout(mock.getPool, adminId, "basic", { monthlyCheckoutEnabled: true, annualCheckoutEnabled: true, reason: "No change" });
  assert.equal(unchanged.updated, false);
  assert.equal(writes(mock.statements).length, 0);
  const changed = await updateAdminPlanCheckout(mock.getPool, adminId, "basic", { monthlyCheckoutEnabled: true, annualCheckoutEnabled: false, reason: "Yearly paused" });
  assert.equal(changed.updated, true);
  const audit = mock.parameters[mock.statements.findIndex((sql) => sql.includes("INSERT INTO public.customer_plan_checkout_audit_events"))];
  assert.deepEqual(audit, ["basic", adminId, true, true, true, false, "Yearly paused"]);
});

test("admin customer view returns the account category and the categories of owned websites", async () => {
  const mock = poolFor((sql) => {
    if (sql.includes("FROM public.users WHERE id=$1")) return [{ "?column?": 1 }];
    if (sql.includes("FROM public.customer_account_categories")) return [{ category_key: null, chosen_at: null, category_changes: [], source: "migration", needs_review: true, review_categories: ["cafe-bakery", "restaurant"] }];
    if (sql.includes("website_account_category")) return [{ category_key: "cafe-bakery", websites: "2" }, { category_key: "restaurant", websites: "1" }];
    return [];
  });
  const result = await getAdminCustomerAccountCategory(mock.getPool, customerId);
  assert.equal(result.accountCategory?.needsReview, true);
  assert.deepEqual(result.ownedWebsiteCategories, [{ categoryKey: "cafe-bakery", websites: 2 }, { categoryKey: "restaurant", websites: 1 }]);
  const missing = poolFor(() => []);
  await assert.rejects(getAdminCustomerAccountCategory(missing.getPool, customerId), (error: unknown) => error instanceof ApiError && error.code === "CUSTOMER_NOT_FOUND");
});

test("an admin can settle the website category only for an account under review", async () => {
  let underReview = true;
  const mock = poolFor((sql) => {
    if (sql.includes("FROM public.customer_account_categories")) return underReview
      ? [{ category_key: null, chosen_at: null, category_changes: [], source: "migration", needs_review: true, review_categories: ["cafe-bakery", "restaurant"] }]
      : [{ category_key: "restaurant", chosen_at: new Date("2026-12-18T00:00:00Z"), category_changes: [], source: "admin", needs_review: false, review_categories: [] }];
    if (sql.startsWith("UPDATE public.customer_account_categories")) underReview = false;
    return [];
  });
  const result = await resolveAdminAccountCategoryReview(mock.getPool, adminId, customerId, { categoryKey: "restaurant", reason: "Agreed by phone" });
  assert.equal(result.accountCategory?.categoryKey, "restaurant");
  assert.match(mock.statements.find((sql) => sql.startsWith("UPDATE public.customer_account_categories")) ?? "", /needs_review=false/u);
  const audit = mock.parameters[mock.statements.findIndex((sql) => sql.includes("INSERT INTO public.customer_account_category_audit_events"))];
  assert.deepEqual(audit, [customerId, adminId, null, ["cafe-bakery", "restaurant"], "restaurant", "Agreed by phone"]);

  const settled = poolFor((sql) => sql.includes("FROM public.customer_account_categories") ? [{ category_key: "cafe-bakery", chosen_at: new Date(), category_changes: [], source: "customer_confirmed", needs_review: false, review_categories: [] }] : []);
  await assert.rejects(resolveAdminAccountCategoryReview(settled.getPool, adminId, customerId, { categoryKey: "restaurant", reason: "x" }), (error: unknown) => error instanceof ApiError && error.code === "ACCOUNT_CATEGORY_NOT_UNDER_REVIEW");
  assert.equal(writes(settled.statements).length, 0, "an account's chosen category is never changed here");
});
