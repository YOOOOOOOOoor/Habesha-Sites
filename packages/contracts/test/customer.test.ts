import assert from "node:assert/strict";
import { test } from "node:test";
import { AdminCustomerActivityQuerySchema, AdminCustomerActivityResponseSchema, CustomerOnboardingProgressInputSchema, CustomerWebsiteCreationInputSchema, normalizeWebsiteSlug } from "../src/index.js";

test("customer activity queries validate server-side filters and offset pagination", () => {
  assert.deepEqual(AdminCustomerActivityQuerySchema.parse({}), { limit: 10, offset: 0 });
  assert.deepEqual(AdminCustomerActivityQuerySchema.parse({ q: "  renew  ", category: "Payment", limit: "20", offset: "40" }), { q: "renew", category: "Payment", limit: 20, offset: 40 });
  assert.equal(AdminCustomerActivityQuerySchema.safeParse({ limit: 101 }).success, false);
  assert.equal(AdminCustomerActivityQuerySchema.safeParse({ offset: -1 }).success, false);
  assert.equal(AdminCustomerActivityQuerySchema.safeParse({ from: "yesterday" }).success, false);
  assert.equal(AdminCustomerActivityQuerySchema.safeParse({ unknown: "field" }).success, false);
});

test("customer activity responses include globally accurate pagination metadata", () => {
  const response = AdminCustomerActivityResponseSchema.safeParse({
    events: [{ id: "account_audit:0001:suspended", source: "account_audit", category: "Ada", label: "Ada account suspended", actor: "Admin", reason: "Request verified", occurredAt: "2026-01-01T00:00:00.000Z" }],
    categories: ["Ada", "Payment"], page: 2, pageSize: 10, totalItems: 11, totalPages: 2, hasNext: false, hasPrevious: true,
  });
  assert.equal(response.success, true);
  assert.equal(AdminCustomerActivityResponseSchema.safeParse({ events: [], categories: [], page: 1, pageSize: 10, totalItems: 0, totalPages: 0, hasNext: false, hasPrevious: false, extra: true }).success, false);
});

test("website slug normalization is deterministic and constrains the stored slug format", () => {
  assert.equal(normalizeWebsiteSlug("  Café & Injera  "), "cafe-injera");
  assert.equal(normalizeWebsiteSlug("  LUNA---Cafe!!! "), "luna-cafe");
  assert.equal(normalizeWebsiteSlug("Upper CASE"), "upper-case");
  assert.equal(normalizeWebsiteSlug("---"), "");
  const parsed = CustomerWebsiteCreationInputSchema.safeParse({
    data: { businessName: "Café", businessType: "cafe", description: "Coffee", email: "", address: "" },
    slug: "Café & Injera",
  });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.slug, "cafe-injera");
  assert.equal(CustomerWebsiteCreationInputSchema.safeParse({
    data: { businessName: "Shop", businessType: "e-commerce", description: "Products" }, slug: "shop", accountCategory: "restaurant",
  }).success, false, "website type is supplied by this website's onboarding data, never the account");
});

test("onboarding progress allows an omitted slug but rejects an empty or malformed slug", () => {
  assert.equal(CustomerOnboardingProgressInputSchema.safeParse({ step: 2, data: { businessType: "cafe" } }).success, true);
  assert.equal(CustomerOnboardingProgressInputSchema.safeParse({ step: 2, data: { businessType: "cafe", slug: "" } }).success, false);
  assert.equal(CustomerOnboardingProgressInputSchema.safeParse({ step: 3, data: { slug: "bad--slug" } }).success, false);
});

test("customer onboarding progress cannot set plan, role, or completion fields", () => {
  const result = CustomerOnboardingProgressInputSchema.safeParse({
    step: 4,
    complete: true,
    plan: "premium",
    role: "admin",
    data: { businessName: "Cafe" },
  });
  assert.equal(result.success, false);
  const createWithPlan = CustomerWebsiteCreationInputSchema.safeParse({
    data: { businessName: "Cafe", businessType: "cafe", description: "Coffee" },
    slug: "cafe",
    plan: "premium",
    websiteLimit: null,
  });
  assert.equal(createWithPlan.success, false);
});
