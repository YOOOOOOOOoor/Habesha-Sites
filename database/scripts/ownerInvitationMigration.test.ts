import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("primary Owner invitations use separate hashed, expiring, single-pending records", async () => {
  const sql = await readFile(new URL("../migrations/0027_primary_website_owner_invitations.sql", import.meta.url), "utf8");
  assert.match(sql, /website_owner_invitations[\s\S]*website_id uuid NOT NULL REFERENCES public\.websites/u);
  assert.match(sql, /invited_display_name text NOT NULL/u);
  assert.match(sql, /email_normalized text NOT NULL/u);
  assert.match(sql, /token_hash char\(64\) NOT NULL UNIQUE/u);
  assert.match(sql, /expires_at timestamptz NOT NULL/u);
  assert.match(sql, /accepted_by_user_id uuid REFERENCES public\.users/u);
  assert.match(sql, /WHERE status='pending'/u);
  assert.doesNotMatch(sql, /DROP TABLE|DELETE FROM|TRUNCATE|UPDATE public\.(websites|users|website_memberships)/u);
});
