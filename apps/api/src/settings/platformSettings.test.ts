import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { getPublicationApprovalSetting, setPublicationApprovalSetting } from "./platformSettings.js";

test("publication approval setting reads state and audits a change transactionally", async () => {
  let setting = false;
  const calls: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push(sql.trim());
      if (sql.startsWith("SELECT setting_value,updated_at")) return { rows: [{ setting_value: setting, updated_at: new Date("2026-11-01T00:00:00Z") }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT setting_value FROM")) return { rows: [{ setting_value: setting }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.platform_settings")) { setting = Boolean(values?.[0]); return { rows: [{ setting_value: setting, updated_at: new Date("2026-11-02T00:00:00Z") }], rowCount: 1 } as unknown as QueryResult<Row>; }
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const getPool = () => pool;
  assert.equal((await getPublicationApprovalSetting(getPool)).approvalRequired, false);
  const updated = await setPublicationApprovalSetting(true, "00000000-0000-4000-8000-000000000001", "Require review", getPool);
  assert.equal(updated.approvalRequired, true);
  assert.equal(calls.some((sql) => sql.startsWith("INSERT INTO public.platform_setting_audit_events")), true);
});

test("disabling approval rejects pending requests with admin attribution and audit in the same transaction", async () => {
  let setting = true;
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql: sql.trim(), values });
      if (sql.startsWith("SELECT setting_value FROM")) return { rows: [{ setting_value: setting }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.platform_settings")) { setting = false; return { rows: [{ setting_value: false, updated_at: new Date() }], rowCount: 1 } as unknown as QueryResult<Row>; }
      if (sql.includes("FROM public.website_publication_approval_requests request")) return { rows: [{ id: "request-1", website_id: "website-1" }], rowCount: 1 } as unknown as QueryResult<Row>;
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const adminId = "00000000-0000-4000-8000-000000000001";
  await setPublicationApprovalSetting(false, adminId, "Approval temporarily disabled", () => pool);
  const resolution = calls.find((call) => call.sql.startsWith("UPDATE public.website_publication_approval_requests"));
  assert.equal(resolution?.values?.[1], adminId);
  assert.equal(resolution?.values?.[2], "Approval temporarily disabled");
  assert.equal(calls.some((call) => call.sql.includes("website_publication_approval_audit_events")), true);
  assert.equal(calls.some((call) => call.sql.includes("publication.approval.rejected")), true);
  assert.deepEqual(calls.filter((call) => ["BEGIN", "COMMIT", "ROLLBACK"].includes(call.sql)).map((call) => call.sql), ["BEGIN", "COMMIT"]);
});
