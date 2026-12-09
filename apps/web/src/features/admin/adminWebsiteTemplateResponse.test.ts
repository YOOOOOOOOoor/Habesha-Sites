import assert from "node:assert/strict";
import { test } from "node:test";
import { AdminWebsitesSchema } from "@habesha/contracts";

const base = { id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", slug: "sample-site", businessName: "Sample Cafe", status: "active", lifecycleState: "active", expiresAt: null, createdAt: "2026-11-17T00:00:00.000Z", updatedAt: "2026-11-17T00:00:00.000Z", revision: 1, published: false, ownerId: null, ownerName: null, ownerEmail: null };

test("admin website list accepts all registered template IDs and keeps legacy rows valid", () => {
  const ids = ["modern-editorial", "premium-coffee", "minimal-cafe", "artisan-roastery", "contemporary-bistro", "ethiopian-heritage"];
  for (const templateId of ids) {
    const result = AdminWebsitesSchema.parse({ items: [{ ...base, templateId }], pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 }, summary: { total: 1, suspended: 0, expired: 0, active: 1 } });
    assert.equal(result.items[0]?.templateId, templateId);
  }
  assert.equal(AdminWebsitesSchema.parse({ items: [base], pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 }, summary: { total: 1, suspended: 0, expired: 0, active: 1 } }).items[0]?.templateId, undefined);
  assert.throws(() => AdminWebsitesSchema.parse({ items: [{ ...base, templateId: "unknown" }], pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 }, summary: { total: 1, suspended: 0, expired: 0, active: 1 } }));
});
