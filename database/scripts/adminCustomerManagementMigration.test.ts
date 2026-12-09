import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("admin customer management migration adds forward-only activation, access audit, and cash reference support",async()=>{
 const sql=await readFile(new URL("../migrations/0025_admin_customer_management.sql",import.meta.url),"utf8");
 assert.match(sql,/Part 2 prerequisites: apply 0024_customer_lifecycle_trials\.sql first/u);
 assert.match(sql,/activation_state text NOT NULL DEFAULT 'not_required'/u);
 assert.match(sql,/editing_access_enabled boolean NOT NULL DEFAULT false/u);
 assert.match(sql,/customer_activation_tokens[\s\S]*token_hash bytea NOT NULL UNIQUE[\s\S]*expires_at timestamptz NOT NULL[\s\S]*used_at timestamptz/u);
 assert.match(sql,/customer_editing_access_audit_events[\s\S]*previous_state boolean NOT NULL[\s\S]*new_state boolean NOT NULL/u);
 assert.match(sql,/ALTER TABLE public\.admin_cash_payments ADD COLUMN reference text/u);
 assert.doesNotMatch(sql,/DROP TABLE|DELETE FROM|TRUNCATE/u);
});
