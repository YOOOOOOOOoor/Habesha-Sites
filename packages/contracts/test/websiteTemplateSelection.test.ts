import assert from "node:assert/strict";
import { test } from "node:test";
import { CreateWebsiteInputSchema } from "../src/websites.js";

test("website creation accepts an optional registered design while retaining legacy input shape", () => {
  const legacy = CreateWebsiteInputSchema.parse({ slug: "legacy-site", businessName: "Legacy Cafe", description: "A cafe." });
  assert.equal("templateId" in legacy, false);
  assert.equal(CreateWebsiteInputSchema.parse({ slug: "noir-site", businessName: "Noir Cafe", description: "A cafe.", templateId: "premium-coffee" }).templateId, "premium-coffee");
  assert.equal(CreateWebsiteInputSchema.safeParse({ slug: "shop", businessName: "Shop", description: "A shop.", accountCategory: "restaurant" }).success, false);
});

test("website creation rejects unregistered template design IDs", () => {
  assert.equal(CreateWebsiteInputSchema.safeParse({ slug: "bad-site", businessName: "Bad Cafe", description: "A cafe.", templateId: "unregistered" }).success, false);
});
