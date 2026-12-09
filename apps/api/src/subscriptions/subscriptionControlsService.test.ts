import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { cancelCustomerScheduledDowngrade, cancelCustomerSubscription, changeCustomerBillingPeriod, reactivateCustomerSubscription, scheduleCustomerDowngrade } from "./subscriptionControlsService.js";

const expiry = new Date("2030-01-01T00:00:00Z");
function mockPool(overrides: Record<string, unknown> = {}, freeHasNoPrice = false, availablePeriods = ["annual", "monthly"]) {
  const statements: string[] = [];
  const values: unknown[][] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, args?: unknown[]) {
      statements.push(sql); values.push(args ?? []);
      if (sql.startsWith("SELECT subscription.customer_id")) return { rows: [{customer_id:"customer",plan_key:"basic",status:"active",current_period_id:"period",cancel_at_period_end:false,cancellation_requested_at:null,scheduled_downgrade_plan_key:null,scheduled_downgrade_effective_at:null,scheduled_downgrade_applied_at:null,renewal_billing_period:"annual",current_billing_period:"annual",subscription_started_at:new Date("2029-01-01T00:00:00Z"),subscription_expires_at:expiry,...overrides}], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT $1::timestamptz>transaction_timestamp() AS active")) return { rows: [{active:true}], rowCount:1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT $1::timestamptz>transaction_timestamp() AS future")) return { rows: [{future:true}], rowCount:1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.customer_subscriptions") && sql.includes("RETURNING cancellation_requested_at")) return {rows:[{requested_at:new Date("2029-01-02T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT plan.current_configuration_version_id")) return {rows:[{configuration_version_id:"config",price_version_id:freeHasNoPrice?null:"price",billing_period:freeHasNoPrice?null:"annual"}],rowCount:1} as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT version.id FROM public.customer_plan_prices")) return {rows:availablePeriods.includes(String(args?.[1]))?[{id:"price-version"}]:[],rowCount:availablePeriods.includes(String(args?.[1]))?1:0} as unknown as QueryResult<Row>;
      return {rows:[],rowCount:1} as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect(){return client;}, async end(){} };
  return { getPool:()=>pool, statements, values };
}

