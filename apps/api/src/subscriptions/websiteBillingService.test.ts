import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { activateWebsiteSubscription, createWebsitePaymentRequest, createWebsitePlanChangeRequest, listWebsitePlanPrices } from "./websiteBillingService.js";

const customer="00000000-0000-4000-8000-000000000001";
const restaurant="00000000-0000-4000-8000-000000000002";
const personal="00000000-0000-4000-8000-000000000003";
const requestId="00000000-0000-4000-8000-000000000004";
const priceId="00000000-0000-4000-8000-000000000005";
function mockPool(handler:(sql:string,values?:unknown[])=>Record<string,unknown>[]){const calls:Array<{sql:string;values?:unknown[]}>=[];const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){calls.push({sql,values});const rows=handler(sql,values);return{rows,rowCount:rows.length} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};return{calls,getPool:()=>pool};}

test("website checkout price follows each owned website's template category",async()=>{
  const mock=mockPool((sql,values)=>{
    if(sql.includes("FROM public.websites website"))return [{id:values?.[0],name:"site",catalog_template_id:null,template_key:"shared",category_key:values?.[0]===restaurant?"restaurant":"personal",role:"owner"}];
    if(sql.includes("FROM public.customer_plan_prices price"))return [{id:priceId,plan_key:"basic",billing_period:"annual",amount:"1000",currency:"ETB",display_name:"Professional",monthly_checkout_enabled:true,annual_checkout_enabled:true}];
    if(sql.includes("FROM public.customer_plan_category_prices"))return [{id:priceId,amount:values?.[0]==="restaurant"?"1200":"800"}];
    return[];
  });
  const [restaurantPrices,personalPrices]=await Promise.all([listWebsitePlanPrices(customer,restaurant,mock.getPool),listWebsitePlanPrices(customer,personal,mock.getPool)]);
  assert.equal(restaurantPrices.website.categoryKey,"restaurant");assert.equal(restaurantPrices.prices[0]?.amount,1200);
  assert.equal(personalPrices.website.categoryKey,"personal");assert.equal(personalPrices.prices[0]?.amount,800);
  assert.equal(mock.calls.some(call=>call.sql.includes("customer_account_categories")),false);
});

test("plan requests are persisted with the selected website identity",async()=>{
  const inserted:unknown[][]=[];
  const mock=mockPool((sql,values)=>{
    if(sql.includes("FROM public.websites website"))return [{id:values?.[0],name:"site",catalog_template_id:null,template_key:"personal",category_key:"personal",role:"owner"}];
    if(sql.includes("FROM public.customer_subscriptions subscription"))return[];
    if(sql.includes("FROM public.customer_plan_prices price"))return [{id:priceId,amount:"900",billing_period:"annual",monthly_checkout_enabled:true,annual_checkout_enabled:true}];
    if(sql.includes("FROM public.customer_plan_category_prices"))return [{id:priceId,amount:"700"}];
    if(sql.includes("INSERT INTO public.customer_plan_change_requests")){inserted.push(values??[]);return [{id:requestId,current_plan_key:"legacy_free",requested_plan_key:"basic",request_type:"plan_change",status:"awaiting_payment",created_at:new Date("2026-12-01T00:00:00Z")}];}
    return[];
  });
  const request=await createWebsitePlanChangeRequest({customerId:customer,websiteId:personal,planKey:"basic",billingPeriod:"annual",requestType:"plan_change"},mock.getPool);
  assert.equal(request.status,"awaiting_payment");assert.equal(inserted[0]?.[2],personal);assert.equal(inserted[0]?.[5],"basic");
});

