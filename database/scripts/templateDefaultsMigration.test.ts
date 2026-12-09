import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("platform template defaults are isolated, versioned, audited, and media constrained", async () => {
  const sql = await readFile(new URL("../migrations/0029_platform_template_defaults.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE public\.platform_template_defaults/u);
  assert.match(sql, /template_id text PRIMARY KEY CHECK \(template_id IN/u);
  assert.match(sql, /content jsonb NOT NULL CHECK \(jsonb_typeof\(content\) = 'object'\)/u);
  assert.match(sql, /revision bigint NOT NULL DEFAULT 1/u);
  assert.match(sql, /CREATE TABLE public\.platform_template_media/u);
  assert.match(sql, /size_bytes <= 5242880/u);
  assert.match(sql, /created_by_admin_user_id uuid NOT NULL REFERENCES public\.users/u);
  assert.doesNotMatch(sql, /UPDATE public\.(websites|website_drafts|website_versions)|DELETE FROM public\.(websites|website_drafts|website_versions)/u);
});
