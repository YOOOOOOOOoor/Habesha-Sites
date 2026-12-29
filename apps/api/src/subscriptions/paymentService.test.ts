import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { DatabaseError } from "pg";
import { ApiError } from "../errors/apiError.js";
import type { MediaStorage } from "../media/mediaStorage.js";
import { createLocalMediaStorage } from "../media/mediaStorage.js";
import { calculateSubscriptionActivationTimeline, cleanupAbandonedPaymentReceipts, createPaymentRequest, deleteUnsubmittedPaymentReceipt, getAdminPaymentRequest, listAdminPayments, listCustomerPaymentPrices, listCustomerPayments, MAX_PAYMENT_RECEIPT_BYTES, readPaymentReceipt, reviewPaymentRequest, savePaymentAccount, uploadPaymentReceipt,recordAdminCashPayment,normalizeCashPaymentDate } from "./paymentService.js";

const customerId = "00000000-0000-4000-8000-000000000001";
const adminId = "00000000-0000-4000-8000-000000000002";
const changeId = "00000000-0000-4000-8000-000000000003";
const priceId = "00000000-0000-4000-8000-000000000004";
const receiptId = "00000000-0000-4000-8000-000000000005";
const paymentId = "00000000-0000-4000-8000-000000000006";
const cashIdempotencyKey = "00000000-0000-4000-8000-000000000007";
const pending = { id: paymentId, plan_change_request_id: changeId, customer_id: customerId, plan_key: "basic", price_id: priceId, billing_period: "annual", amount: "250.00", currency: "ETB", method: "cbe", transaction_reference: "TRX-12345", receipt_id: receiptId, status: "pending", submitted_at: new Date("2026-10-01T00:00:00Z"), reviewed_by_user_id: null, reviewed_at: null, rejection_reason: null };

test("cash payment timestamp normalization preserves UTC microseconds", () => {
  assert.equal(normalizeCashPaymentDate("2026-11-24T12:00:00+03:00"), normalizeCashPaymentDate("2026-11-24T09:00:00Z"));
  assert.equal(normalizeCashPaymentDate("2026-11-24T04:00:00-05:00"), normalizeCashPaymentDate("2026-11-24T09:00:00Z"));
  assert.notEqual(normalizeCashPaymentDate("2026-11-24T09:00:00.123456Z"), normalizeCashPaymentDate("2026-11-24T09:00:00.123457Z"));
  assert.notEqual(normalizeCashPaymentDate("2026-11-24T09:00:00.123456Z"), normalizeCashPaymentDate("2026-11-24T09:00:00.123455Z"));
  assert.equal(normalizeCashPaymentDate("2026-11-24T09:00:00.1234567Z"), null, "excess precision is rejected, not truncated");
  for (const invalid of ["2026-02-30T09:00:00Z", "2026-11-24T09:00:00+14:01", "", "not-a-timestamp"]) {
    assert.equal(normalizeCashPaymentDate(invalid), null, invalid);
  }
});

test("renewals before expiry and during grace extend from the original expiry; post-grace renewal starts at approval",()=>{
  const approved=new Date("2026-11-20T12:00:00Z"),started=new Date("2025-11-16T00:00:00Z"),expiry=new Date("2026-11-16T00:00:00Z");
  const before=calculateSubscriptionActivationTimeline({subscription_state:"active",subscription_started_at:started,subscription_expires_at:expiry},"renewal","basic",new Date("2026-10-01T00:00:00Z"));
  const grace=calculateSubscriptionActivationTimeline({subscription_state:"grace",subscription_started_at:started,subscription_expires_at:expiry},"renewal","basic",approved);
  const after=calculateSubscriptionActivationTimeline({subscription_state:"expired",subscription_started_at:started,subscription_expires_at:expiry},"renewal","basic",new Date("2026-11-24T00:00:00Z"));
  assert.equal(before.renewalWithinGrace,true); assert.equal(grace.renewalWithinGrace,true); assert.equal(after.renewalWithinGrace,false);
  assert.equal(before.periodStartedAt.toISOString(),expiry.toISOString()); assert.equal(before.subscriptionStartedAt.toISOString(),started.toISOString());
  assert.equal(grace.periodStartedAt.toISOString(),expiry.toISOString()); assert.equal(grace.expiresAt.toISOString(),"2027-11-16T00:00:00.000Z");
  assert.equal(after.periodStartedAt.toISOString(),"2026-11-24T00:00:00.000Z"); assert.equal(after.subscriptionStartedAt.toISOString(),"2026-11-24T00:00:00.000Z");
  const monthlyBefore=calculateSubscriptionActivationTimeline({subscription_state:"active",subscription_started_at:started,subscription_expires_at:expiry},"renewal","basic",new Date("2026-11-01T00:00:00Z"),"monthly");
  const monthlyGrace=calculateSubscriptionActivationTimeline({subscription_state:"grace",subscription_started_at:started,subscription_expires_at:expiry},"renewal","basic",approved,"monthly");
  const monthlyAfter=calculateSubscriptionActivationTimeline({subscription_state:"expired",subscription_started_at:started,subscription_expires_at:expiry},"renewal","basic",new Date("2026-11-24T00:00:00Z"),"monthly");
  assert.equal(monthlyBefore.periodStartedAt.toISOString(),expiry.toISOString()); assert.equal(monthlyBefore.expiresAt?.toISOString(),"2026-12-16T00:00:00.000Z");
  assert.equal(monthlyGrace.periodStartedAt.toISOString(),expiry.toISOString()); assert.equal(monthlyGrace.expiresAt?.toISOString(),"2026-12-16T00:00:00.000Z");
  assert.equal(monthlyAfter.periodStartedAt.toISOString(),"2026-11-24T00:00:00.000Z"); assert.equal(monthlyAfter.expiresAt?.toISOString(),"2026-12-24T00:00:00.000Z");
  assert.equal(monthlyBefore.renewalWithinGrace,true); assert.equal(monthlyGrace.renewalWithinGrace,true); assert.equal(monthlyAfter.renewalWithinGrace,false);
});

test("monthly billing creates a one-calendar-month subscription period",()=>{
  const start=new Date("2026-01-31T12:00:00.000Z");
  const timeline=calculateSubscriptionActivationTimeline({subscription_state:"expired",subscription_started_at:null,subscription_expires_at:null},"plan_change","basic",start,"monthly");
  assert.equal(timeline.expiresAt?.toISOString(),"2026-02-28T12:00:00.000Z");
});

test("immediate upgrade creates a full-price purchased period without extending paid expiry",()=>{
  const started=new Date("2025-11-16T00:00:00Z"),expiry=new Date("2026-12-01T00:00:00Z"),approved=new Date("2026-11-24T12:00:00Z");
  const upgrade=calculateSubscriptionActivationTimeline({subscription_state:"active",subscription_started_at:started,subscription_expires_at:expiry},"plan_change","basic",approved);
  assert.equal(upgrade.immediateUpgrade,true); assert.equal(upgrade.eventType,"upgraded");
  assert.equal(upgrade.periodStartedAt.toISOString(),approved.toISOString()); assert.equal(upgrade.subscriptionStartedAt.toISOString(),started.toISOString());
  assert.equal(upgrade.expiresAt.toISOString(),expiry.toISOString());
});

function poolFor(handler: (sql: string, values?: unknown[]) => Record<string, unknown>[] | Promise<Record<string, unknown>[]>) {
  const statements: string[] = [];
  const parameters: Array<unknown[] | undefined> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      statements.push(sql.trim());
      parameters.push(values);
      let rows = await handler(sql.trim(), values);
      if (!rows.length && sql.startsWith("INSERT INTO public.customer_subscription_events")) rows = [{id:"subscription-event-id"}];
      if (!rows.length && sql.startsWith("INSERT INTO public.customer_subscriptions")) rows = [{id:"subscription-id",current_period_id:null}];
      if (!rows.length && sql.startsWith("SELECT version.id,version.display_name")) rows = [{id:"configuration-id",display_name:"Professional",feature_snapshot:{website_limit:5}}];
      if (!rows.length && sql.startsWith("SELECT billing_period,price_version_id FROM public.customer_payment_requests")) rows = [{billing_period:"annual",price_version_id:"price-version-id"}];
      if (!rows.length && sql.startsWith("SELECT version.billing_period,version.id AS price_version_id")) rows = [{billing_period:"annual",price_version_id:"cash-price-version-id"}];
      if (!rows.length && sql.startsWith("INSERT INTO public.customer_plan_price_versions")) rows = [{id:"cash-price-version-id"}];
      if (!rows.length && sql.startsWith("SELECT coalesce(max(sequence_number)")) rows = [{next_sequence:1}];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { getPool: () => pool, statements, parameters };
}

test("customer payment history returns only explicitly linked subscription periods", async () => {
  const linked = { ...pending, status: "approved", reviewed_at: new Date("2026-10-02T00:00:00Z"), subscription_period_started_at: new Date("2026-10-02T00:00:00Z"), subscription_period_ends_at: new Date("2027-10-02T00:00:00Z"), subscription_period_plan_key: "basic", subscription_period_billing_period: "annual" };
  const unlinked = { ...pending, id: "00000000-0000-4000-8000-000000000009", status: "rejected", rejection_reason: "Receipt unclear", pricing_snapshot: { originalAmount: 300 }, subscription_period_started_at: null, subscription_period_ends_at: null, subscription_period_plan_key: null, subscription_period_billing_period: null };
  const mock = poolFor((sql) => {
    assert.match(sql, /LEFT JOIN public\.customer_subscription_periods period ON period\.payment_request_id=request\.id/u);
    return [linked, unlinked];
  });
  const result = await listCustomerPayments(customerId, mock.getPool);
  assert.deepEqual(result.requests[0]?.subscriptionPeriod, { startedAt: "2026-10-02T00:00:00.000Z", endsAt: "2027-10-02T00:00:00.000Z", planKey: "basic", billingPeriod: "annual" });
  assert.equal(result.requests[1]?.subscriptionPeriod, undefined);
  assert.equal(result.requests[1]?.pricingSnapshot, null);
  assert.equal(result.requests[1]?.amount, 250);
  assert.equal(result.requests[1]?.rejectionReason, "Receipt unclear");
});

