import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = new URL("../migrations/0019_publication_approval_queue.sql", import.meta.url);
const versionsMigration = new URL("../migrations/0006_create_website_versions.sql", import.meta.url);

test("publication approval migration stores immutable snapshots and prevents duplicate pending work", async () => {
  const sql = await readFile(migration, "utf8");
  assert.match(sql, /CREATE TABLE public\.website_publication_approval_requests/u);
  assert.match(sql, /content_snapshot jsonb NOT NULL/u);
  assert.match(sql, /base_published_version_id uuid/u);
  assert.match(sql, /CONSTRAINT website_publication_base_version_same_website_fk\s+FOREIGN KEY \(website_id, base_published_version_id\)\s+REFERENCES public\.website_versions\(website_id, id\)/u);
  assert.match(sql, /CONSTRAINT website_publication_published_version_same_website_fk\s+FOREIGN KEY \(website_id, published_version_id\)\s+REFERENCES public\.website_versions\(website_id, id\)/u);
  assert.match(sql, /submitted_by_user_id uuid NOT NULL/u);
  assert.match(sql, /reviewed_by_user_id uuid/u);
  assert.match(sql, /UNIQUE INDEX website_publication_one_pending ON public\.website_publication_approval_requests\(website_id\) WHERE status='pending'/u);
  assert.match(sql, /reject_publication_snapshot_mutation/u);
  assert.match(sql, /CREATE TABLE public\.website_publication_approval_audit_events/u);
  assert.doesNotMatch(sql, /\bDROP\s+(TABLE|COLUMN|DATABASE)/iu);
});

test("publication approval version references use the existing same-website composite key", async () => {
  const [sql, versionsSql] = await Promise.all([readFile(migration, "utf8"), readFile(versionsMigration, "utf8")]);
  assert.match(versionsSql, /UNIQUE \(website_id, id\)/u);
  assert.match(sql, /FOREIGN KEY \(website_id, base_published_version_id\)\s+REFERENCES public\.website_versions\(website_id, id\)/u);
  assert.match(sql, /FOREIGN KEY \(website_id, published_version_id\)\s+REFERENCES public\.website_versions\(website_id, id\)/u);
  assert.match(sql, /ON UPDATE RESTRICT ON DELETE RESTRICT/u);
});
