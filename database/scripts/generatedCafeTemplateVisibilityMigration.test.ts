import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("generated template visibility is a forward-only independent boolean with existing rows visible", async () => {
  const sql = await readFile(new URL("../migrations/0037_generated_cafe_template_visibility.sql", import.meta.url), "utf8");
  assert.match(sql, /ALTER TABLE public\.generated_cafe_templates[\s\S]*ADD COLUMN is_visible boolean NOT NULL DEFAULT true/u);
  assert.match(sql, /CREATE INDEX generated_cafe_templates_visible_status_recent_idx[\s\S]*\(is_visible, status/u);
  assert.match(sql, /independent from lifecycle status/u);
  assert.doesNotMatch(sql, /UPDATE public\.generated_cafe_templates[\s\S]*status\s*=/u);
});