test("admin payment queue and detail include the existing renewal or plan-change purpose", async () => {
  const adminRow = { ...pending, customer_id: customerId, customer_name: "Customer", customer_email: "customer@example.test", request_type: "renewal" };
  const mock = poolFor(sql => sql.startsWith("SELECT count(*)") ? [{ total: "1" }] : [adminRow]);
  const queue = await listAdminPayments({ status: "pending", limit: 20, offset: 0 }, mock.getPool);
  assert.equal(queue.requests[0]?.requestType, "renewal");
  const detail = await getAdminPaymentRequest(paymentId, mock.getPool);
  assert.equal(detail.requestType, "renewal");
  assert.ok(mock.statements.filter(sql => sql.includes("customer_plan_change_requests change ON change.id=request.plan_change_request_id")).length >= 2);
});

function png(): Buffer {
  const chunk = (name: string, data: Buffer) => { const value = Buffer.alloc(12 + data.length); value.writeUInt32BE(data.length); value.write(name, 4, "ascii"); data.copy(value, 8); return value; };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",Buffer.from([0])),chunk("IEND",Buffer.alloc(0))]);
}

test("payment submission snapshots configured price and does not activate a plan", async () => {
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT requested_plan_key")) return [{ requested_plan_key: "basic", status: "awaiting_payment" }];
    if (sql.startsWith("SELECT price.id,price.plan_key,price.billing_period,price.amount,price.currency")) return [{ id: priceId, plan_key: "basic", billing_period: "annual", amount: "250.00", currency: "ETB" }];
    if (sql.startsWith("SELECT 1 FROM public.payment_accounts")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT id FROM public.payment_receipts")) return [{ id: receiptId }];
    if (sql.startsWith("INSERT INTO public.customer_payment_requests")) return [{ ...pending }];
    return [];
  });
  const result = await createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "TRX-12345", receiptId }, customerId, mock.getPool);
  assert.equal(result.amount, 250);
  assert.equal(result.currency, "ETB");
  assert.equal(result.billingPeriod, "annual");
  assert.equal(result.status, "pending");
  assert.equal(mock.statements.some((sql) => sql.includes("UPDATE public.customer_plan_assignments")), false);
  assert.equal(mock.statements.some((sql) => /UPDATE\s+public\.customer_lifecycles[\s\S]*subscription_expires_at/iu.test(sql)), false, "pending payment submission cannot extend or pause the paid subscription clock");
  assert.match(mock.statements.find((sql) => sql.startsWith("SELECT price.id,price.plan_key"))!, /plan\.is_public/u);
  const paymentInsert=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_payment_requests"));
  const notificationInsert=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_notifications"));
  assert.ok(paymentInsert>=0&&notificationInsert>paymentInsert,"payment submitted notification follows the successful payment insert in the same transaction");
  assert.equal(mock.parameters[notificationInsert]?.[1],"payment_submitted");
  assert.equal(mock.parameters[notificationInsert]?.[0],customerId);
  assert.equal(mock.statements.at(-1), "COMMIT");
});

test("a rejected request cannot reuse its stale payment quote for another attempt", async () => {
  const mock = poolFor((sql) => sql.startsWith("SELECT requested_plan_key") ? [{ requested_plan_key: "basic", status: "rejected", request_type: "plan_change" }] : []);
  await assert.rejects(createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "RETRY-1234", receiptId }, customerId, mock.getPool), (error: unknown) => error instanceof ApiError && error.code === "PLAN_CHANGE_NOT_READY_FOR_PAYMENT");
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT INTO public.customer_payment_requests")), false);
});

test("a rejected payment attempt can never be approved by a repeated or stale admin action", async () => {
  const statements: string[] = [];
  const mock = poolFor((sql) => { statements.push(sql); if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...pending, status: "rejected", reviewed_by_user_id: adminId, reviewed_at: new Date(), rejection_reason: "Incorrect reference" }]; if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [{ customer_id: customerId, status: "rejected", current_plan_key: "free", requested_plan_key: "basic", request_type: "plan_change" }]; return []; });
  await assert.rejects(reviewPaymentRequest(paymentId, adminId, "approve", undefined, mock.getPool), (error: unknown) => error instanceof ApiError && error.code === "PAYMENT_REQUEST_ALREADY_REVIEWED");
  assert.equal(statements.some((sql) => sql.startsWith("UPDATE public.customer_plan_assignments") || sql.startsWith("INSERT INTO public.customer_plan_assignments")), false);
  assert.equal(mock.statements.at(-1), "ROLLBACK");
});

test("a conflicting pending retry is rejected by the existing one-pending-per-request constraint", async () => {
  const conflict = Object.assign(new Error("duplicate pending payment"), { code: "23505" });
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT requested_plan_key")) return [{ requested_plan_key: "basic", status: "awaiting_payment", request_type: "plan_change" }];
    if (sql.startsWith("SELECT price.id,price.plan_key,price.billing_period")) return [{ id: priceId, plan_key: "basic", billing_period: "annual", amount: "250.00", currency: "ETB", current_price_version_id: "00000000-0000-4000-8000-000000000007" }];
    if (sql.startsWith("SELECT 1 FROM public.payment_accounts")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT id FROM public.payment_receipts")) return [{ id: receiptId }];
    if (sql.startsWith("INSERT INTO public.customer_payment_requests")) throw conflict;
    return [];
  });
  await assert.rejects(createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "RETRY-5678", receiptId }, customerId, mock.getPool), (error: unknown) => error instanceof ApiError && error.code === "PAYMENT_REQUEST_CONFLICT");
  assert.equal(mock.statements.at(-1), "ROLLBACK");
});

test("payment submission calculates promotion server-side and stores immutable quote terms",async()=>{
  const start=new Date("2026-11-01T00:00:00Z"),end=new Date("2026-12-01T00:00:00Z");let insertValues:unknown[]|undefined;
  const mock=poolFor((sql,values)=>{
    if(sql.startsWith("SELECT requested_plan_key"))return[{requested_plan_key:"basic",status:"awaiting_payment",request_type:"plan_change"}];
    if(sql.startsWith("SELECT price.id,price.plan_key,price.billing_period"))return[{id:priceId,plan_key:"basic",billing_period:"monthly",amount:"100.00",currency:"ETB",current_price_version_id:"00000000-0000-4000-8000-000000000007",promotion_id:"00000000-0000-4000-8000-000000000008",promotion_name:"Offer",promotion_percentage:"15.00",promotion_starts_at:start,promotion_ends_at:end}];
    if(sql.startsWith("SELECT 1 FROM public.payment_accounts"))return[{ok:1}];if(sql.startsWith("SELECT id FROM public.payment_receipts"))return[{id:receiptId}];
    if(sql.startsWith("INSERT INTO public.customer_payment_requests")){insertValues=values;return[{...pending,amount:"85.00",billing_period:"monthly",pricing_snapshot:JSON.parse(String(values?.[11]))}];}return[];
  });
  const result=await createPaymentRequest({planChangeRequestId:changeId,priceId,method:"cbe",transactionReference:"PROMO-123",receiptId},customerId,mock.getPool);
  assert.equal(result.amount,85);assert.equal(result.pricingSnapshot?.originalAmount,100);assert.equal(result.pricingSnapshot?.discountAmount,15);assert.equal(result.pricingSnapshot?.finalAmount,85);assert.equal(result.pricingSnapshot?.promotion?.id,"00000000-0000-4000-8000-000000000008");
  assert.equal(insertValues?.[6],85);assert.equal(JSON.parse(String(insertValues?.[11])).priceVersionId,"00000000-0000-4000-8000-000000000007");
  assert.match(mock.statements.find(sql=>sql.startsWith("INSERT INTO public.customer_payment_requests"))!,/pricing_snapshot/u);
});

test("monthly payment uses the configured calculated price while yearly payment uses the unchanged yearly price", async () => {
  for (const configured of [
    { billingPeriod: "monthly", amount: "120.00", expected: 120 },
    { billingPeriod: "annual", amount: "1200.00", expected: 1200 },
  ]) {
    let persistedAmount: unknown;
    let persistedPeriod: unknown;
    const mock = poolFor((sql, values) => {
      if (sql.startsWith("SELECT requested_plan_key")) return [{ requested_plan_key: "basic", status: "awaiting_payment", request_type: "plan_change" }];
      if (sql.startsWith("SELECT price.id,price.plan_key,price.billing_period")) return [{ id: priceId, plan_key: "basic", billing_period: configured.billingPeriod, amount: configured.amount, currency: "ETB", current_price_version_id: "00000000-0000-4000-8000-000000000007" }];
      if (sql.startsWith("SELECT 1 FROM public.payment_accounts")) return [{ ok: 1 }];
      if (sql.startsWith("SELECT id FROM public.payment_receipts")) return [{ id: receiptId }];
      if (sql.startsWith("INSERT INTO public.customer_payment_requests")) {
        persistedAmount = values?.[6]; persistedPeriod = values?.[5];
        return [{ ...pending, amount: String(values?.[6]), billing_period: String(values?.[5]), pricing_snapshot: JSON.parse(String(values?.[11])) }];
      }
      return [];
    });
    const result = await createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: `CANONICAL-${configured.billingPeriod}`, receiptId }, customerId, mock.getPool);
    assert.equal(result.amount, configured.expected);
    assert.equal(persistedAmount, configured.expected);
    assert.equal(persistedPeriod, configured.billingPeriod);
    assert.equal(result.pricingSnapshot?.originalAmount, configured.expected);
  }
});

