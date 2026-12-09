import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("product review migration preserves general reviews and scopes product reviews to same-site catalog products", async () => {
  const sql = await readFile(new URL("../migrations/0032_product_specific_reviews.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN product_id uuid,/u);
  assert.match(sql, /ADD COLUMN menu_category_id text/u);
  assert.match(sql, /ADD COLUMN menu_item_id text/u);
  assert.match(sql, /FOREIGN KEY \(website_id, product_id\)/u);
  assert.match(sql, /REFERENCES public\.website_products \(website_id, id\)/u);
  assert.match(sql, /ON DELETE CASCADE/u);
  assert.match(sql, /website_reviews_product_moderation_idx/u);
  assert.match(sql, /website_reviews_general_public_idx/u);
  assert.match(sql, /website_reviews_menu_moderation_idx/u);
  assert.match(sql, /website_reviews_target_scope_check/u);
  assert.match(sql, /status = 'approved' AND visible = true/u);
  assert.doesNotMatch(sql, /UPDATE public\.website_reviews|DELETE FROM public\.website_reviews|TRUNCATE /iu);
});
