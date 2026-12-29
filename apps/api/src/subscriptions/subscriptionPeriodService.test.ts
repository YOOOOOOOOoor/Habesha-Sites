import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseQueryExecutor } from "../database/pool.js";
import { recordCanonicalSubscriptionPeriod } from "./subscriptionPeriodService.js";

test("records one account subscription period independent of website count", async () => {
  const statements: string[] = [];
  let periodValues: unknown[] | undefined;
  let currentPreferenceValues: unknown[] | undefined;
  const tx = { async query(sql: string, values?: unknown[]) {
    statements.push(sql);
    if (sql.startsWith("INSERT INTO public.customer_subscriptions")) return { rows: [{id:"sub-id",current_period_id:null}], rowCount:1 };
    if (sql.startsWith("SELECT version.id,version.display_name")) return { rows: [{id:"config-id",display_name:"Professional",feature_snapshot:{website_limit:5}}],rowCount:1 };
    if (sql.startsWith("SELECT billing_period,price_version_id")) return { rows: [{billing_period:"annual",price_version_id:"price-version-id"}],rowCount:1 };
    if (sql.startsWith("SELECT coalesce(max(sequence_number)")) return { rows: [{next_sequence:1}],rowCount:1 };
    if (sql.startsWith("INSERT INTO public.customer_subscription_periods")) periodValues=values;
    if (sql.startsWith("UPDATE public.customer_subscriptions SET current_period_id")) currentPreferenceValues=values;
    return { rows: [], rowCount:1 };
  } } as unknown as DatabaseQueryExecutor;
  const result = await recordCanonicalSubscriptionPeriod(tx,{customerId:"account-id",planKey:"basic",eventId:"event-id",startedAt:"2026-01-01T00:00:00Z",endsAt:"2027-01-01T00:00:00Z",paymentRequestId:"payment-id",purchasedAt:"2026-01-01T00:00:05Z"});
  assert.equal(result.subscriptionId,"sub-id");
  assert.equal(result.periodId.length,36);
  assert.equal(statements.filter(sql=>sql.startsWith("INSERT INTO public.customer_subscriptions")).length,1);
  assert.match(statements.find(sql=>sql.startsWith("INSERT INTO public.customer_subscription_periods"))!,/benefit_snapshot/);
  assert.match(statements.find(sql=>sql.startsWith("INSERT INTO public.customer_subscriptions"))!,/ON CONFLICT\(customer_id\) WHERE website_id IS NULL/u);
  assert.equal(periodValues?.[11],"2026-01-01T00:00:05Z");
  assert.deepEqual(currentPreferenceValues,["sub-id",result.periodId,"annual"]);
  assert.equal(statements.some(sql=>sql.startsWith("UPDATE public.customer_subscription_periods")),false,"activation appends immutable period terms and never rewrites an older period");
});

test("manual periods preserve an open-ended term without a payment reference", async () => {
  const periodInsert: {values?:unknown[]} = {};
  let currentPreferenceValues: unknown[] | undefined;
  const tx = { async query(sql: string, values?:unknown[]) {
    if (sql.startsWith("INSERT INTO public.customer_subscriptions")) return {rows:[{id:"sub-id",current_period_id:null}],rowCount:1};
    if (sql.startsWith("SELECT version.id,version.display_name")) return {rows:[{id:"config-id",display_name:"Business Plus",feature_snapshot:{website_limit:10}}],rowCount:1};
    if (sql.startsWith("SELECT coalesce(max(sequence_number)")) return {rows:[{next_sequence:2}],rowCount:1};
    if (sql.startsWith("INSERT INTO public.customer_subscription_periods")) periodInsert.values=values;
    if (sql.startsWith("UPDATE public.customer_subscriptions SET current_period_id")) currentPreferenceValues=values;
    return {rows:[],rowCount:1};
  } } as unknown as DatabaseQueryExecutor;
  await recordCanonicalSubscriptionPeriod(tx,{customerId:"account-id",planKey:"premium",eventId:"manual-event",startedAt:"2026-01-01T00:00:00Z",endsAt:null});
  assert.equal(periodInsert.values?.[11],null,"manual activations have no invented purchase timestamp");
  assert.equal(periodInsert.values?.[12],"manual");
  assert.equal(periodInsert.values?.[15],null);
  assert.equal(currentPreferenceValues?.[0],"sub-id");
  assert.equal(currentPreferenceValues?.[2],"manual");
});