test("monthly and yearly promotions discount only their matching configured price period", async () => {
  for (const configured of [
    { billingPeriod: "monthly", amount: "120.00", finalAmount: 108 },
    { billingPeriod: "annual", amount: "1200.00", finalAmount: 1080 },
  ]) {
    const mock = poolFor((sql, values) => {
      if (sql.startsWith("SELECT requested_plan_key")) return [{ requested_plan_key: "basic", status: "awaiting_payment", request_type: "plan_change" }];
      if (sql.startsWith("SELECT price.id,price.plan_key,price.billing_period")) return [{ id: priceId, plan_key: "basic", billing_period: configured.billingPeriod, amount: configured.amount, currency: "ETB", current_price_version_id: "00000000-0000-4000-8000-000000000007", promotion_id: "00000000-0000-4000-8000-000000000008", promotion_name: `${configured.billingPeriod} offer`, promotion_percentage: "10.00", promotion_starts_at: new Date("2026-01-01T00:00:00Z"), promotion_ends_at: new Date("2027-01-01T00:00:00Z") }];
      if (sql.startsWith("SELECT 1 FROM public.payment_accounts")) return [{ ok: 1 }];
      if (sql.startsWith("SELECT id FROM public.payment_receipts")) return [{ id: receiptId }];
      if (sql.startsWith("INSERT INTO public.customer_payment_requests")) return [{ ...pending, amount: String(values?.[6]), billing_period: String(values?.[5]), pricing_snapshot: JSON.parse(String(values?.[11])) }];
      return [];
    });
    const result = await createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: `PERIOD-PROMO-${configured.billingPeriod}`, receiptId }, customerId, mock.getPool);
    assert.equal(result.billingPeriod, configured.billingPeriod);
    assert.equal(result.amount, configured.finalAmount);
    assert.equal(result.pricingSnapshot?.originalAmount, Number(configured.amount));
    assert.equal(result.pricingSnapshot?.discountAmount, Number(configured.amount) - configured.finalAmount);
    assert.match(mock.statements.find(sql => sql.startsWith("SELECT price.id,price.plan_key,price.billing_period"))!, /billing_period='both' OR billing_period=price\.billing_period/u);
  }
});

test("renewal payment must use the canonical next-renewal billing preference",async()=>{
  const statements:string[]=[];
  const mock=poolFor((sql)=>{
    statements.push(sql);
    if(sql.startsWith("SELECT subscription.customer_id"))return[{cancel_at_period_end:false,scheduled_downgrade_plan_key:"free",scheduled_downgrade_applied_at:new Date("2026-10-01T00:00:00Z"),renewal_billing_period:"monthly",current_billing_period:"annual"}];
    if(sql.startsWith("SELECT requested_plan_key"))return[{requested_plan_key:"basic",status:"awaiting_payment",request_type:"renewal"}];
    if(sql.startsWith("SELECT price.id,price.plan_key,price.billing_period"))return[{id:priceId,plan_key:"basic",billing_period:"monthly",amount:"100.00",currency:"ETB",current_price_version_id:"00000000-0000-4000-8000-000000000007"}];
    if(sql.startsWith("SELECT 1 FROM public.payment_accounts"))return[{ok:1}];
    if(sql.startsWith("SELECT id FROM public.payment_receipts"))return[{id:receiptId}];
    if(sql.startsWith("INSERT INTO public.customer_payment_requests"))return[{...pending,billing_period:"monthly",pricing_snapshot:{priceVersionId:"00000000-0000-4000-8000-000000000007",originalAmount:100,discountAmount:0,finalAmount:100,promotion:null}}];
    return[];
  });
  const result=await createPaymentRequest({planChangeRequestId:changeId,priceId,method:"cbe",transactionReference:"NEXT-RENEWAL-123",receiptId},customerId,mock.getPool);
  assert.equal(result.billingPeriod,"monthly");
  assert.ok(statements.some(sql=>sql.includes("subscription.renewal_billing_period")));
});

test("a pending scheduled downgrade still blocks renewal payment submission",async()=>{
  const mock=poolFor(sql=>{
    if(sql.startsWith("SELECT subscription.customer_id"))return[{cancel_at_period_end:false,scheduled_downgrade_plan_key:"free",scheduled_downgrade_applied_at:null,renewal_billing_period:"monthly",current_billing_period:"annual"}];
    if(sql.startsWith("SELECT requested_plan_key"))return[{requested_plan_key:"basic",status:"awaiting_payment",request_type:"renewal"}];
    return[];
  });
  await assert.rejects(
    createPaymentRequest({planChangeRequestId:changeId,priceId,method:"cbe",transactionReference:"PENDING-DOWNGRADE-123",receiptId},customerId,mock.getPool),
    (error:unknown)=>error instanceof ApiError&&error.code==="SUBSCRIPTION_DOWNGRADE_PENDING",
  );
  assert.equal(mock.statements.some(sql=>sql.startsWith("SELECT price.id,price.plan_key,price.billing_period")),false);
});

test("renewal payment rejects a period different from the canonical next-renewal preference",async()=>{
  const mock=poolFor(sql=>{
    if(sql.startsWith("SELECT subscription.customer_id"))return[{cancel_at_period_end:false,scheduled_downgrade_plan_key:null,renewal_billing_period:"monthly",current_billing_period:"annual"}];
    if(sql.startsWith("SELECT requested_plan_key"))return[{requested_plan_key:"basic",status:"awaiting_payment",request_type:"renewal"}];
    if(sql.startsWith("SELECT price.id,price.plan_key,price.billing_period"))return[{id:priceId,plan_key:"basic",billing_period:"annual",amount:"250.00",currency:"ETB",current_price_version_id:"00000000-0000-4000-8000-000000000007"}];
    return[];
  });
  await assert.rejects(createPaymentRequest({planChangeRequestId:changeId,priceId,method:"cbe",transactionReference:"WRONG-TERM-123",receiptId},customerId,mock.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="RENEWAL_BILLING_PERIOD_MISMATCH");
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_payment_requests")),false);
});

test("a 100 percent promotion is blocked before a manual payment row can be created",async()=>{
  const mock=poolFor(sql=>{if(sql.startsWith("SELECT requested_plan_key"))return[{requested_plan_key:"basic",status:"awaiting_payment",request_type:"plan_change"}];if(sql.startsWith("SELECT price.id,price.plan_key,price.billing_period"))return[{id:priceId,plan_key:"basic",billing_period:"annual",amount:"100.00",currency:"ETB",current_price_version_id:"00000000-0000-4000-8000-000000000007",promotion_id:"00000000-0000-4000-8000-000000000008",promotion_name:"Free",promotion_percentage:"100.00"}];return[];});
  await assert.rejects(createPaymentRequest({planChangeRequestId:changeId,priceId,method:"cbe",transactionReference:"FULL-123",receiptId},customerId,mock.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="PROMOTION_FINAL_PRICE_INVALID");
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_payment_requests")),false);
});

test("customer payment-price projection exposes only configured active prices with their submit IDs", async () => {
  const mock = poolFor((sql) => sql.startsWith("SELECT price.id,price.plan_key,price.currency,price.billing_period,price.amount") ? [{ id: priceId, plan_key: "basic", currency: "ETB", billing_period: "annual", amount: "250.00" }] : []);
  assert.deepEqual(await listCustomerPaymentPrices(mock.getPool), { prices: [{ id: priceId, planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 250 }] });
  assert.match(mock.statements[0]!, /price\.is_active AND plan\.is_active AND plan\.is_public AND price\.amount > 0/u);
});

test("payment submission isolates plan-change requests to the authenticated customer", async () => {
  const mock = poolFor((sql) => sql.startsWith("SELECT requested_plan_key") ? [] : []);
  await assert.rejects(createPaymentRequest({ planChangeRequestId: changeId, priceId, method: "cbe", transactionReference: "TRX-12345", receiptId }, customerId, mock.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 404);
  assert.deepEqual(mock.parameters.find((values) => values?.length === 2), [changeId, customerId]);
  assert.equal(mock.statements.at(-1), "ROLLBACK");
});

test("receipt upload rejects executable bytes and privately stores validated generated image keys", async () => {
  let storedKey = "";
  const storage: MediaStorage = { async write(key) { storedKey = key; }, async read() { return png(); }, async remove() {} };
  const invalid = poolFor(() => []);
  await assert.rejects(uploadPaymentReceipt(customerId, Buffer.from("<svg/onload=alert(1)>"), storage, invalid.getPool), (error: unknown) => error instanceof ApiError);
  assert.equal(storedKey, "");
  const mock = poolFor((sql) => sql.startsWith("INSERT INTO public.payment_receipts") ? [] : []);
  const uploaded = await uploadPaymentReceipt(customerId, png(), storage, mock.getPool);
  assert.match(uploaded.receiptId, /^[0-9a-f-]{36}$/u);
  assert.match(storedKey, /^[0-9a-f-]{36}\.png$/u);
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT INTO public.payment_receipts")), true);
  assert.equal(mock.statements.some((sql) => sql.includes("customer_plan_assignments")), false);
});

test("receipt upload accepts exactly 5 MiB and rejects the next byte before storage", async () => {
  let writes = 0;
  const storage: MediaStorage = { async write() { writes += 1; }, async read() { return png(); }, async remove() {} };
  const chunk = (name: string, data: Buffer) => { const value = Buffer.alloc(12 + data.length); value.writeUInt32BE(data.length); value.write(name, 4, "ascii"); data.copy(value, 8); return value; };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  const exactLimit = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header), chunk("IDAT", Buffer.alloc(MAX_PAYMENT_RECEIPT_BYTES - 57)), chunk("IEND", Buffer.alloc(0))]);
  const accepted = poolFor(() => []);
  assert.equal((await uploadPaymentReceipt(customerId, exactLimit, storage, accepted.getPool)).sizeBytes, MAX_PAYMENT_RECEIPT_BYTES);
  assert.equal(writes, 1);
  await assert.rejects(uploadPaymentReceipt(customerId, Buffer.alloc(MAX_PAYMENT_RECEIPT_BYTES + 1), storage, accepted.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 413);
  assert.equal(writes, 1);
});

test("receipt retrieval scopes customer access by owner and returns not found across accounts", async () => {
  const mock = poolFor(() => []);
  const storage: MediaStorage = { async write() {}, async read() { return Buffer.alloc(0); }, async remove() {} };
  await assert.rejects(readPaymentReceipt(receiptId, customerId, false, storage, mock.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 404);
  assert.deepEqual(mock.statements, ["SELECT receipt.storage_key, receipt.media_type FROM public.payment_receipts receipt\n       WHERE receipt.id=$1 AND ($3::boolean OR receipt.customer_id=$2)"]);
});

test("administrator receipt viewing remains authorized through the private receipt lookup", async () => {
  const bytes = png();
  const mock = poolFor(() => [{ storage_key: "private-receipt.png", media_type: "image/png" }]);
  const storage: MediaStorage = { async write() {}, async read(key) { assert.equal(key, "private-receipt.png"); return bytes; }, async remove() {} };
  assert.deepEqual(await readPaymentReceipt(receiptId, adminId, true, storage, mock.getPool), { bytes, mediaType: "image/png" });
  assert.deepEqual(mock.parameters[0], [receiptId, adminId, true]);
});

test("customer can remove only an unsubmitted receipt that belongs to them", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "habesha-receipt-replace-"));
  context.after(async () => rm(directory, { recursive: true, force: true }));
  const storage = createLocalMediaStorage(directory);
  const storageKey = `${receiptId}.png`;
  await storage.write(storageKey, png());
  let removedFromStorage = false;
  const owned = poolFor((sql, values) => {
    if (sql.startsWith("SELECT storage_key FROM public.payment_receipts")) { assert.deepEqual(values, [receiptId, customerId]); return [{ storage_key: storageKey }]; }
    if (sql.startsWith("SELECT 1 FROM public.customer_payment_requests")) return [];
    if (sql.startsWith("DELETE FROM public.payment_receipts")) return [{ id: receiptId }];
    return [];
  });
  const wrappedStorage: MediaStorage = { write: storage.write, read: storage.read, async remove(key) { removedFromStorage = true; await storage.remove(key); } };
  assert.deepEqual(await deleteUnsubmittedPaymentReceipt(receiptId, customerId, wrappedStorage, owned.getPool), { receiptId, deleted: true });
  assert.equal(removedFromStorage, true);
  await assert.rejects(readFile(join(directory, storageKey)), { code: "ENOENT" });

  let protectedRemoveCalled = false;
  const protectedStorage: MediaStorage = { write: storage.write, read: storage.read, async remove() { protectedRemoveCalled = true; } };
  const submitted = poolFor((sql) => sql.startsWith("SELECT storage_key FROM public.payment_receipts") ? [{ storage_key: storageKey }] : sql.startsWith("SELECT 1 FROM public.customer_payment_requests") ? [{ ok: 1 }] : []);
  await assert.rejects(deleteUnsubmittedPaymentReceipt(receiptId, customerId, protectedStorage, submitted.getPool), (error: unknown) => error instanceof ApiError && error.code === "PAYMENT_RECEIPT_ALREADY_SUBMITTED");
  assert.equal(protectedRemoveCalled, false);
  assert.equal(submitted.statements.some((sql) => sql.startsWith("DELETE FROM public.payment_receipts")), false);

  const storageFailure = poolFor((sql) => sql.startsWith("SELECT storage_key FROM public.payment_receipts") ? [{ storage_key: storageKey }] : []);
  const failingStorage: MediaStorage = { write: storage.write, read: storage.read, async remove() { throw new Error("synthetic receipt removal failure"); } };
  await assert.rejects(deleteUnsubmittedPaymentReceipt(receiptId, customerId, failingStorage, storageFailure.getPool), /synthetic receipt removal failure/u);
  assert.equal(storageFailure.statements.some((sql) => sql.startsWith("DELETE FROM public.payment_receipts")), false);
  assert.equal(storageFailure.statements.at(-1), "ROLLBACK");

  const foreign = poolFor((sql, values) => { if (sql.startsWith("SELECT storage_key FROM public.payment_receipts")) assert.deepEqual(values, [receiptId, "another-customer"]); return []; });
  await assert.rejects(deleteUnsubmittedPaymentReceipt(receiptId, "another-customer", storage, foreign.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 404);
});

