import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("unified visibility preserves generated states and supports built-in and generated templates", async () => {
  const sql = await readFile(new URL("../migrations/0039_unified_template_visibility.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE public\.platform_template_visibility/u);
  assert.match(sql, /is_visible boolean NOT NULL DEFAULT true/u);
  assert.match(sql, /template_id ~ '\^\[a-z0-9\]\+\(-\[a-z0-9\]\+\)\*\$'/u, "future registered slugs do not need a database constraint migration");
  assert.match(sql, /INSERT INTO public\.platform_template_visibility\(template_id,is_visible\)[\s\S]*SELECT template_id,is_visible FROM public\.generated_cafe_templates/u);
  assert.match(sql, /ON CONFLICT\(template_id\) DO UPDATE SET is_visible=EXCLUDED\.is_visible/u);
  assert.match(sql, /DROP COLUMN is_visible/u);
  assert.match(sql, /UPDATE public\.platform_homepage_settings[\s\S]*SET setting_value=NULL[\s\S]*WHERE generated_template_id IS NOT NULL/u, "existing dual-column generated selections are migrated to one active reference");
  assert.match(sql, /setting_value IS NULL\) <> \(generated_template_id IS NULL/u);
  assert.doesNotMatch(sql, /UPDATE public\.(websites|website_drafts|website_versions)/u);
  const oldMigration = await readFile(new URL("../migrations/0037_generated_cafe_template_visibility.sql", import.meta.url), "utf8");
  assert.match(oldMigration, /ADD COLUMN is_visible boolean NOT NULL DEFAULT true/u, "the earlier migration remains the source of values copied forward");
});
