import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import type { QueryResult, QueryResultRow } from "pg";
import { env } from "../config/env.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { listAdminAssignments, listCustomerPlanChangeRequests, createCustomerPlanChangeRequest } from "./subscriptionService.js";
import { createPaymentRequest, reviewPaymentRequest, savePaymentAccount } from "./paymentService.js";

const targetIsApproved = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

test("isolated PostgreSQL persists a paid plan request through manual payment activation", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  const customerId = randomUUID(), rejectedCustomerId = randomUUID(), adminId = randomUUID(), receiptId = randomUUID(), rejectedReceiptId = randomUUID();
  const suffix = randomUUID().replaceAll("-", "");
  const email = `subscription-${suffix}@example.test`;
  const client = await pool.connect();
  try {
    const schema = await client.query<{ plans: string | null; requests: string | null; payments: string | null }>(
      `SELECT to_regclass('public.customer_plans')::text plans,
              to_regclass('public.customer_plan_change_requests')::text requests,
              to_regclass('public.customer_payment_requests')::text payments`);
    assert.ok(schema.rows[0]?.plans && schema.rows[0]?.requests && schema.rows[0]?.payments,
      "plan and payment migrations must be applied to the isolated PostgreSQL test target");
    await client.query("BEGIN");
    await client.query(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
      VALUES($1,$2,'integration-test-only','Subscription Customer','client',true),($3,$4,'integration-test-only','Subscription Admin','admin',true),($5,$6,'integration-test-only','Rejection Customer','client',true)`,
    [customerId,email,adminId,`admin-${suffix}@example.test`,rejectedCustomerId,`rejected-${suffix}@example.test`]);
    await client.query("INSERT INTO public.customer_plan_assignments(user_id,plan_key) VALUES($1,'free') ON CONFLICT(user_id) DO UPDATE SET plan_key='free'", [customerId]);
    await client.query("INSERT INTO public.customer_plan_assignments(user_id,plan_key) VALUES($1,'free') ON CONFLICT(user_id) DO UPDATE SET plan_key='free'", [rejectedCustomerId]);
    const isolatedTransactionClient: DatabaseClient = {
      async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
        if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim().toUpperCase())) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        return client.query<Row>(sql, values as never);
      },
      release() {},
    };
    const transactionPool: ManagedDatabasePool = { async connect() { return isolatedTransactionClient; }, async end() {} };
    const getPool = () => transactionPool;

    await savePaymentAccount({ method: "cbe", accountHolder: "Integration Test", accountNumber: "0000000000", phoneNumber: null, instructions: "Isolated test instructions", isActive: true, reason: "Isolated integration fixture" }, adminId, getPool);
    const configuredPrice = await client.query<{id:string;amount:string}>("SELECT price.id,price.amount::text FROM public.customer_plan_prices price WHERE price.plan_key='basic' AND price.currency='ETB' AND price.billing_period='annual' AND price.is_active ORDER BY price.updated_at DESC LIMIT 1");
    assert.ok(configuredPrice.rows[0], "an active annual Professional price must be configured for checkout");
    const priceId = configuredPrice.rows[0]!.id;
    const request = await createCustomerPlanChangeRequest(customerId, "basic", "Please review", getPool);
    assert.equal(request.status, "awaiting_payment");
    assert.equal(request.currentPlanKey, "free");
    assert.equal((await listCustomerPlanChangeRequests(customerId, getPool))[0]?.id, request.id);
    await assert.rejects(createCustomerPlanChangeRequest(customerId, "premium", undefined, getPool), (error: unknown) => error instanceof Error && "code" in error && (error as { code: string }).code === "ACTIVE_PLAN_CHANGE_REQUEST");
    assert.equal((await listAdminAssignments({ limit: 20, offset: 0 }, getPool)).customers.some((assignment) => assignment.customerId === customerId && assignment.planKey === "free"), true);

    const assignmentBeforePayment = await client.query<{ plan_key: string }>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1", [customerId]);
    assert.equal(assignmentBeforePayment.rows[0]?.plan_key, "free");

    await client.query("INSERT INTO public.payment_receipts(id,customer_id,storage_key,media_type,size_bytes) VALUES($1,$2,$3,'image/png',1)", [receiptId,customerId,`${receiptId}.png`]);
    const submitted = await createPaymentRequest({ planChangeRequestId: request.id, priceId, method: "cbe", transactionReference: `TRX-${suffix.slice(0, 16)}`, receiptId }, customerId, getPool);
    assert.equal(submitted.status, "pending");
    assert.equal(submitted.currency, "ETB");
    assert.equal(submitted.amount, Number(configuredPrice.rows[0]!.amount));
    const activated = await reviewPaymentRequest(submitted.id, adminId, "approve", "Verified in isolated integration test", getPool);
    assert.equal(activated.status, "approved");
    const assignmentAfterPayment = await client.query<{ plan_key: string }>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1", [customerId]);
    assert.equal(assignmentAfterPayment.rows[0]?.plan_key, "basic");
    assert.equal((await listCustomerPlanChangeRequests(customerId, getPool))[0]?.status, "approved");

    const staleCustomerRequest = await createCustomerPlanChangeRequest(rejectedCustomerId, "basic", undefined, getPool);
    assert.equal(staleCustomerRequest.status,"awaiting_payment");
    await client.query("INSERT INTO public.payment_receipts(id,customer_id,storage_key,media_type,size_bytes) VALUES($1,$2,$3,'image/png',1)", [rejectedReceiptId,rejectedCustomerId,`${rejectedReceiptId}.png`]);
    const stalePayment = await createPaymentRequest({ planChangeRequestId: staleCustomerRequest.id, priceId, method: "cbe", transactionReference: `TRX2-${suffix.slice(0, 16)}`, receiptId: rejectedReceiptId }, rejectedCustomerId, getPool);
    await client.query("UPDATE public.customer_plan_change_requests SET status='rejected',decided_by_user_id=$2,decided_at=clock_timestamp(),decision_reason='Stale intent integration fixture' WHERE id=$1", [staleCustomerRequest.id,adminId]);
    assert.equal((await reviewPaymentRequest(stalePayment.id, adminId, "reject", "Stale associated request", getPool)).status, "rejected");
    assert.equal((await client.query<{ plan_key: string }>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1", [rejectedCustomerId])).rows[0]?.plan_key, "free");
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await pool.end();
  }
});
