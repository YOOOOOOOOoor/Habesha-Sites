import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = () => readFile(new URL("../migrations/0091_customer_guide_progress.sql", import.meta.url), "utf8");

test("0091 is additive: one new table for guided tour progress, nothing existing changes", async () => {
  const sql = await read();
  assert.match(sql, /CREATE TABLE public\.customer_guide_progress/u);
  assert.doesNotMatch(sql, /\b(ALTER TABLE|UPDATE|DELETE FROM|DROP|TRUNCATE|RENAME)\b/u, "no existing table, row or column is touched");
});

test("0091 keeps one row per customer and guide, with a known guide and outcome", async () => {
  const sql = await read();
  assert.match(sql, /customer_id uuid NOT NULL REFERENCES public\.users\(id\) ON DELETE CASCADE/u);
  assert.match(sql, /guide_key text NOT NULL CHECK \(guide_key IN \('editor_tour'\)\)/u);
  assert.match(sql, /outcome text NOT NULL CHECK \(outcome IN \('completed', 'skipped'\)\)/u);
  assert.match(sql, /PRIMARY KEY \(customer_id, guide_key\)/u);
});
