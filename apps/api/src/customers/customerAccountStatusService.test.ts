import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { listCustomerAccountAuditEvents, transitionCustomerAccount } from "./customerAccountStatusService.js";

const customerId = "00000000-0000-4000-8000-000000000001";
const adminId = "00000000-0000-4000-8000-000000000002";
const auditId = "00000000-0000-4000-8000-000000000003";

function accountPool(options: { active?: boolean; admin?: boolean; customer?: boolean; failAudit?: boolean } = {}) {
  let isActive = options.active ?? true;
  let auditCount = 0;
  let transactionStart = isActive;
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      statements.push({ sql, values });
      let rows: Record<string, unknown>[] = [];
      if (sql === "BEGIN") transactionStart = isActive;
      else if (sql === "ROLLBACK") { isActive = transactionStart; auditCount = 0; }
      else if (sql.startsWith("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin'")) rows = options.admin === false ? [] : [{ id: adminId }];
      else if (sql.startsWith("SELECT id,is_active FROM public.users WHERE id=$1 AND platform_role='client'")) rows = options.customer === false ? [] : [{ id: customerId, is_active: isActive }];
      else if (sql.startsWith("UPDATE public.users SET is_active")) isActive = Boolean(values[1]);
      else if (sql.startsWith("INSERT INTO public.customer_account_audit_events")) {
        if (options.failAudit) throw new Error("audit insert failed");
        auditCount += 1; rows = [{ id: auditId, occurred_at: "2026-11-26T10:00:00.000Z" }];
      }
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, statements, isActive: () => isActive, auditCount: () => auditCount };
}

test("suspension and restoration update account source of truth and append attributed reasons", async () => {
  for (const [initial, action, expected] of [[true, "suspended", false], [false, "restored", true]] as const) {
    const mock = accountPool({ active: initial });
    const result = await transitionCustomerAccount(customerId, adminId, action, { reason: "Verified account request" }, mock.getPool);
    assert.equal(result.isActive, expected);
    assert.equal(result.event.eventType, action);
    assert.equal(result.event.reason, "Verified account request");
    assert.equal(result.event.actorId, adminId);
    assert.equal(result.event.occurredAt, "2026-11-26T10:00:00.000Z");
    assert.equal(mock.isActive(), expected);
    assert.equal(mock.auditCount(), 1);
    const accountUpdate = mock.statements.find(entry => entry.sql.startsWith("UPDATE public.users SET is_active"));
    assert.deepEqual(accountUpdate?.values, [customerId, expected], "only the selected owner user activation state changes");
    assert.doesNotMatch(accountUpdate?.sql ?? "", /website_memberships|customer_lifecycles|subscriptions/u);
    const audit = mock.statements.find(entry => entry.sql.startsWith("INSERT INTO public.customer_account_audit_events"));
    assert.deepEqual(audit?.values, [customerId, adminId, action, "Verified account request"]);
    assert.equal(mock.statements.some(entry => /UPDATE public\.(websites|customer_subscriptions|customer_lifecycles)/u.test(entry.sql)), false);
    assert.equal(mock.statements.some(entry => /DELETE\s+FROM\s+public\.(websites|website_drafts|website_versions|media_assets|website_memberships|website_team_invitations|customer_lifecycles|customer_subscriptions|activity_events|customer_notifications|support_conversations|support_messages)/iu.test(entry.sql)), false,
      "account suspension and restoration preserve website content and related history");
    assert.ok(mock.statements.findIndex(entry => entry.sql.startsWith("UPDATE public.users SET is_active")) < mock.statements.findIndex(entry => entry.sql.startsWith("INSERT INTO public.customer_account_audit_events")));
  }
});

test("repeated or invalid account transitions conflict without writing an audit event", async () => {
  for (const [active, action] of [[false, "suspended"], [true, "restored"]] as const) {
    const mock = accountPool({ active });
    await assert.rejects(transitionCustomerAccount(customerId, adminId, action, { reason: "Repeated" }, mock.getPool),
      (error: unknown) => error instanceof ApiError && error.statusCode === 409);
    assert.equal(mock.statements.some(entry => entry.sql.startsWith("UPDATE public.users SET is_active")), false);
    assert.equal(mock.auditCount(), 0);
  }
});

test("missing admin and missing customer are rejected", async () => {
  const noAdmin = accountPool({ admin: false });
  await assert.rejects(transitionCustomerAccount(customerId, adminId, "suspended", { reason: "Valid reason" }, noAdmin.getPool),
    (error: unknown) => error instanceof ApiError && error.statusCode === 403);
  const noCustomer = accountPool({ customer: false });
  await assert.rejects(transitionCustomerAccount(customerId, adminId, "suspended", { reason: "Valid reason" }, noCustomer.getPool),
    (error: unknown) => error instanceof ApiError && error.statusCode === 404);
});

test("failed audit insertion rolls back the account status change", async () => {
  const mock = accountPool({ failAudit: true });
  await assert.rejects(transitionCustomerAccount(customerId, adminId, "suspended", { reason: "Valid reason" }, mock.getPool), /audit insert failed/u);
  assert.equal(mock.isActive(), true);
  assert.equal(mock.auditCount(), 0);
  assert.ok(mock.statements.some(entry => entry.sql === "ROLLBACK"));
  assert.equal(mock.statements.some(entry => entry.sql === "COMMIT"), false);
});

test("the transition reason contract rejects blank and oversized reasons", async () => {
  const mock = accountPool();
  await assert.rejects(transitionCustomerAccount(customerId, adminId, "suspended", { reason: "  " }, mock.getPool));
  await assert.rejects(transitionCustomerAccount(customerId, adminId, "suspended", { reason: "x".repeat(501) }, mock.getPool));
  assert.equal(mock.statements.length, 0);
});

test("account audit history returns attributed customer events in chronological page order", async () => {
  const rows = [1, 2, 3].map(index => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, customer_id: customerId, customer_name: "Customer",
    event_type: index % 2 ? "suspended" : "restored", reason: `Reason ${index}`, actor_user_id: adminId,
    actor_name: "Administrator", occurred_at: `2026-11-2${7 - index}T10:00:00.000Z`,
  }));
  let values: unknown[] = []; let released = false;
  const client: DatabaseClient = { async query<Row extends Record<string, unknown>>(sql: string, params?: unknown[]) { assert.match(sql, /ORDER BY event\.occurred_at DESC,event\.id DESC/u); values = params ?? []; return { rows, rowCount: rows.length } as unknown as QueryResult<Row>; }, release() { released = true; } };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const result = await listCustomerAccountAuditEvents(customerId, { limit: 2, offset: 4 }, () => pool);
  assert.equal(result.events.length, 2); assert.equal(result.hasNext, true);
  assert.equal(result.events[0]?.customerName, "Customer"); assert.equal(result.events[0]?.actorName, "Administrator");
  assert.equal(result.events[0]?.eventType, "suspended"); assert.equal(result.events[0]?.reason, "Reason 1");
  assert.deepEqual(values, [customerId, 3, 4]); assert.equal(released, true);
});