test("website payment quotes use the selected website category and persist its identity",async()=>{
  let inserted:unknown[]|undefined;
  const mock=mockPool((sql,values)=>{
    if(sql.includes("FROM public.websites website"))return [{id:restaurant,name:"restaurant",catalog_template_id:null,template_key:"shared",category_key:"restaurant",role:"owner"}];
    if(sql.includes("FROM public.customer_plan_change_requests WHERE id=$1"))return [{requested_plan_key:"basic",billing_period:"annual",status:"awaiting_payment",request_type:"plan_change"}];
    if(sql.includes("FROM public.customer_plan_prices price JOIN public.customer_plans"))return [{id:priceId,plan_key:"basic",billing_period:"annual",amount:"1000",currency:"ETB",current_price_version_id:"00000000-0000-4000-8000-000000000006",promotion_id:null,promotion_percentage:null}];
    if(sql.includes("FROM public.customer_plan_category_prices"))return [{id:"00000000-0000-4000-8000-000000000007",amount:"1250"}];
    if(sql.includes("FROM public.payment_receipts"))return [{ok:1}];
    if(sql.includes("FROM public.payment_accounts"))return [{ok:1}];
    if(sql.startsWith("INSERT INTO public.customer_payment_requests")){inserted=values;return [{id:"00000000-0000-4000-8000-000000000008",status:"pending",submitted_at:new Date("2026-12-01T00:00:00Z"),amount:"1250",currency:"ETB",plan_key:"basic",billing_period:"annual"}];}
    return[];
  });
  const payment=await createWebsitePaymentRequest({customerId:customer,websiteId:restaurant,planChangeRequestId:requestId,priceId,method:"cbe",transactionReference:"TRX-12345",receiptId:"00000000-0000-4000-8000-000000000009"},mock.getPool);
  assert.equal(payment.amount,1250);assert.equal(inserted?.[1],restaurant);assert.equal(inserted?.[6],"annual");
  const snapshot=JSON.parse(String(inserted?.[12])) as Record<string,unknown>;assert.equal(snapshot.websiteId,restaurant);assert.equal(snapshot.websiteCategoryKey,"restaurant");assert.equal(snapshot.originalAmount,1250);
});

test("customers cannot read prices for a website they do not own",async()=>{
  const mock=mockPool(()=>[]);
  await assert.rejects(listWebsitePlanPrices(customer,restaurant,mock.getPool),(error)=>error instanceof ApiError&&error.statusCode===404);
});

test("one customer's mixed-type websites receive independent plans and periods",async()=>{
  const writes:Array<{sql:string;values?:unknown[]}>=[];
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){writes.push({sql,values});let rows:Record<string,unknown>[]=[];
    if(sql.includes("FROM public.websites website"))rows=[{id:values?.[0],name:"site",catalog_template_id:null,template_key:"shared",category_key:values?.[0]===restaurant?"restaurant":"personal",role:"owner"}];
    else if(sql.includes("FROM public.customer_plans plan JOIN public.customer_plan_configuration_versions"))rows=[{id:`config-${values?.[0]}`,display_name:String(values?.[0]),feature_snapshot:{}}];
    else if(sql.startsWith("INSERT INTO public.customer_subscriptions"))rows=[{id:`subscription-${values?.[1]}`}];
    else if(sql.startsWith("SELECT coalesce(max(sequence_number)"))rows=[{n:1}];
    else if(sql.startsWith("INSERT INTO public.customer_subscription_events"))rows=[{id:`event-${values?.[1]}`}];
    return{rows,rowCount:rows.length} as unknown as QueryResult<Row>;},release(){}};
  const startedAt=new Date("2026-12-01T00:00:00Z");
  await activateWebsiteSubscription(client,{customerId:customer,websiteId:restaurant,planKey:"basic",billingPeriod:"monthly",requestType:"plan_change",startedAt,endsAt:new Date("2027-01-01T00:00:00Z"),requestId,adminId:null});
  await activateWebsiteSubscription(client,{customerId:customer,websiteId:personal,planKey:"premium",billingPeriod:"annual",requestType:"plan_change",startedAt,endsAt:new Date("2027-12-01T00:00:00Z"),requestId,adminId:null});
  const subscriptions=writes.filter(write=>write.sql.startsWith("INSERT INTO public.customer_subscriptions"));
  const periods=writes.filter(write=>write.sql.startsWith("INSERT INTO public.customer_subscription_periods("));
  assert.deepEqual(subscriptions.map(write=>write.values?.slice(1,3)),[[restaurant,"basic"],[personal,"premium"]]);
  assert.deepEqual(periods.map(write=>write.values?.slice(2,8)),[[customer,restaurant,1,"basic","basic","monthly"],[customer,personal,1,"premium","premium","annual"]]);
  assert.equal(writes.filter(write=>write.sql.startsWith("INSERT INTO public.customer_subscription_events")).every(write=>write.values?.[0]===customer),true);
});
