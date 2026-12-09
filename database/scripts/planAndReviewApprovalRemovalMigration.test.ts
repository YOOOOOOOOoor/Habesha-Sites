import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("approval removal migration preserves plan and review history while advancing pending work", async () => {
  const sql = await readFile(new URL("../migrations/0035_remove_plan_and_review_approval.sql", import.meta.url), "utf8");
  assert.match(sql, /UPDATE public\.customer_plan_change_requests[\s\S]*SET status='awaiting_payment'[\s\S]*WHERE status='pending'/u);
  assert.match(sql, /customer_plan_change_requests_status_check[\s\S]*status IN \('awaiting_payment','approved','rejected','cancelled','closed'\)/u);
  assert.match(sql, /ALTER COLUMN actor_admin_user_id DROP NOT NULL/u);
  assert.match(sql, /plan_payment_needed/u);
  assert.match(sql, /UPDATE public\.website_reviews[\s\S]*SET status='approved', visible=true[\s\S]*WHERE status='pending'/u);
  assert.match(sql, /website_reviews_status_check CHECK \(status IN \('approved','rejected','hidden'\)\)/u);
  assert.doesNotMatch(sql, /DELETE FROM public\.(website_reviews|customer_plan_change_requests)/u);
  assert.doesNotMatch(sql, /DROP COLUMN/u);
});
