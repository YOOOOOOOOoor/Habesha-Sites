import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = () => readFile(new URL("../migrations/0089_customer_identity_providers.sql", import.meta.url), "utf8");

test("0089 is additive: one new table for linked sign-in identities, nothing existing changes", async () => {
  const sql = await read();
  assert.match(sql, /CREATE TABLE public\.customer_identity_providers/u);
  assert.doesNotMatch(sql, /\b(ALTER TABLE|UPDATE|DELETE FROM|DROP|TRUNCATE|RENAME)\b/u, "no existing table, row or column is touched");
});

test("0089 keeps one customer per provider subject and one identity per provider per customer", async () => {
  const sql = await read();
  assert.match(sql, /customer_id uuid NOT NULL REFERENCES public\.users\(id\) ON DELETE CASCADE/u);
  assert.match(sql, /provider text NOT NULL CHECK \(provider IN \('google'\)\)/u);
  assert.match(sql, /UNIQUE \(provider, provider_subject\)/u);
  assert.match(sql, /UNIQUE \(customer_id, provider\)/u);
  for (const column of ["email text NOT NULL", "created_at timestamptz NOT NULL", "updated_at timestamptz NOT NULL", "last_sign_in_at timestamptz NOT NULL"]) assert.ok(sql.includes(column), column);
});