test("cancellation schedules at paid expiry and duplicate calls do not append another event", async()=>{
  const first=mockPool(); const result=await cancelCustomerSubscription("customer",first.getPool);
  assert.equal(result.expiresAt,expiry.toISOString()); assert.equal(result.updated,true);
  assert.ok(first.statements.some(sql=>sql.includes("cancel_at_period_end=true")));
  assert.equal(first.statements.filter(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events")).length,1);
  const cancellationIndex=first.values.findIndex(values=>values.includes("subscription.cancellation_scheduled"));
  assert.ok(cancellationIndex>=0);
  assert.match(String(first.values[cancellationIndex]?.[3]),/2030-01-01 00:00 UTC/u);
  const repeated=mockPool({cancel_at_period_end:true,cancellation_requested_at:new Date("2029-01-02T00:00:00Z")});
  const replay=await cancelCustomerSubscription("customer",repeated.getPool);
  assert.equal(replay.updated,false); assert.equal(repeated.statements.some(sql=>sql.includes("cancellation_scheduled")),false);
});

test("administrator cancellation records an administrator actor in the existing event transaction", async()=>{
  const mock=mockPool();
  await cancelCustomerSubscription("customer",mock.getPool,{adminId:"administrator"});
  const eventIndex=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events"));
  assert.ok(mock.statements[eventIndex]?.includes("actor_admin_user_id,actor_customer_user_id"));
  assert.equal(mock.values[eventIndex]?.[5],"administrator");
  assert.equal(mock.values[eventIndex]?.[6],null);
  assert.match(String(mock.values[eventIndex]?.[7]),/Administrator scheduled cancellation/u);
});

test("reactivation changes cancellation columns only and preserves a scheduled downgrade", async()=>{
  const mock=mockPool({cancel_at_period_end:true,cancellation_requested_at:new Date("2029-01-02T00:00:00Z"),scheduled_downgrade_plan_key:"free",scheduled_downgrade_effective_at:expiry});
  const result=await reactivateCustomerSubscription("customer",mock.getPool);
  assert.equal(result.reactivated,true);
  const update=mock.statements.find(sql=>sql.includes("cancel_at_period_end=false"));
  assert.ok(update); assert.doesNotMatch(update,/scheduled_downgrade/u);
  assert.ok(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events")));
  assert.ok(mock.values.some(values=>values.includes("subscription.cancellation_reactivated")));
});

test("scheduled downgrade captures current target snapshots at original expiry",async()=>{
  const mock=mockPool(); const result=await scheduleCustomerDowngrade("customer","free",mock.getPool);
  assert.equal(result.effectiveAt,expiry.toISOString());
  const updateIndex=mock.statements.findIndex(sql=>sql.includes("SET scheduled_downgrade_plan_key"));
  assert.ok(updateIndex>=0); assert.deepEqual(mock.values[updateIndex], ["customer","free","config","price","annual",expiry]);
  const notificationIndex=mock.values.findIndex(values=>values.includes("subscription.downgrade_scheduled"));
  assert.ok(notificationIndex>=0);
  assert.match(String(mock.values[notificationIndex]?.[3]),/2030-01-01 00:00 UTC/u);
});

test("an applied downgrade snapshot is historical and a new downgrade can replace it",async()=>{
  const appliedAt=new Date("2029-12-31T00:00:00Z");
  const mock=mockPool({scheduled_downgrade_plan_key:"free",scheduled_downgrade_effective_at:expiry,scheduled_downgrade_applied_at:appliedAt});
  const result=await scheduleCustomerDowngrade("customer","free",mock.getPool);
  assert.equal(result.updated,true);
  const updateIndex=mock.statements.findIndex(sql=>sql.includes("SET scheduled_downgrade_plan_key"));
  assert.ok(updateIndex>=0);
  assert.match(mock.statements[updateIndex]!,/scheduled_downgrade_applied_at=NULL/u);
  assert.ok(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events")));
  assert.equal(mock.statements.some(sql=>/^(UPDATE|DELETE) public\.customer_subscription_events/u.test(sql)),false);
});

test("an applied downgrade is not cancellable as though it were pending",async()=>{
  const mock=mockPool({scheduled_downgrade_plan_key:"free",scheduled_downgrade_effective_at:expiry,scheduled_downgrade_applied_at:new Date("2029-12-31T00:00:00Z")});
  assert.deepEqual(await cancelCustomerScheduledDowngrade("customer",mock.getPool),{cancelled:false});
  assert.equal(mock.statements.some(sql=>sql.includes("SET scheduled_downgrade_plan_key=NULL")),false);
  assert.equal(mock.statements.some(sql=>sql.includes("downgrade_cancelled")),false);
});

test("a genuinely pending downgrade remains idempotent and cannot be replaced directly",async()=>{
  const mock=mockPool({scheduled_downgrade_plan_key:"free",scheduled_downgrade_effective_at:expiry,scheduled_downgrade_applied_at:null});
  const duplicate=await scheduleCustomerDowngrade("customer","free",mock.getPool);
  assert.equal(duplicate.updated,false);
  await assert.rejects(scheduleCustomerDowngrade("customer","premium",mock.getPool),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="DOWNGRADE_ALREADY_SCHEDULED");
  assert.equal(mock.statements.some(sql=>sql.includes("SET scheduled_downgrade_plan_key=$2")),false);
});

test("Essential downgrade uses its configuration snapshot without inventing a price",async()=>{
  const mock=mockPool({},true); await scheduleCustomerDowngrade("customer","free",mock.getPool);
  const updateIndex=mock.statements.findIndex(sql=>sql.includes("SET scheduled_downgrade_plan_key"));
  assert.deepEqual(mock.values[updateIndex],["customer","free","config",null,null,expiry]);
});

test("monthly-to-yearly switch updates only the next-renewal preference and preserves the original period",async()=>{
  const mock=mockPool({renewal_billing_period:"monthly",current_billing_period:"monthly",scheduled_downgrade_plan_key:"free",cancel_at_period_end:true});
  const result=await changeCustomerBillingPeriod("customer","yearly",mock.getPool);
  assert.deepEqual(result,{billingPeriod:"yearly",expiresAt:expiry.toISOString(),updated:true});
  const update=mock.statements.find(sql=>sql.includes("SET renewal_billing_period"));
  assert.ok(update); assert.deepEqual(mock.values[mock.statements.indexOf(update!)],["customer","annual"]);
  const eventIndex=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events"));
  assert.ok(eventIndex>=0); assert.equal(mock.values[eventIndex]?.[2],"billing_period_switched");
  const noticeIndex=mock.values.findIndex(values=>values.includes("subscription_billing_period_changed"));
  assert.ok(noticeIndex>=0); assert.match(String(mock.values[noticeIndex]?.[3]),/yearly billing[\s\S]*2030-01-01 00:00 UTC/u);
  assert.equal(mock.statements.some(sql=>sql.includes("UPDATE public.customer_subscription_periods")),false);
  assert.doesNotMatch(update!,/cancel_at_period_end|scheduled_downgrade|scheduled_billing/u);
});

test("yearly-to-monthly switch preserves period dates and independent controls",async()=>{
  const mock=mockPool({renewal_billing_period:"annual",current_billing_period:"annual",scheduled_downgrade_plan_key:"free",cancel_at_period_end:true});
  const result=await changeCustomerBillingPeriod("customer","monthly",mock.getPool);
  assert.equal(result.billingPeriod,"monthly"); assert.equal(result.expiresAt,expiry.toISOString());
  const update=mock.statements.find(sql=>sql.includes("SET renewal_billing_period"));
  assert.ok(update); assert.deepEqual(mock.values[mock.statements.indexOf(update!)],["customer","monthly"]);
  assert.doesNotMatch(update!,/cancel_at_period_end|scheduled_downgrade|scheduled_billing/u);
});

test("billing preference change is idempotent and invalid or unavailable periods are rejected",async()=>{
  const same=mockPool({renewal_billing_period:"annual",current_billing_period:"annual"});
  assert.equal((await changeCustomerBillingPeriod("customer","yearly",same.getPool)).updated,false);
  assert.equal(same.statements.some(sql=>sql.includes("SET renewal_billing_period")),false);
  assert.equal(same.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events")),false);
  assert.equal(same.values.some(values=>values.includes("subscription_billing_period_changed")),false);
  const invalid=mockPool();
  await assert.rejects(changeCustomerBillingPeriod("customer","quarterly",invalid.getPool),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="BILLING_PERIOD_UNSUPPORTED");
  const unavailable=mockPool({},false,["annual"]);
  await assert.rejects(changeCustomerBillingPeriod("customer","monthly",unavailable.getPool),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="BILLING_PERIOD_UNAVAILABLE");
});

test("scheduled downgrade cancellation clears only its own schedule",async()=>{
  const mock=mockPool({scheduled_downgrade_plan_key:"free",scheduled_downgrade_effective_at:expiry,cancel_at_period_end:true,renewal_billing_period:"monthly"});
  await cancelCustomerScheduledDowngrade("customer",mock.getPool);
  const update=mock.statements.find(sql=>sql.includes("SET scheduled_downgrade_plan_key=NULL"));
  assert.ok(update); assert.doesNotMatch(update,/cancel_at_period_end|scheduled_billing/u);
  assert.doesNotMatch(update,/renewal_billing_period/u);
  const eventIndex=mock.statements.findIndex(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events"));
  assert.ok(eventIndex>=0); assert.equal(mock.values[eventIndex]?.[2],"downgrade_cancelled");
});
