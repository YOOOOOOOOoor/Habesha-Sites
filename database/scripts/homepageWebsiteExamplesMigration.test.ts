import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("homepage website examples use platform-owned validated media and independent example records",async()=>{
  const sql=await readFile(new URL("../migrations/0042_homepage_website_examples.sql",import.meta.url),"utf8");
  assert.match(sql,/CREATE TABLE public\.platform_homepage_example_media/u);
  assert.match(sql,/size_bytes bigint NOT NULL CHECK \(size_bytes > 0 AND size_bytes <= 5242880\)/u);
  assert.match(sql,/created_by_admin_user_id uuid NOT NULL REFERENCES public\.users/u);
  assert.match(sql,/CREATE TABLE public\.platform_homepage_website_examples/u);
  assert.match(sql,/preview_media_id uuid NOT NULL REFERENCES public\.platform_homepage_example_media/u);
  assert.match(sql,/display_order integer NOT NULL DEFAULT 0/u);
  assert.match(sql,/enabled boolean NOT NULL DEFAULT true/u);
  assert.match(sql,/WHERE enabled/u);
  assert.doesNotMatch(sql,/UPDATE public\.(websites|website_drafts|website_versions|media_assets)/u);
});
