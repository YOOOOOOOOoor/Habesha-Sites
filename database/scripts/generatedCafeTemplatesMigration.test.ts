import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migrationUrl = new URL("../migrations/0036_generated_cafe_templates.sql", import.meta.url);

test("generated cafe template migration persists validated declarative JSON without executable source storage", async () => {
  const sql = await readFile(migrationUrl, "utf8");
  assert.match(sql, /CREATE TABLE public\.generated_cafe_templates/u);
  assert.match(sql, /template_id text PRIMARY KEY/u);
  assert.match(sql, /design_config jsonb NOT NULL CHECK \(jsonb_typeof\(design_config\) = 'object'\)/u);
  assert.match(sql, /config_schema_version smallint NOT NULL CHECK \(config_schema_version = 1\)/u);
  assert.match(sql, /supported_template_id text NOT NULL DEFAULT 'cafe'/u);
  assert.match(sql, /supported_template_version text NOT NULL DEFAULT '3'/u);
  assert.match(sql, /generation_metadata jsonb NOT NULL DEFAULT '\{\}'::jsonb/u);
  assert.match(sql, /created_by_admin_user_id uuid NOT NULL REFERENCES public\.users/u);
  assert.match(sql, /status IN \('draft','active','archived'\)/u);
  assert.doesNotMatch(sql, /source_code|react_source|javascript_source|executable_code/iu);
});