test("cash periods resolve their snapshot through the immutable cash row identity",async()=>{
  const statements:string[]=[];
  const periodInsert:{values?:unknown[]}={};
  let cashLookupValues:unknown[]|undefined;
  const tx={async query(sql:string,values?:unknown[]){
    statements.push(sql);
    if(sql.startsWith("INSERT INTO public.customer_subscriptions"))return{rows:[{id:"sub-id",current_period_id:null}],rowCount:1};
    if(sql.startsWith("SELECT version.id,version.display_name"))return{rows:[{id:"config-id",display_name:"Professional",feature_snapshot:{website_limit:5}}],rowCount:1};
    if(sql.startsWith("SELECT version.billing_period,version.id AS price_version_id")){cashLookupValues=values;return{rows:[{billing_period:"annual",price_version_id:"cash-version-id"}],rowCount:1};}
    if(sql.startsWith("SELECT coalesce(max(sequence_number)"))return{rows:[{next_sequence:2}],rowCount:1};
    if(sql.startsWith("INSERT INTO public.customer_subscription_periods"))periodInsert.values=values;
    return{rows:[],rowCount:1};
  }} as unknown as DatabaseQueryExecutor;
  await recordCanonicalSubscriptionPeriod(tx,{customerId:"customer-id",planKey:"basic",eventId:"event-id",startedAt:"2026-01-01T00:00:00Z",endsAt:"2027-01-01T00:00:00Z",cashPaymentId:"cash-id",purchasedAt:"2026-01-01T00:00:00Z"});
  const lookup=statements.find(sql=>sql.startsWith("SELECT version.billing_period,version.id AS price_version_id"))!;
  assert.match(lookup,/version\.source_cash_payment_id=cash\.id/u);
  assert.match(lookup,/version\.source_price_id=cash\.price_id/u);
  assert.match(lookup,/version\.plan_key=cash\.plan_key/u);
  assert.match(lookup,/version\.amount=cash\.amount/u);
  assert.match(lookup,/btrim\(version\.currency\)=btrim\(cash\.currency\)/u);
  assert.match(lookup,/cash\.customer_id=\$2 AND cash\.plan_key=\$3/u);
  assert.deepEqual(cashLookupValues,["cash-id","customer-id","basic"]);
  assert.equal(periodInsert.values?.[6],"annual");
  assert.equal(periodInsert.values?.[8],"cash-version-id");
  assert.equal(periodInsert.values?.[15],"cash-id");
});

test("cash periods preserve NULL when the linked snapshot has an unknown billing period",async()=>{
  let periodValues:unknown[]|undefined;
  const tx={async query(sql:string,values?:unknown[]){
    if(sql.startsWith("INSERT INTO public.customer_subscriptions"))return{rows:[{id:"sub-id",current_period_id:null}],rowCount:1};
    if(sql.startsWith("SELECT version.id,version.display_name"))return{rows:[{id:"config-id",display_name:"Professional",feature_snapshot:{website_limit:5}}],rowCount:1};
    if(sql.startsWith("SELECT version.billing_period,version.id AS price_version_id"))return{rows:[{billing_period:null,price_version_id:"historic-cash-version-id"}],rowCount:1};
    if(sql.startsWith("SELECT coalesce(max(sequence_number)"))return{rows:[{next_sequence:1}],rowCount:1};
    if(sql.startsWith("INSERT INTO public.customer_subscription_periods"))periodValues=values;
    return{rows:[],rowCount:1};
  }} as unknown as DatabaseQueryExecutor;
  await recordCanonicalSubscriptionPeriod(tx,{customerId:"customer-id",planKey:"basic",eventId:"event-id",startedAt:"2026-01-01T00:00:00Z",endsAt:null,cashPaymentId:"historic-cash-id"});
  assert.equal(periodValues?.[6],null,"unknown historic billing terms must remain unknown");
  assert.equal(periodValues?.[8],"historic-cash-version-id");
});

test("cash periods fail closed when the snapshot customer or plan identity does not match",async()=>{
  const statements:string[]=[];
  const tx={async query(sql:string){
    statements.push(sql);
    if(sql.startsWith("INSERT INTO public.customer_subscriptions"))return{rows:[{id:"sub-id",current_period_id:null}],rowCount:1};
    if(sql.startsWith("SELECT version.id,version.display_name"))return{rows:[{id:"config-id",display_name:"Professional",feature_snapshot:{website_limit:5}}],rowCount:1};
    if(sql.startsWith("SELECT version.billing_period,version.id AS price_version_id"))return{rows:[],rowCount:0};
    return{rows:[],rowCount:1};
  }} as unknown as DatabaseQueryExecutor;
  await assert.rejects(recordCanonicalSubscriptionPeriod(tx,{customerId:"other-customer",planKey:"basic",eventId:"event-id",startedAt:"2026-01-01T00:00:00Z",endsAt:null,cashPaymentId:"cash-id"}),/No matching immutable price snapshot/u);
  assert.equal(statements.some(sql=>sql.startsWith("INSERT INTO public.customer_subscription_periods")),false);
});
