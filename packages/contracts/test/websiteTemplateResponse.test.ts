import assert from "node:assert/strict";
import { test } from "node:test";
import { CreateWebsiteInputSchema, WebsiteCollectionSchema, WebsiteDetailSchema, WebsiteRecordSchema } from "../src/websites.js";
import { CafeTemplateDesignIdSchema, createInitialCafeTemplateDefaults } from "../src/index.js";

const record = {
  id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", slug: "sample-site", businessName: "Sample Cafe", status: "active" as const,
  lifecycleState: "active" as const, expiresAt: null, createdAt: "2026-11-17T00:00:00.000Z", updatedAt: "2026-11-17T00:00:00.000Z", revision: 1,
};

test("website records and details accept each registered template ID while preserving strict field validation", () => {
  const ids = ["modern-editorial", "premium-coffee", "minimal-cafe", "artisan-roastery", "contemporary-bistro", "ethiopian-heritage"] as const;
  for (const templateId of ids) {
    assert.equal(CafeTemplateDesignIdSchema.parse(templateId), templateId);
    assert.equal(WebsiteRecordSchema.parse({ ...record, templateId }).templateId, templateId);
    const content = createInitialCafeTemplateDefaults(templateId);
    const detail = WebsiteDetailSchema.parse({ ...record, businessName: "Sample Cafe", description: "A sample cafe.", seoTitle: "Sample Cafe", seoDescription: "A sample cafe.", canonicalUrl: null, openGraphImageUrl: null, templateId });
    assert.equal(detail.templateId, templateId);
    assert.equal(content.presentation.design, templateId);
  }
  assert.equal(WebsiteRecordSchema.safeParse({ ...record, templateId: "unknown" }).success, false);
  assert.equal(WebsiteRecordSchema.safeParse({ ...record, extra: true }).success, false);
});

test("legacy website records without explicit template identity remain valid", () => {
  assert.equal(WebsiteRecordSchema.parse(record).templateId, undefined);
  const collection = WebsiteCollectionSchema.parse({ items: [record], pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 }, summary: { total: 1, active: 1, suspended: 0, expired: 0 } });
  assert.equal(collection.items[0]?.templateId, undefined);
});

test("website creation accepts one generated template selection while retaining built-in compatibility", () => {
  const base = { slug: "generated-site", businessName: "Generated Cafe", description: "A sample cafe." };
  assert.equal(CreateWebsiteInputSchema.parse({ ...base, generatedTemplateId: "generated-sample-roastery" }).generatedTemplateId, "generated-sample-roastery");
  assert.equal(CreateWebsiteInputSchema.parse({ ...base, templateId: "premium-coffee" }).templateId, "premium-coffee");
  assert.equal(CreateWebsiteInputSchema.safeParse({ ...base, templateId: "premium-coffee", generatedTemplateId: "generated-sample-roastery" }).success, false);
  assert.equal(CreateWebsiteInputSchema.safeParse({ ...base, generatedTemplateId: "anything-arbitrary" }).success, false);
});
