import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { calculateAutomaticYearlyPrice, calculateFixedPremiumMonthlyPrice, calculatePercentageDiscount } from "./pricingPromotionService.js";
import { createPlanPromotion, listAdminPromotions } from "./pricingPromotionService.js";

test("automatic yearly price is monthly price times twelve rounded to cents",()=>{
  assert.equal(calculateAutomaticYearlyPrice(125.25),1503);
  assert.equal(calculateAutomaticYearlyPrice(0),0);
  assert.throws(()=>calculateAutomaticYearlyPrice(-1),RangeError);
});

test("fixed monthly premium adds a constant ETB amount after yearly per-month rounding",()=>{
  assert.equal(calculateFixedPremiumMonthlyPrice(1200,20),120);
  assert.equal(calculateFixedPremiumMonthlyPrice(3600,50),350);
  assert.equal(calculateFixedPremiumMonthlyPrice(1201,0),100.08);
  assert.throws(()=>calculateFixedPremiumMonthlyPrice(0,10),RangeError);
  assert.throws(()=>calculateFixedPremiumMonthlyPrice(1200,-1),RangeError);
});

test("promotion discounts are calculated to currency cents without changing base prices",()=>{
  assert.deepEqual(calculatePercentageDiscount(101,15),{discountAmount:15.15,finalAmount:85.85});
  assert.deepEqual(calculatePercentageDiscount(10.01,33.33),{discountAmount:3.34,finalAmount:6.67});
  assert.deepEqual(calculatePercentageDiscount(50,100),{discountAmount:50,finalAmount:0});
  assert.throws(()=>calculatePercentageDiscount(10,0),RangeError);
  assert.throws(()=>calculatePercentageDiscount(-1,20),RangeError);
});

function promotionPool(handler:(sql:string,values?:unknown[])=>Record<string,unknown>[]){const statements:string[]=[];const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){statements.push(sql);return{rows:handler(sql,values),rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};return{getPool:()=>pool,statements};}

test("promotion creation rejects overlapping schedule windows for the same plan and period",async()=>{
  const mock=promotionPool(sql=>sql.startsWith("SELECT 1 FROM public.customer_plan_promotions")?[{exists:1}]:[]);
  await assert.rejects(createPlanPromotion({name:"New",planKey:"basic",billingPeriod:"monthly",percentage:15,startsAt:"2026-12-01T00:00:00.000Z",endsAt:"2026-12-15T00:00:00.000Z",reason:"Test"},"admin-id",mock.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="PROMOTION_OVERLAP");
  assert.equal(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_plan_promotions")),false);assert.equal(mock.statements.at(-1),"ROLLBACK");
});

test("promotion status changes exactly at start and end boundaries",async()=>{
  const start=new Date("2035-01-01T00:00:00.000Z"),end=new Date("2035-01-02T00:00:00.000Z");
  const base={name:"Timing",plan_key:"basic",billing_period:"monthly",percentage:"10.00",reason:"test",is_active:true,created_at:new Date()};
  const mock=promotionPool(sql=>sql.startsWith("SELECT * FROM public.customer_plan_promotions")?[{...base,id:"00000000-0000-4000-8000-000000000001",starts_at:start,ends_at:end}]:[]);
  const beforeStart=await listAdminPromotions(mock.getPool,start.getTime()-1);
  const atStart=await listAdminPromotions(mock.getPool,start.getTime());
  const atEnd=await listAdminPromotions(mock.getPool,end.getTime());
  assert.equal(beforeStart.promotions[0]?.status,"scheduled");
  assert.equal(atStart.promotions[0]?.status,"active");
  assert.equal(atEnd.promotions[0]?.status,"expired");
});
