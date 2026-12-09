import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("generated website designs are snapshotted separately on editable, pending, and published content", async () => {
  const sql = await readFile(new URL("../migrations/0040_website_generated_design_snapshots.sql", import.meta.url), "utf8");
  for (const table of ["website_drafts", "website_versions", "website_publication_approval_requests"]) {
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${table}[\\s\\S]*ADD COLUMN generated_design_config jsonb`, "u"));
  }
  assert.equal((sql.match(/ADD CONSTRAINT [a-z_]+_generated_design_config_object_check/gu) ?? []).length, 3);
  assert.doesNotMatch(sql, /DROP COLUMN|UPDATE public\./u);
});