test("abandoned receipt cleanup removes only stale unreferenced files and is retry-safe", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "habesha-receipt-cleanup-"));
  context.after(async () => rm(directory, { recursive: true, force: true }));
  const storage = createLocalMediaStorage(directory);
  const oldKey = "00000000-0000-4000-8000-000000000021.png";
  const recentKey = "00000000-0000-4000-8000-000000000022.png";
  const referencedKey = "00000000-0000-4000-8000-000000000023.png";
  await Promise.all([oldKey, recentKey, referencedKey].map((key) => storage.write(key, png())));
  let oldCandidateExists = true;
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT receipt.id,receipt.customer_id,receipt.storage_key")) {
      assert.match(sql, /created_at < clock_timestamp\(\) - \(\$1::int \* interval '1 day'\)/u);
      assert.match(sql, /NOT EXISTS \(SELECT 1 FROM public\.customer_payment_requests payment WHERE payment\.receipt_id=receipt\.id\)/u);
      assert.match(sql, /FOR UPDATE OF receipt SKIP LOCKED/u);
      return oldCandidateExists ? [{ id: "00000000-0000-4000-8000-000000000021", customer_id: customerId, storage_key: oldKey }] : [];
    }
    if (sql.startsWith("DELETE FROM public.payment_receipts")) { oldCandidateExists = false; return [{ id: "00000000-0000-4000-8000-000000000021" }]; }
    return [];
  });
  assert.equal(await cleanupAbandonedPaymentReceipts(storage, mock.getPool), 1);
  assert.equal(await cleanupAbandonedPaymentReceipts(storage, mock.getPool), 0);
  await assert.rejects(readFile(join(directory, oldKey)), { code: "ENOENT" });
  assert.deepEqual(await storage.read(recentKey), png());
  assert.deepEqual(await storage.read(referencedKey), png());
});

test("cleanup storage failure rolls back metadata work so a later retry can finish", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "habesha-receipt-cleanup-retry-"));
  context.after(async () => rm(directory, { recursive: true, force: true }));
  const storage = createLocalMediaStorage(directory);
  const storageKey = "00000000-0000-4000-8000-000000000024.png";
  await storage.write(storageKey, png());
  let deleted = false;
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT receipt.id,receipt.customer_id,receipt.storage_key")) return deleted ? [] : [{ id: "00000000-0000-4000-8000-000000000024", customer_id: customerId, storage_key: storageKey }];
    if (sql.startsWith("DELETE FROM public.payment_receipts")) { deleted = true; return [{ id: "00000000-0000-4000-8000-000000000024" }]; }
    return [];
  });
  const failOnce: MediaStorage = { write: storage.write, read: storage.read, async remove(key) { if (!deleted) throw new Error("temporary storage failure"); await storage.remove(key); } };
  await assert.rejects(cleanupAbandonedPaymentReceipts(failOnce, mock.getPool), /temporary storage failure/u);
  assert.equal(mock.statements.at(-1), "ROLLBACK");
  await storage.remove(storageKey);
  assert.equal(await cleanupAbandonedPaymentReceipts(storage, mock.getPool), 1);
});

test("payment approval during trial starts paid access at approval time and records saved price and plan snapshots atomically", async () => {
  const calls: string[] = [];
  const verifiedAt = new Date("2026-11-16T00:00:00Z");
  const trialStartedAt = new Date("2026-11-10T00:00:00Z");
  const trialExpiresAt = new Date("2026-11-20T00:00:00Z");
  let status = "pending";
  const mock = poolFor((sql) => {
    calls.push(sql);
    if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...pending, status }];
    if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [{ customer_id: customerId, status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "basic", request_type: "plan_change" }];
    if (sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments")) return [{ plan_key: "free" }];
    if (sql.startsWith("SELECT 1 FROM public.customer_plans")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT 1 FROM public.customer_plan_prices")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT subscription_state,subscription_started_at")) return [{ subscription_state: "awaiting_payment", subscription_started_at: null, subscription_expires_at: null }];
    if (sql.startsWith("SELECT clock_timestamp()")) return [{ verified_at: verifiedAt }];
    if (sql.startsWith("UPDATE public.customer_lifecycles SET trial_state='expired'")) return [{ trial_started_at: trialStartedAt, trial_expires_at: trialExpiresAt, trial_duration_seconds: 10 * 86400, trial_plan_key: "basic", trial_configuration_version_id: "trial-config-id", trial_ended_at: verifiedAt, action: "converted" }];
    if (sql.startsWith("SELECT $1::timestamptz")) return [{ expires_at: new Date("2027-11-16T00:00:00Z") }];
    if (sql.startsWith("UPDATE public.customer_payment_requests SET status='approved'")) { status = "approved"; return []; }
    return [];
  });
  const result = await reviewPaymentRequest(paymentId, adminId, "approve", "Verified against bank statement", mock.getPool);
  assert.equal(result.status, "approved");
  assert.ok(calls.findIndex((sql) => sql.includes("FOR UPDATE")) < calls.findIndex((sql) => sql.startsWith("INSERT INTO public.customer_plan_assignments")));
  assert.equal(calls.filter((sql) => sql.startsWith("SELECT id,plan_change_request_id")).every((sql) => /^SELECT id,plan_change_request_id,website_id,[\s\S]*,customer_id FROM public\.customer_payment_requests/u.test(sql)), true);
  assert.ok(calls.some((sql) => sql.startsWith("INSERT INTO public.customer_plan_assignment_events")));
  assert.ok(calls.some((sql) => sql.startsWith("INSERT INTO public.payment_audit_events")));
  assert.ok(calls.some((sql) => sql.startsWith("INSERT INTO public.customer_trial_audit_events")), "trial conversion history is preserved");
  const trialUpdateIndex = mock.statements.findIndex((sql) => sql.startsWith("UPDATE public.customer_lifecycles SET trial_state='expired'"));
  assert.equal(new Date(mock.parameters[trialUpdateIndex]?.[1] as Date | string).getTime(), verifiedAt.getTime(), "trial ends at payment approval time");
  const periodInsertIndex = mock.statements.findIndex((sql) => sql.startsWith("INSERT INTO public.customer_subscription_periods"));
  assert.ok(periodInsertIndex >= 0);
  assert.equal(mock.parameters[periodInsertIndex]?.[6], "annual");
  assert.equal(mock.parameters[periodInsertIndex]?.[7], "configuration-id");
  assert.equal(mock.parameters[periodInsertIndex]?.[8], "price-version-id");
  assert.equal(new Date(mock.parameters[periodInsertIndex]?.[9] as Date | string).getTime(), verifiedAt.getTime(), "paid term starts at approval time");
  assert.equal(mock.parameters[periodInsertIndex]?.[12], "payment");
  assert.equal(calls.some((sql) => sql.startsWith("UPDATE public.websites site")), false);
  assert.equal(calls.some((sql) => sql.includes("SET status='active',lifecycle_suspended=false")), false);
  assert.equal(calls.at(-1), "COMMIT");
});

