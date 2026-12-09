import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("generated content defaults are optional, revisioned, and media ownership includes generated IDs", async () => {
  const sql = await readFile(new URL("../migrations/0041_generated_template_content_defaults.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN content_config jsonb/u);
  assert.match(sql, /ADD COLUMN content_revision bigint NOT NULL DEFAULT 1/u);
  assert.match(sql, /content_config IS NULL OR jsonb_typeof\(content_config\) = 'object'/u);
  assert.match(sql, /DROP CONSTRAINT platform_template_media_template_id_check/u);
  assert.match(sql, /template_id ~ '\^generated-/u);
  assert.doesNotMatch(sql, /UPDATE public\.|DELETE FROM|DROP TABLE/u);
});
