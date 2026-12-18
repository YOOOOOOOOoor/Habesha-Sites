import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("0085 adds a homepage draft beside the published content without rewriting it", async () => {
  const sql = await readFile(new URL("../migrations/0085_homepage_draft_and_media.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN homepage_draft_content jsonb,/u, "the draft is nullable: no draft means nothing unpublished");
  assert.match(sql, /ADD COLUMN homepage_revision integer NOT NULL DEFAULT 0/u);
  assert.match(sql, /homepage_published_at timestamptz/u);
  assert.match(sql, /CHECK \(homepage_draft_content IS NULL OR jsonb_typeof\(homepage_draft_content\) = 'object'\)/u);
  assert.doesNotMatch(sql, /UPDATE public\.platform_homepage_settings|DROP COLUMN|homepage_content\s*=/u, "published content and existing columns are untouched");
});

test("0085 homepage media is validated platform-owned storage", async () => {
  const sql = await readFile(new URL("../migrations/0085_homepage_draft_and_media.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE public\.platform_homepage_media/u);
  assert.match(sql, /media_type text NOT NULL CHECK \(media_type IN \('image\/jpeg','image\/png'\)\)/u);
  assert.match(sql, /size_bytes bigint NOT NULL CHECK \(size_bytes > 0 AND size_bytes <= 5242880\)/u);
  assert.match(sql, /storage_key text NOT NULL UNIQUE CHECK \(storage_key ~ '\^\[0-9a-f\]/u);
  assert.match(sql, /created_by_admin_user_id uuid NOT NULL REFERENCES public\.users/u);
  assert.doesNotMatch(sql, /UPDATE public\.(websites|website_drafts|website_versions|media_assets)/u);
});
