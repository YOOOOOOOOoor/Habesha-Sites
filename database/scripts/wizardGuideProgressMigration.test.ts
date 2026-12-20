import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = () => readFile(new URL("../migrations/0093_wizard_guide_progress.sql", import.meta.url), "utf8");

test("0093 only widens the guide-progress table: a new guide, a hidden outcome and a resumable step", async () => {
  const sql = await read();
  assert.match(sql, /CHECK \(guide_key IN \('editor_tour', 'wizard_guide'\)\)/u);
  assert.match(sql, /CHECK \(outcome IN \('completed', 'skipped', 'hidden'\)\)/u);
  assert.match(sql, /ALTER COLUMN outcome DROP NOT NULL/u);
  assert.match(sql, /ADD COLUMN step text CHECK \(step IS NULL OR step ~ '\^\[a-z\]\[a-z-\]\{0,39\}\$'\)/u);
  assert.doesNotMatch(sql, /\b(UPDATE|DELETE FROM|DROP TABLE|DROP COLUMN|TRUNCATE|RENAME)\b/u, "no row or column is removed or rewritten");
  assert.match(sql, /customer_guide_progress_guide_key_check/u, "the constraint names match the ones 0091 created");
});