test("review rejects a repeated approval and a failed assignment rolls back the entire transaction", async () => {
  const alreadyApproved = poolFor((sql) => sql.startsWith("SELECT id,plan_change_request_id") ? [{ ...pending, status: "approved" }] : []);
  await assert.rejects(reviewPaymentRequest(paymentId, adminId, "approve", undefined, alreadyApproved.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 409);
  assert.equal(alreadyApproved.statements.at(-1), "ROLLBACK");
  const failedActivation = poolFor((sql) => {
    if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...pending }];
    if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [{ customer_id: customerId, status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "basic", request_type: "plan_change" }];
    if (sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments")) return [{ plan_key: "free" }];
    if (sql.startsWith("SELECT 1 FROM public.customer_plans")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT 1 FROM public.customer_plan_prices")) return [{ ok: 1 }];
    if (sql.startsWith("SELECT subscription_state,subscription_started_at")) return [{ subscription_state: "awaiting_payment", subscription_started_at: null, subscription_expires_at: null }];
    if (sql.startsWith("SELECT clock_timestamp()")) return [{ verified_at: new Date("2026-11-16T00:00:00Z") }];
    if (sql.startsWith("SELECT $1::timestamptz")) return [{ expires_at: new Date("2027-11-16T00:00:00Z") }];
    if (sql.startsWith("INSERT INTO public.customer_plan_assignments")) throw new Error("assignment failed");
    return [];
  });
  await assert.rejects(reviewPaymentRequest(paymentId, adminId, "approve", undefined, failedActivation.getPool), /assignment failed/u);
  assert.equal(failedActivation.statements.at(-1), "ROLLBACK");
  assert.equal(failedActivation.statements.some((sql) => sql.startsWith("INSERT INTO public.payment_audit_events")), false);
  assert.equal(failedActivation.statements.some((sql) => sql.startsWith("INSERT INTO public.customer_notifications")), false, "a failed activation does not commit a customer notification");
});

test("rejection requires a reason and never activates the subscription", async () => {
  const mock = poolFor((sql) => {
    if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...pending }];
    if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [{ customer_id: customerId, status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "basic" }];
    if (sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments")) return [{ plan_key: "free" }];
    return [];
  });
  await assert.rejects(reviewPaymentRequest(paymentId, adminId, "reject", "  ", mock.getPool), (error: unknown) => error instanceof ApiError && error.code === "PAYMENT_REJECTION_REASON_REQUIRED");
  assert.equal(mock.statements.length, 0);
  const rejected = await reviewPaymentRequest(paymentId, adminId, "reject", "Reference could not be verified", mock.getPool);
  assert.equal(rejected.status, "rejected");
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT INTO public.customer_plan_assignments")), false);
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT INTO public.payment_audit_events")), true);
});

test("payment rejection remains available when the associated plan request is stale or mismatched", async () => {
  let paymentStatus = "pending";
  const statements: string[] = [];
  const mock = poolFor((sql) => {
    statements.push(sql);
    if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...pending, status: paymentStatus }];
    if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [{ customer_id: "different-customer", status: "closed", current_plan_key: "free", requested_plan_key: "premium" }];
    if (sql.startsWith("UPDATE public.customer_payment_requests SET status='rejected'")) { paymentStatus = "rejected"; return []; }
    return [];
  });

  const rejected = await reviewPaymentRequest(paymentId, adminId, "reject", "Payment could not be matched", mock.getPool);
  assert.equal(rejected.status, "rejected");
  assert.equal(paymentStatus, "rejected");
  assert.equal(statements.some((sql) => sql.startsWith("UPDATE public.customer_plan_change_requests")), false);
  assert.equal(statements.some((sql) => sql.startsWith("UPDATE public.customer_plan_assignments") || sql.startsWith("INSERT INTO public.customer_plan_assignments")), false);
  assert.equal(statements.some((sql) => sql.startsWith("INSERT INTO public.payment_audit_events")), true);
  assert.equal(statements.some((sql) => sql.startsWith("INSERT INTO public.customer_notifications")), true);
  const notificationIndex = statements.findIndex((sql) => sql.startsWith("INSERT INTO public.customer_notifications"));
  assert.equal(mock.parameters[notificationIndex]?.[0], customerId);
  assert.equal(statements.filter((sql) => sql.startsWith("SELECT id,plan_change_request_id")).every((sql) => /^SELECT id,plan_change_request_id,website_id,[\s\S]*,customer_id FROM public\.customer_payment_requests/u.test(sql)), true);
  assert.equal(statements.at(-1), "COMMIT");
  await assert.rejects(reviewPaymentRequest(paymentId, adminId, "reject", "Duplicate rejection", mock.getPool), (error: unknown) => error instanceof ApiError && error.code === "PAYMENT_REQUEST_ALREADY_REVIEWED");
});

test("a simulated PostgreSQL not-null failure during rejection rolls back all earlier review writes", async () => {
  const failure = new DatabaseError("not-null test failure", 0, "error");
  failure.code = "23502";
  failure.table = "customer_notifications";
  failure.column = "user_id";
  const mock = poolFor((sql) => {
    if (sql.startsWith("INSERT INTO public.customer_notifications")) throw failure;
    if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...pending }];
    if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [{ customer_id: customerId, status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "basic" }];
    return [];
  });
  await assert.rejects(reviewPaymentRequest(paymentId, adminId, "reject", "Invalid receipt", mock.getPool), (error: unknown) => error === failure);
  const paymentUpdate = mock.statements.findIndex((sql) => sql.startsWith("UPDATE public.customer_payment_requests SET status='rejected'"));
  const intentUpdate = mock.statements.findIndex((sql) => sql.startsWith("UPDATE public.customer_plan_change_requests SET status='rejected'"));
  const auditInsert = mock.statements.findIndex((sql) => sql.startsWith("INSERT INTO public.payment_audit_events"));
  const notificationInsert = mock.statements.findIndex((sql) => sql.startsWith("INSERT INTO public.customer_notifications"));
  assert.ok(paymentUpdate >= 0 && paymentUpdate < intentUpdate && intentUpdate < auditInsert && auditInsert < notificationInsert);
  assert.equal(mock.statements.at(-1), "ROLLBACK");
  assert.equal(mock.statements.includes("COMMIT"), false);
  assert.equal(mock.statements.some((sql) => sql.startsWith("UPDATE public.customer_plan_assignments") || sql.startsWith("INSERT INTO public.customer_plan_assignments")), false);
});

test("approval rejects stale, cross-customer, and wrong-plan change requests without mutating payment state", async () => {
  for (const [change, expectedCode] of [
    [{ customer_id: customerId, status: "closed", current_plan_key: "free", requested_plan_key: "basic" }, "PAYMENT_PLAN_CHANGE_NOT_AWAITING_PAYMENT"],
    [{ customer_id: "different-customer", status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "basic" }, "PAYMENT_PLAN_CUSTOMER_MISMATCH"],
    [{ customer_id: customerId, status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "premium" }, "PAYMENT_PLAN_MISMATCH"],
  ]) {
    const statements: string[] = [];
    const mock = poolFor((sql) => { statements.push(sql); if (sql.startsWith("SELECT id,plan_change_request_id")) return [{ ...pending }]; if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return [change]; return []; });
    await assert.rejects(reviewPaymentRequest(paymentId, adminId, "approve", undefined, mock.getPool), (error: unknown) => error instanceof ApiError && error.code === expectedCode);
    assert.equal(statements.some((sql) => sql.startsWith("UPDATE public.customer_payment_requests") || sql.startsWith("UPDATE public.customer_plan_assignments")), false);
    assert.equal(statements.at(-1), "ROLLBACK");
  }
});

