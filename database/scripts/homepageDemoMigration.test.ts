import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("homepage demo selection is persistent, constrained to registered designs, and reason audited", async()=>{
  const sql=await readFile(new URL("../migrations/0033_homepage_demo_template.sql",import.meta.url),"utf8");
  assert.match(sql,/CREATE TABLE public\.platform_homepage_settings/u);
  assert.match(sql,/setting_value IN \('modern-editorial'.*'ethiopian-heritage'\)/u);
  assert.match(sql,/CREATE TABLE public\.platform_homepage_setting_audit_events/u);
  assert.match(sql,/reason text NOT NULL CHECK \(length\(trim\(reason\)\) BETWEEN 1 AND 500\)/u);
  assert.doesNotMatch(sql,/UPDATE public\.(websites|website_drafts|website_versions)/u);
});

test("homepage content migration extends the saved selection with structured JSON content",async()=>{
  const sql=await readFile(new URL("../migrations/0034_homepage_content.sql",import.meta.url),"utf8");
  assert.match(sql,/ALTER TABLE public\.platform_homepage_settings ADD COLUMN homepage_content jsonb/u);
  assert.match(sql,/ALTER COLUMN homepage_content SET NOT NULL/u);
  assert.match(sql,/jsonb_typeof\(homepage_content\) = 'object'/u);
  for(const section of ["hero","demo","features","steps","examples","pricing","faq","contact","footer"]) assert.ok(sql.includes(`"${section}"`),`migration seeds the ${section} section`);
  assert.doesNotMatch(sql,/UPDATE public\.(websites|website_drafts|website_versions)/u);
});
