import assert from "node:assert/strict";
import { test } from "node:test";
import { getCustomerGuideProgress, saveCustomerGuideProgress } from "./customerGuideService.js";

function fakePool(rows: unknown[]) {
  const calls: { sql: string; values: unknown[] }[] = [];
  let released = 0;
  const pool = () => ({ connect: async () => ({ query: async (sql: string, values: unknown[]) => { calls.push({ sql, values }); return { rows }; }, release: () => { released += 1; } }) });
  return { pool: pool as never, calls, released: () => released };
}

test("a customer who never finished the editor tour has no outcome yet", async () => {
  const db = fakePool([]);
  assert.deepEqual(await getCustomerGuideProgress("customer-1", "editor_tour", db.pool), { guideKey: "editor_tour", outcome: null, step: null, updatedAt: null });
  assert.deepEqual(db.calls[0]!.values, ["customer-1", "editor_tour"]);
  assert.equal(db.released(), 1);
});

test("finishing or skipping the tour is stored once per customer and updated when taken again", async () => {
  const db = fakePool([{ outcome: "skipped", updated_at: new Date("2026-12-20T08:00:00.000Z") }]);
  const saved = await saveCustomerGuideProgress("customer-1", "editor_tour", { outcome: "skipped" }, db.pool);
  assert.deepEqual(saved, { guideKey: "editor_tour", outcome: "skipped", step: null, updatedAt: "2026-12-20T08:00:00.000Z" });
  assert.match(db.calls[0]!.sql, /ON CONFLICT \(customer_id, guide_key\) DO UPDATE/u);
  assert.match(db.calls[0]!.sql, /platform_role = 'client' AND is_active = true/u);
  assert.deepEqual(db.calls[0]!.values, ["customer-1", "editor_tour", "skipped", null]);
});

test("the creation wizard's walkthrough keeps the step the customer is on, so it resumes after a reload", async () => {
  const db = fakePool([{ outcome: null, step: "description", updated_at: new Date("2026-12-20T09:00:00.000Z") }]);
  const saved = await saveCustomerGuideProgress("customer-1", "wizard_guide", { outcome: null, step: "description" }, db.pool);
  assert.deepEqual(saved, { guideKey: "wizard_guide", outcome: null, step: "description", updatedAt: "2026-12-20T09:00:00.000Z" });
  assert.match(db.calls[0]!.sql, /step = EXCLUDED\.step/u);
  assert.deepEqual(db.calls[0]!.values, ["customer-1", "wizard_guide", null, "description"]);
  const read = await getCustomerGuideProgress("customer-1", "wizard_guide", db.pool);
  assert.equal(read.step, "description");
});