test("concurrent approval attempts can commit at most one plan activation", async () => {
  let status = "pending";
  let locked = false;
  const waiters: Array<() => void> = [];
  let activations = 0;
  const pool: ManagedDatabasePool = {
    async end() {},
    async connect() {
      const client: DatabaseClient = {
        async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
          if (sql === "BEGIN") return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          if (sql.includes("FROM public.customer_payment_requests WHERE id=$1") && sql.includes("FOR UPDATE")) {
            if (locked) await new Promise<void>((resolve) => waiters.push(resolve));
            locked = true;
            return { rows: [{ ...pending, status }], rowCount: 1 } as unknown as QueryResult<Row>;
          }
          if (sql.includes("FROM public.customer_payment_requests WHERE id=$1")) return { rows: [{ ...pending, status }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT customer_id,status,current_plan_key")) return { rows: [{ customer_id: customerId, status: "awaiting_payment", current_plan_key: "free", requested_plan_key: "basic", request_type: "plan_change" }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments")) return { rows: [{ plan_key: "free" }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT 1 FROM public.customer_plans")) return { rows: [{ ok: 1 }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT 1 FROM public.customer_plan_prices")) return { rows: [{ ok: 1 }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT subscription_state,subscription_started_at")) return { rows: [{ subscription_state: "awaiting_payment", subscription_started_at: null, subscription_expires_at: null }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT clock_timestamp()")) return { rows: [{ verified_at: new Date("2026-11-16T00:00:00Z") }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT $1::timestamptz")) return { rows: [{ expires_at: new Date("2027-11-16T00:00:00Z") }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("INSERT INTO public.customer_subscription_events")) return { rows: [{id:"event-id"}], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("INSERT INTO public.customer_subscriptions")) return { rows: [{id:"subscription-id",current_period_id:null}], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT version.id,version.display_name")) return { rows: [{id:"configuration-id",display_name:"Professional",feature_snapshot:{website_limit:5}}], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT billing_period,price_version_id FROM public.customer_payment_requests")) return { rows: [{billing_period:"annual",price_version_id:"price-version-id"}], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT coalesce(max(sequence_number)")) return { rows: [{next_sequence:1}], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("INSERT INTO public.customer_plan_assignments")) { activations += 1; return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
          if (sql.startsWith("UPDATE public.customer_payment_requests SET status='approved'")) { status = "approved"; return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
          if (sql === "COMMIT" || sql === "ROLLBACK") { locked = false; waiters.shift()?.(); return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>; }
          return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
        },
        release() {},
      };
      return client;
    },
  };
  const outcomes = await Promise.allSettled([
    reviewPaymentRequest(paymentId, adminId, "approve", undefined, () => pool),
    reviewPaymentRequest(paymentId, adminId, "approve", undefined, () => pool),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter((outcome) => outcome.status === "rejected" && outcome.reason instanceof ApiError && outcome.reason.code === "PAYMENT_REQUEST_ALREADY_REVIEWED").length, 1);
  assert.equal(activations, 1);
});

test("payment account configuration requires a destination and audits updates", async () => {
  const invalid = poolFor(() => []);
  await assert.rejects(savePaymentAccount({ method: "cbe", accountHolder: "Habesha", accountNumber: null, phoneNumber: null, instructions: "Pay here", isActive: true, reason: "setup" }, adminId, invalid.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 422);
  await assert.rejects(savePaymentAccount({ method: "telebirr", accountHolder: "Habesha", accountNumber: "not-a-phone", phoneNumber: null, instructions: "Pay here", isActive: true, reason: "setup" }, adminId, invalid.getPool), (error: unknown) => error instanceof ApiError && error.code === "PAYMENT_ACCOUNT_DESTINATION_REQUIRED");
  const mock = poolFor((sql) => sql.startsWith("INSERT INTO public.payment_accounts") ? [{ method: "cbe", account_holder: "Habesha", account_number: "acct", phone_number: null, instructions: "Pay here", is_active: true, updated_at: new Date() }] : []);
  const result = await savePaymentAccount({ method: "cbe", accountHolder: "Habesha", accountNumber: "acct", phoneNumber: null, instructions: "Pay here", isActive: true, reason: "Set payment account" }, adminId, mock.getPool);
  assert.equal(result.isActive, true);
  assert.equal(mock.statements.some((sql) => sql.startsWith("INSERT INTO public.payment_account_audit_events")), true);
});

test("administrator-recorded cash payment snapshots terms separately and activates transactionally",async()=>{
  const mock=poolFor(sql=>{
    if(sql.startsWith("SELECT id FROM public.users"))return[{id:adminId}];
    if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))return[{plan_key:"free"}];
    if(sql.startsWith("SELECT price.plan_key"))return[{plan_key:"basic",amount:"250.00",currency:"ETB",billing_period:"annual"}];
    if(sql.startsWith("SELECT customer_id FROM public.customer_lifecycles"))return[{customer_id:customerId}];
    if(sql.startsWith("SELECT subscription_state,subscription_started_at"))return[{subscription_state:"awaiting_payment",subscription_started_at:null,subscription_expires_at:null}];
    if(sql.startsWith("SELECT clock_timestamp()"))return[{verified_at:new Date("2026-11-16T00:00:00Z")}];
    if(sql.startsWith("SELECT $1::timestamptz"))return[{expires_at:new Date("2027-11-16T00:00:00Z")}];
    if(sql.startsWith("INSERT INTO public.customer_plan_change_requests"))return[{id:cashIdempotencyKey}];
    if(sql.startsWith("INSERT INTO public.admin_cash_payments"))return[{id:paymentId,customer_id:customerId,plan_key:"basic",price_id:priceId,amount:"250.00",currency:"ETB",paid_at:"2026-11-16T00:00:00.000000Z"}];
    return[];
  });
  const result=await recordAdminCashPayment({idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic",priceId,amount:250,currency:"ETB",note:"Paid at office"},adminId,mock.getPool);
  assert.equal(result.method,"cash");assert.equal(result.planKey,"basic");
  const cashInsert=mock.statements.find(sql=>sql.startsWith("INSERT INTO public.admin_cash_payments"))!;
  const snapshotInsert=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_plan_price_versions"));
  const cashInsertIndex=mock.statements.indexOf(cashInsert);
  const periodInsertIndex=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_subscription_periods"));
  assert.doesNotMatch(cashInsert,/price_version_id/u);
  assert.ok(snapshotInsert>cashInsertIndex,"cash row must exist before its immutable price snapshot is inserted");
  assert.match(mock.statements[snapshotInsert]!,/source_cash_payment_id/);
  assert.ok(periodInsertIndex>snapshotInsert,"the canonical period is created after its price snapshot");
  assert.ok(mock.statements.some(sql=>sql.startsWith("SELECT version.billing_period,version.id AS price_version_id")&&sql.includes("version.source_cash_payment_id=cash.id")));
  assert.deepEqual(mock.parameters[snapshotInsert], [priceId,paymentId,"basic","ETB","annual","250.00","2026-11-16T00:00:00.000000Z"]);
  assert.ok(mock.statements.some(sql=>sql.startsWith("SELECT version.billing_period,version.id AS price_version_id")&&sql.includes("cash.customer_id=$2")&&sql.includes("cash.plan_key=$3")&&sql.includes("version.amount=cash.amount")&&sql.includes("btrim(version.currency)=btrim(cash.currency)")));
  assert.ok(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.admin_cash_payment_audit_events")));
  assert.ok(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_plan_assignment_events")));
  assert.ok(mock.statements.some(sql=>sql.startsWith("UPDATE public.customer_lifecycles SET subscription_state='active'")));
  assert.equal(mock.statements.filter(sql=>sql.startsWith("INSERT INTO public.customer_plan_change_requests")).length,1);
  assert.equal(mock.statements.filter(sql=>sql.startsWith("INSERT INTO public.admin_cash_payments")).length,1);
  assert.equal(mock.statements.filter(sql=>sql.startsWith("INSERT INTO public.customer_subscription_periods")).length,1);
  const lockIndex=mock.statements.findIndex(sql=>sql.includes("pg_advisory_xact_lock"));
  const operationLookupIndex=mock.statements.findIndex(sql=>sql.startsWith("SELECT request.id AS request_id"));
  const requestInsertIndex=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_plan_change_requests"));
  assert.ok(lockIndex>0&&operationLookupIndex>lockIndex&&requestInsertIndex>operationLookupIndex);
  assert.equal(mock.parameters[requestInsertIndex]?.[0],cashIdempotencyKey,"the supplied key is persisted as the unique request ID");
  assert.equal(mock.statements.some(sql=>/^\s*(UPDATE|DELETE\s+FROM)\s+public\.admin_cash_payments/iu.test(sql)),false);
  assert.equal(mock.statements.at(-1),"COMMIT");
});

test("cash snapshot and canonical period failures roll back all new records and permit retry with the same key",async()=>{
  for(const failure of ["snapshot","period"] as const){
    const pending={cash:0,snapshot:0,period:0};
    const committed={cash:0,snapshot:0,period:0};
    let failuresRemaining=1;
    const mock=poolFor(sql=>{
      if(sql==="BEGIN")return[];
      if(sql==="COMMIT"){Object.assign(committed,pending);return[];}
      if(sql==="ROLLBACK"){pending.cash=0;pending.snapshot=0;pending.period=0;return[];}
      if(sql.startsWith("SELECT id FROM public.users"))return[{id:adminId}];
      if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))return[{plan_key:"free"}];
      if(sql.startsWith("SELECT price.plan_key"))return[{plan_key:"basic",amount:"250.00",currency:"ETB",billing_period:"annual"}];
      if(sql.startsWith("SELECT customer_id FROM public.customer_lifecycles"))return[{customer_id:customerId}];
      if(sql.startsWith("SELECT subscription_state,subscription_started_at"))return[{subscription_state:"awaiting_payment",subscription_started_at:null,subscription_expires_at:null}];
      if(sql.startsWith("SELECT clock_timestamp()"))return[{verified_at:new Date("2026-11-16T00:00:00Z")}];
      if(sql.startsWith("SELECT $1::timestamptz"))return[{expires_at:new Date("2027-11-16T00:00:00Z")}];
      if(sql.startsWith("INSERT INTO public.customer_plan_change_requests"))return[{id:cashIdempotencyKey}];
      if(sql.startsWith("INSERT INTO public.admin_cash_payments")){pending.cash++;return[{id:paymentId,customer_id:customerId,plan_key:"basic",price_id:priceId,amount:"250.00",currency:"ETB",paid_at:"2026-11-16T00:00:00.000000Z"}];}
      if(sql.startsWith("INSERT INTO public.customer_plan_price_versions")){if(failure==="snapshot"&&failuresRemaining-->0)throw new Error("injected snapshot failure");pending.snapshot++;return[{id:"cash-price-version-id"}];}
      if(sql.startsWith("INSERT INTO public.customer_subscription_periods")){if(failure==="period"&&failuresRemaining-->0)throw new Error("injected period failure");pending.period++;}
      return[];
    });
    await assert.rejects(recordAdminCashPayment({idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic",priceId,amount:250,currency:"ETB"},adminId,mock.getPool),new RegExp(`injected ${failure} failure`));
    assert.equal(mock.statements.at(-1),"ROLLBACK");
    assert.deepEqual(committed,{cash:0,snapshot:0,period:0});
    const retried=await recordAdminCashPayment({idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic",priceId,amount:250,currency:"ETB"},adminId,mock.getPool);
    assert.equal(retried.method,"cash");
    assert.equal(mock.statements.at(-1),"COMMIT");
    assert.deepEqual(committed,{cash:1,snapshot:1,period:1});
  }
});

test("same cash idempotency key replays the original result and rejects changed payment details",async()=>{
  const original={request_id:cashIdempotencyKey,customer_id:customerId,requested_plan_key:"basic",request_message:"Paid at office",request_status:"approved",request_decision_reason:"Cash payment accepted by administrator; payment date defaulted.",cash_payment_id:paymentId,cash_customer_id:customerId,cash_plan_key:"basic",price_id:priceId,amount:"250.00",currency:"ETB",accepted_by_user_id:adminId,paid_at:"2026-11-16T00:00:00.000000Z",cash_note:"Paid at office",reference:"office-123",subscription_period_id:"period-id",subscription_expires_at:new Date("2027-11-16T00:00:00Z")};
  const mock=poolFor(sql=>sql.startsWith("SELECT id FROM public.users")?[{id:adminId}]:sql.startsWith("SELECT request.id AS request_id")?[original]:[]);
  const input={idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic" as const,priceId,amount:250,currency:"ETB",reference:"office-123",note:"Paid at office"};
  const result=await recordAdminCashPayment(input,adminId,mock.getPool);
  assert.deepEqual(result,{paymentId,customerId,planKey:"basic",method:"cash",amount:250,currency:"ETB",paidAt:"2026-11-16T00:00:00.000000Z",subscriptionExpiresAt:"2027-11-16T00:00:00.000Z"});
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_plan_change_requests")),false);
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.admin_cash_payments")),false);
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_subscription_periods")),false);
  await assert.rejects(recordAdminCashPayment({...input,amount:300},adminId,mock.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="CASH_PAYMENT_IDEMPOTENCY_CONFLICT");
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.admin_cash_payments")),false);
});

test("cash idempotency compares supplied paidAt state and normalized value exactly",async()=>{
  const base={request_id:cashIdempotencyKey,customer_id:customerId,requested_plan_key:"basic",request_message:null,request_status:"approved",cash_payment_id:paymentId,cash_customer_id:customerId,cash_plan_key:"basic",price_id:priceId,amount:"250.00",currency:"ETB",accepted_by_user_id:adminId,paid_at:"2026-11-16T12:00:00.000000Z",cash_note:null,reference:null,subscription_period_id:"period-id",subscription_expires_at:new Date("2027-11-16T12:00:00.000Z")};
  const cases=[
    {name:"original date and same retry date replay",originalSupplied:true,retryPaidAt:"2026-11-16T07:00:00-05:00",expected:"replay" as const},
    {name:"original date and different retry date conflict",originalSupplied:true,retryPaidAt:"2026-11-17T12:00:00.000Z",expected:"conflict" as const},
    {name:"original date and omitted retry date conflict",originalSupplied:true,retryPaidAt:undefined,expected:"conflict" as const},
    {name:"original date and null retry date conflict",originalSupplied:true,retryPaidAt:null,expected:"conflict" as const},
    {name:"original omitted date and supplied retry date conflict",originalSupplied:false,retryPaidAt:"2026-11-16T12:00:00.000Z",expected:"conflict" as const},
    {name:"both omitted dates replay",originalSupplied:false,retryPaidAt:undefined,expected:"replay" as const},
    {name:"original omitted and null retry date replay",originalSupplied:false,retryPaidAt:null,expected:"replay" as const},
  ];
  for(const scenario of cases){
    const operation={...base,request_decision_reason:`Cash payment accepted by administrator; payment date ${scenario.originalSupplied?"provided":"defaulted"}.`};
    const mock=poolFor(sql=>sql.startsWith("SELECT id FROM public.users")?[{id:adminId}]:sql.startsWith("SELECT request.id AS request_id")?[operation]:[]);
    const input={idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic" as const,priceId,amount:250,currency:"ETB",paidAt:scenario.retryPaidAt};
    if(scenario.expected==="replay"){
      const result=await recordAdminCashPayment(input,adminId,mock.getPool);
      assert.equal(result.paymentId,paymentId,scenario.name);
      assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.admin_cash_payments")),false,scenario.name);
      assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_subscription_periods")),false,scenario.name);
    }else{
      await assert.rejects(recordAdminCashPayment(input,adminId,mock.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===409&&error.code==="CASH_PAYMENT_IDEMPOTENCY_CONFLICT",scenario.name);
    }
  }
});

test("cash service replays equivalent offset timestamps and conflicts on a one-microsecond change",async()=>{
  const scenarios=[
    {originalPaidAt:"2026-11-24T12:00:00+03:00",storedPaidAt:"2026-11-24T09:00:00.000000Z",retryPaidAt:"2026-11-24T09:00:00Z",replay:true},
    {originalPaidAt:"2026-11-24T09:00:00.123456Z",storedPaidAt:"2026-11-24T09:00:00.123456Z",retryPaidAt:"2026-11-24T09:00:00.123457Z",replay:false},
  ];
  for(const scenario of scenarios){
    let operation:Record<string,unknown>|undefined;
    let draft:Record<string,unknown>|undefined;
    let requestInserts=0;let cashInserts=0;let periodInserts=0;
    const mock=poolFor((sql,values)=>{
      if(sql==="BEGIN"){draft=undefined;return[];}
      if(sql==="COMMIT"){operation=draft;return[];}
      if(sql==="ROLLBACK"){draft=undefined;return[];}
      if(sql.startsWith("SELECT id FROM public.users"))return[{id:adminId}];
      if(sql.startsWith("SELECT request.id AS request_id"))return operation?[operation]:[];
      if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))return[{plan_key:"free"}];
      if(sql.startsWith("SELECT price.plan_key"))return[{plan_key:"basic",amount:"250.00",currency:"ETB",billing_period:"annual"}];
      if(sql.startsWith("SELECT customer_id FROM public.customer_lifecycles"))return[{customer_id:customerId}];
      if(sql.startsWith("SELECT subscription_state,subscription_started_at"))return[{subscription_state:"awaiting_payment",subscription_started_at:null,subscription_expires_at:null}];
      if(sql.startsWith("SELECT clock_timestamp()"))return[{verified_at:new Date("2026-11-24T09:00:00Z")}];
      if(sql.startsWith("SELECT $1::timestamptz"))return[{expires_at:new Date("2027-11-24T09:00:00Z")}];
      if(sql.startsWith("INSERT INTO public.customer_plan_change_requests")){requestInserts++;draft={request_id:values?.[0],customer_id:values?.[1],requested_plan_key:values?.[3],request_message:values?.[5]??null,request_status:"approved",request_decision_reason:values?.[7]};return[{id:values?.[0]}];}
      if(sql.startsWith("INSERT INTO public.admin_cash_payments")){cashInserts++;draft={...draft,cash_payment_id:paymentId,cash_customer_id:values?.[0],cash_plan_key:values?.[2],price_id:values?.[3],amount:"250.00",currency:"ETB",cash_note:values?.[8]??null,reference:values?.[9]??null,paid_at:scenario.storedPaidAt};return[{id:paymentId,customer_id:customerId,plan_key:"basic",price_id:priceId,amount:"250.00",currency:"ETB",paid_at:scenario.storedPaidAt}];}
      if(sql.startsWith("INSERT INTO public.customer_subscription_periods")){periodInserts++;draft={...draft,subscription_period_id:"period-id",subscription_expires_at:new Date("2027-11-24T09:00:00Z")};return[];}
      return[];
    });
    const input={idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic",priceId,amount:250,currency:"ETB"};
    const created=await recordAdminCashPayment({...input,paidAt:scenario.originalPaidAt},adminId,mock.getPool);
    assert.equal(created.paidAt,scenario.storedPaidAt,"the create response retains stored microsecond precision");
    if(scenario.replay){
      const replayed=await recordAdminCashPayment({...input,paidAt:scenario.retryPaidAt},adminId,mock.getPool);
      assert.deepEqual(replayed,created);
    }else{
      await assert.rejects(recordAdminCashPayment({...input,paidAt:scenario.retryPaidAt},adminId,mock.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===409&&error.code==="CASH_PAYMENT_IDEMPOTENCY_CONFLICT");
    }
    assert.equal(requestInserts,1);assert.equal(cashInserts,1);assert.equal(periodInserts,1);
  }
});

test("concurrent cash requests with one idempotency key create one operation",async()=>{
  let lockTail=Promise.resolve();
  let persisted:Record<string,unknown>|undefined;
  let requestInserts=0;let cashInserts=0;let periodInserts=0;let periodSequence=0;
  const pool={async connect(){
    let releaseLock:(()=>void)|undefined;
    let pending:Record<string,unknown>|undefined;
    const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){
      if(sql==="BEGIN")return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT id FROM public.users"))return{rows:[{id:adminId}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.includes("pg_advisory_xact_lock")){
        const previous=lockTail;let unlock!:()=>void;const current=new Promise<void>(resolve=>{unlock=resolve;});lockTail=previous.then(()=>current);await previous;releaseLock=unlock;
        return{rows:[],rowCount:1} as unknown as QueryResult<Row>;
      }
      if(sql.startsWith("SELECT request.id AS request_id"))return{rows:persisted?[persisted]:[],rowCount:persisted?1:0} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))return{rows:[{plan_key:"free"}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT price.plan_key"))return{rows:[{plan_key:"basic",amount:"250.00",currency:"ETB",billing_period:"annual"}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT customer_id FROM public.customer_lifecycles"))return{rows:[{customer_id:customerId}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("INSERT INTO public.customer_plan_change_requests")){requestInserts++;pending={request_id:values?.[0],customer_id:values?.[1],requested_plan_key:values?.[3],request_message:values?.[5]??null,request_status:"approved",request_decision_reason:values?.[7],accepted_by_user_id:adminId};return{rows:[{id:values?.[0]}],rowCount:1} as unknown as QueryResult<Row>;}
      if(sql.startsWith("INSERT INTO public.admin_cash_payments")){cashInserts++;pending={...pending,cash_payment_id:"cash-payment-id",cash_customer_id:values?.[0],cash_plan_key:values?.[2],price_id:values?.[3],amount:"250.00",currency:"ETB",accepted_by_user_id:adminId,paid_at:"2026-11-16T00:00:00.000000Z",cash_note:values?.[8]??null,reference:values?.[9]??null};return{rows:[{id:"cash-payment-id",customer_id:customerId,plan_key:"basic",price_id:priceId,amount:"250.00",currency:"ETB",paid_at:"2026-11-16T00:00:00.000000Z"}],rowCount:1} as unknown as QueryResult<Row>;}
      if(sql.startsWith("SELECT subscription_state,subscription_started_at"))return{rows:[{subscription_state:"awaiting_payment",subscription_started_at:null,subscription_expires_at:null}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT clock_timestamp()"))return{rows:[{verified_at:new Date("2026-11-16T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT $1::timestamptz"))return{rows:[{expires_at:new Date("2027-11-16T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("INSERT INTO public.customer_plan_price_versions"))return{rows:[{id:"cash-version-id"}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("INSERT INTO public.customer_subscription_events"))return{rows:[{id:"event-id"}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("INSERT INTO public.customer_subscriptions"))return{rows:[{id:"subscription-id",current_period_id:null}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT version.id,version.display_name"))return{rows:[{id:"configuration-id",display_name:"Professional",feature_snapshot:{website_limit:5}}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT version.billing_period,version.id AS price_version_id"))return{rows:[{billing_period:"annual",price_version_id:"cash-version-id"}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("SELECT coalesce(max(sequence_number)"))return{rows:[{next_sequence:1}],rowCount:1} as unknown as QueryResult<Row>;
      if(sql.startsWith("INSERT INTO public.customer_subscription_periods")){periodInserts++;pending={...pending,subscription_period_id:`period-${++periodSequence}`,subscription_expires_at:new Date("2027-11-16T00:00:00Z")};return{rows:[],rowCount:1} as unknown as QueryResult<Row>;}
      if(sql==="COMMIT"){persisted=pending;releaseLock?.();return{rows:[],rowCount:0} as unknown as QueryResult<Row>;}
      if(sql==="ROLLBACK"){pending=undefined;releaseLock?.();return{rows:[],rowCount:0} as unknown as QueryResult<Row>;}
      return{rows:[],rowCount:1} as unknown as QueryResult<Row>;
    },release(){releaseLock?.();}};
    return client;
  },async end(){}} as unknown as ManagedDatabasePool;
  const input={idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic",priceId,amount:250,currency:"ETB"};
  const results=await Promise.all([recordAdminCashPayment(input,adminId,()=>pool),recordAdminCashPayment(input,adminId,()=>pool)]);
  assert.equal(requestInserts,1);assert.equal(cashInserts,1);assert.equal(periodInserts,1);
  assert.equal(results[0]!.paymentId,results[1]!.paymentId);
});

test("different cash idempotency keys create separate legitimate operations",async()=>{
  const operationKeys:string[]=[];
  const cashPaymentIds:string[]=[];
  const mock=poolFor((sql,values)=>{
    if(sql.startsWith("SELECT id FROM public.users"))return[{id:adminId}];
    if(sql.startsWith("SELECT request.id AS request_id"))return[];
    if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))return[{plan_key:"free"}];
    if(sql.startsWith("SELECT price.plan_key"))return[{plan_key:"basic",amount:"250.00",currency:"ETB",billing_period:"annual"}];
    if(sql.startsWith("SELECT customer_id FROM public.customer_lifecycles"))return[{customer_id:customerId}];
    if(sql.startsWith("SELECT subscription_state,subscription_started_at"))return[{subscription_state:"awaiting_payment",subscription_started_at:null,subscription_expires_at:null}];
    if(sql.startsWith("SELECT clock_timestamp()"))return[{verified_at:new Date("2026-11-16T00:00:00Z")}];
    if(sql.startsWith("SELECT $1::timestamptz"))return[{expires_at:new Date("2027-11-16T00:00:00Z")}];
    if(sql.startsWith("INSERT INTO public.customer_plan_change_requests")){operationKeys.push(String(values?.[0]));return[{id:values?.[0]}];}
    if(sql.startsWith("INSERT INTO public.admin_cash_payments")){const id=`cash-${String(values?.[1])}`;cashPaymentIds.push(id);return[{id,customer_id:customerId,plan_key:"basic",price_id:priceId,amount:"250.00",currency:"ETB",paid_at:"2026-11-16T00:00:00.000000Z"}];}
    return[];
  });
  for(const idempotencyKey of [cashIdempotencyKey,"00000000-0000-4000-8000-000000000008"]){
    await recordAdminCashPayment({idempotencyKey,customerId,planKey:"basic",priceId,amount:250,currency:"ETB"},adminId,mock.getPool);
  }
  assert.deepEqual(operationKeys,[cashIdempotencyKey,"00000000-0000-4000-8000-000000000008"]);
  assert.equal(new Set(cashPaymentIds).size,2);
  assert.equal(mock.statements.filter(sql=>sql.startsWith("INSERT INTO public.customer_subscription_periods")).length,2);
});

test("cash schema contract keeps price-version references outside immutable cash rows",async()=>{
  const schema=await readFile(new URL("../../../../database/migrations/0024_customer_lifecycle_trials.sql",import.meta.url),"utf8");
  const cashTable=schema.match(/CREATE TABLE public\.admin_cash_payments\s*\(([\s\S]*?)\n\);/u)?.[1];
  assert.ok(cashTable,"admin_cash_payments schema definition must be present");
  assert.match(cashTable,/price_id uuid NOT NULL/u);
  assert.match(cashTable,/amount numeric\(12,2\) NOT NULL/u);
  assert.match(cashTable,/currency char\(3\) NOT NULL/u);
  assert.doesNotMatch(cashTable,/price_version_id/u);
  assert.match(schema,/BEFORE UPDATE OR DELETE ON public\.admin_cash_payments/u);
  const requestSchema=await readFile(new URL("../../../../database/migrations/0016_customer_plan_management.sql",import.meta.url),"utf8");
  assert.match(requestSchema,/CREATE TABLE public\.customer_plan_change_requests\s*\([\s\S]*?id uuid PRIMARY KEY/u);
  const followupSchema=await readFile(new URL("../../../../database/migrations/0025_admin_customer_management.sql",import.meta.url),"utf8");
  assert.match(followupSchema,/ALTER TABLE public\.admin_cash_payments ADD COLUMN reference text/u);
  assert.doesNotMatch(followupSchema,/ALTER TABLE public\.admin_cash_payments ADD COLUMN price_version_id/u);
  const versionSchema=await readFile(new URL("../../../../database/migrations/0044_account_subscription_periods.sql",import.meta.url),"utf8");
  assert.match(versionSchema,/source_cash_payment_id uuid UNIQUE REFERENCES public\.admin_cash_payments\(id\)/u);
  assert.match(versionSchema,/FOREIGN KEY\(source_cash_payment_id,source_price_id,plan_key\)\s+REFERENCES public\.admin_cash_payments\(id,price_id,plan_key\)/u);
  assert.doesNotMatch(versionSchema,/ALTER TABLE public\.admin_cash_payments\s+ADD COLUMN\s+price_version_id/u);
  const paymentSource=await readFile(new URL("./paymentService.ts",import.meta.url),"utf8");
  const periodSource=await readFile(new URL("./subscriptionPeriodService.ts",import.meta.url),"utf8");
  assert.doesNotMatch(paymentSource,/cash\.price_version_id|admin_cash_payments\([^)]*price_version_id/iu);
  assert.doesNotMatch(periodSource,/cash\.price_version_id/u);
});

test("cash same-plan renewal requires a configured annual price before writing payment history",async()=>{
  const mock=poolFor(sql=>{if(sql.startsWith("SELECT id FROM public.users"))return[{id:adminId}];if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))return[{plan_key:"basic"}];return[];});
  await assert.rejects(recordAdminCashPayment({idempotencyKey:cashIdempotencyKey,customerId,planKey:"basic",priceId,amount:250,currency:"ETB"},adminId,mock.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="CASH_PAYMENT_TERMS_INVALID");
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.admin_cash_payments")),false);
  assert.equal(mock.statements.at(-1),"ROLLBACK");
});
