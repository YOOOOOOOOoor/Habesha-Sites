import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("generated homepage demonstrations reference saved templates without changing website assignments", async () => {
  const sql = await readFile(new URL("../migrations/0038_generated_template_homepage_demo.sql", import.meta.url), "utf8");
  assert.match(sql, /ALTER TABLE public\.platform_homepage_settings[\s\S]*ADD COLUMN generated_template_id text[\s\S]*REFERENCES public\.generated_cafe_templates\(template_id\)/u);
  assert.match(sql, /ON DELETE RESTRICT/u);
  assert.doesNotMatch(sql, /UPDATE public\.websites|UPDATE public\.website_drafts|UPDATE public\.website_versions/u);
});
