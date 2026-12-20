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
  assert.deepEqual(await getCustomerGuideProgress("customer-1", "editor_tour", db.pool), { guideKey: "editor_tour", outcome: null, updatedAt: null });
  assert.deepEqual(db.calls[0]!.values, ["customer-1", "editor_tour"]);
  assert.equal(db.released(), 1);
});

test("finishing or skipping the tour is stored once per customer and updated when taken again", async () => {
  const db = fakePool([{ outcome: "skipped", updated_at: new Date("2026-12-20T08:00:00.000Z") }]);
  const saved = await saveCustomerGuideProgress("customer-1", "editor_tour", "skipped", db.pool);
  assert.deepEqual(saved, { guideKey: "editor_tour", outcome: "skipped", updatedAt: "2026-12-20T08:00:00.000Z" });
  assert.match(db.calls[0]!.sql, /ON CONFLICT \(customer_id, guide_key\) DO UPDATE/u);
  assert.match(db.calls[0]!.sql, /platform_role = 'client' AND is_active = true/u);
  assert.deepEqual(db.calls[0]!.values, ["customer-1", "editor_tour", "skipped"]);
});
