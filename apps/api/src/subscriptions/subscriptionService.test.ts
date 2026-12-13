import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { cancelCustomerPlanChangeRequest, configureAdminPlan, createCustomerPlanChangeRequest, getCustomerSubscriptionSummary, listActivePlanPrices, listAdminAssignments, listAdminPlanPrices, listAdminPlanRequests, listCustomerPlanChangeRequests, saveAdminPlanPrice, setBusinessPlusSubscription } from "./subscriptionService.js";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";

// enforceCustomerLifecycle() runs first in every customer subscription transaction (it joins the canonical subscription
// for the one-time Test Plan expiry rule), so request fakes must answer its lifecycle read with a current, unexpired row.
const LIFECYCLE_SQL_PREFIX="SELECT acquisition_type,subscription_state,subscription.plan_key AS subscription_plan_key";
function currentLifecycleRow(overrides:Record<string,unknown>={}){
 return{acquisition_type:"self_service",subscription_state:"none",subscription_plan_key:"legacy_free",subscription_started_at:null,subscription_expires_at:null,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_duration_seconds:null,trial_plan_key:null,trial_configuration_version_id:null,trial_ended_at:null,trial_expired:false,subscription_expired:false,subscription_grace_ended:false,account_active:true,...overrides};
}

function requestCreationPool(priceAmount:string){
 const statements:string[]=[];const createdAt=new Date("2026-01-01T00:00:00Z");
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){statements.push(sql);if(sql.startsWith(LIFECYCLE_SQL_PREFIX))return{rows:[currentLifecycleRow()],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT assignment.plan_key"))return{rows:[{plan_key:"legacy_free"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT price.amount"))return{rows:[{amount:priceAmount}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT id FROM public.customer_plan_change_requests"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.customer_plan_change_requests"))return{rows:[{id:values?.[0],current_plan_key:"legacy_free",requested_plan_key:values?.[3],status:values?.[6],request_type:values?.[4],message:values?.[5],created_at:createdAt,decided_at:values?.[6]==="approved"?createdAt:null,decision_reason:values?.[6]==="approved"?"Automatically activated because the configured plan price is zero.":null,cancelled_at:null,closed_at:null,close_reason:null}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("UPDATE public.customer_plan_assignments"))return{rows:[],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT subscription_state"))return{rows:[{subscription_state:"active",subscription_started_at:createdAt,subscription_expires_at:new Date("2027-01-01T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT clock_timestamp"))return{rows:[{verified_at:createdAt}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.customer_subscription_events"))return{rows:[{id:"event-id"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.customer_subscriptions"))return{rows:[{id:"sub-id",current_period_id:null}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT version.id,version.display_name"))return{rows:[{id:"config-id",display_name:"Essential",feature_snapshot:{website_limit:1}}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT coalesce(max(sequence_number)"))return{rows:[{next_sequence:1}],rowCount:1} as unknown as QueryResult<Row>;return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};return{getPool:()=>pool,statements};
}
function subscriptionSummaryPool(input:{assignedPlan?:"legacy_free"|"free"|"basic"|"premium";canonical?:Record<string,unknown>|null;trial?:boolean;lifecycleState?:string}){
 const assignedPlan=input.assignedPlan??"legacy_free";
 const snapshot=Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,valueType==="boolean"?true:null]));
 const now=new Date("2026-06-01T00:00:00.000Z"),end=new Date("2026-07-01T00:00:00.000Z");
 const lifecycle={acquisition_type:"self_service",subscription_state:input.lifecycleState??"active",subscription_plan_key:assignedPlan,subscription_started_at:new Date("2025-01-01T00:00:00.000Z"),subscription_expires_at:new Date("2025-02-01T00:00:00.000Z"),trial_state:input.trial?"active":"none",trial_started_at:input.trial?now:null,trial_expires_at:input.trial?end:null,trial_duration_seconds:input.trial?30*86400:null,trial_plan_key:input.trial?"basic":null,trial_configuration_version_id:input.trial?"trial-config":null,trial_ended_at:null,trial_expired:false,subscription_expired:false,subscription_grace_ended:false,editing_access_enabled:false,account_active:true};
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
   if(["BEGIN","COMMIT","ROLLBACK"].includes(sql))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT acquisition_type,subscription_state,subscription.plan_key AS subscription_plan_key,subscription_started_at"))return{rows:[lifecycle],rowCount:1} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT plan.plan_key, plan.display_name"))return{rows:[{plan_key:assignedPlan,display_name:assignedPlan==="legacy_free"?"Unpaid draft":"Assigned plan"}],rowCount:1} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT subscription.status,subscription.plan_key,period.ends_at AS period_ends_at"))return{rows:input.canonical?[{status:input.canonical.status,plan_key:input.canonical.plan_key,period_ends_at:input.canonical.period_ends_at??null,test_plan_expired:false,benefit_snapshot:input.canonical.current_period_id?snapshot:null,plan_display_name:input.canonical.current_period_id?"Canonical period plan":null}]:[],rowCount:input.canonical?1:0} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT display_name FROM public.customer_plans WHERE plan_key='legacy_free'"))return{rows:[{display_name:"Unpaid draft"}],rowCount:1} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT granted_at,expires_at FROM public.customer_test_plan_grants"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT lifecycle.trial_plan_key"))return{rows:input.trial?[{plan_key:"basic",display_name:"Trial Professional",feature_snapshot:snapshot}]:[],rowCount:input.trial?1:0} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT feature_key, value FROM public.customer_plan_entitlements"))return{rows:Object.entries(snapshot).map(([feature_key,value])=>({feature_key,value})),rowCount:PLAN_ENTITLEMENT_FEATURES.length} as unknown as QueryResult<Row>;
   if(sql.includes("FROM public.customer_plan_entitlement_overrides"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT assignment.plan_key, plan.display_name"))return{rows:[{plan_key:assignedPlan,display_name:"Assigned plan",assigned_at:now}],rowCount:1} as unknown as QueryResult<Row>;
   if(sql.startsWith("WITH owned AS"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
   if(sql.startsWith("SELECT subscription.plan_key,subscription.status"))return{rows:input.canonical?[input.canonical]:[],rowCount:input.canonical?1:0} as unknown as QueryResult<Row>;
   throw new Error(`Unexpected subscription summary SQL: ${sql}`);
 },release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 return()=>pool;
}
test("paid plan changes proceed directly to awaiting payment without admin approval or activation",async()=>{const mock=requestCreationPool("300.00");const result=await createCustomerPlanChangeRequest("customer","basic",undefined,mock.getPool);assert.equal(result.status,"awaiting_payment");assert.ok(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_plan_change_requests")));assert.equal(mock.statements.some(sql=>sql.includes("customer_plan_assignment_events")),false);assert.equal(mock.statements.some(sql=>sql.startsWith("UPDATE public.customer_plan_assignments")),false);assert.equal(mock.statements.some(sql=>sql.includes("FROM public.users WHERE id=$1 AND platform_role='admin'")),false);});
test("zero-price Essential changes activate immediately without reactivating previously suspended websites",async()=>{const mock=requestCreationPool("0.00");const result=await createCustomerPlanChangeRequest("customer","free",undefined,mock.getPool);assert.equal(result.status,"approved");assert.ok(mock.statements.some(sql=>sql.startsWith("UPDATE public.customer_plan_assignments")));assert.ok(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_plan_assignment_events")));assert.ok(mock.statements.some(sql=>sql.startsWith("INSERT INTO public.customer_subscription_events")));assert.ok(mock.statements.some(sql=>sql.includes("customer_notifications")));assert.equal(mock.statements.some(sql=>sql.includes("SET status='active',lifecycle_suspended=false")),false);});

test("manual Business Plus deactivation changes account subscription state without changing website administration state",async()=>{
 const statements:string[]=[];
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){statements.push(sql);let rows:Record<string,unknown>[]=[];if(sql.startsWith("SELECT id FROM public.users"))rows=[{id:"admin"}];else if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))rows=[{plan_key:"premium"}];else if(sql.startsWith("SELECT period.id FROM public.customer_subscriptions subscription"))rows=[{id:"admin-grant-period"}];else if(sql.startsWith("SELECT subscription_state,subscription_started_at"))rows=[{subscription_state:"active",subscription_started_at:new Date("2026-01-01T00:00:00Z")}];else if(sql.includes("INSERT INTO public.customer_subscription_events"))rows=[{id:"event",occurred_at:new Date("2026-11-01T00:00:00Z")}];return{rows,rowCount:rows.length} as unknown as QueryResult<Row>;},release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 const result=await setBusinessPlusSubscription("customer","deactivate","admin","Policy change",()=>pool);
 assert.equal(result.subscriptionState,"manually_deactivated");
 assert.ok(statements.some(sql=>sql.includes("UPDATE public.customer_lifecycles SET subscription_state='manually_deactivated'")));
 assert.equal(statements.some(sql=>sql.includes("UPDATE public.websites")),false);
});


test("paid Business Plus subscriptions cannot be deactivated through the administrator grant control",async()=>{
 // Since 0068 customers can buy Business Plus; only an administrator-granted period may be manually deactivated.
 const statements:string[]=[];
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){statements.push(sql);let rows:Record<string,unknown>[]=[];if(sql.startsWith("SELECT id FROM public.users"))rows=[{id:"admin"}];else if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))rows=[{plan_key:"premium"}];else if(sql.startsWith("SELECT subscription_state,subscription_started_at"))rows=[{subscription_state:"active",subscription_started_at:new Date("2026-01-01T00:00:00Z")}];return{rows,rowCount:rows.length} as unknown as QueryResult<Row>;},release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 await assert.rejects(setBusinessPlusSubscription("customer","deactivate","admin","Policy change",()=>pool),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="BUSINESS_PLUS_NOT_ADMIN_GRANTED");
 assert.equal(statements.some(sql=>sql.includes("UPDATE public.customer_lifecycles")),false);
 assert.equal(statements.some(sql=>sql.includes("UPDATE public.customer_subscriptions")),false);
});
test("admin Business Plus activation converts an active trial and records its ending at the grant time",async()=>{
 const statements:Array<{sql:string;values?:unknown[]}>=[];
 const grantTime=new Date("2026-12-08T12:00:00.000Z");
 const trialStartedAt=new Date("2026-12-01T12:00:00.000Z");
 const trialExpiresAt=new Date("2026-12-15T12:00:00.000Z");
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){
  statements.push({sql,values});
  if(sql.startsWith("SELECT id FROM public.users"))return{rows:[{id:"admin"}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT $1::timestamptz>clock_timestamp()"))return{rows:[{valid:true}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT plan_key FROM public.customer_plan_assignments"))return{rows:[{plan_key:"test_plan"}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT subscription_state,subscription_started_at"))return{rows:[{subscription_state:"expired",subscription_started_at:trialStartedAt}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.includes("AS \"currentPeriodIsAdminGrant\""))return{rows:[{lifecycleState:"expired",inPaidWindow:false,hasAdminGrant:false,currentPeriodIsAdminGrant:false}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT plan_key,scheduled_downgrade_plan_key"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT clock_timestamp() AS granted_at"))return{rows:[{granted_at:grantTime}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("UPDATE public.customer_lifecycles SET trial_state='expired'"))return{rows:[{trial_started_at:trialStartedAt,trial_expires_at:trialExpiresAt,trial_duration_seconds:14*86400,trial_plan_key:"premium",trial_configuration_version_id:"trial-config",trial_ended_at:grantTime,action:"converted"}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("UPDATE public.customer_lifecycles SET subscription_state='active'"))return{rows:[{started_at:grantTime}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("INSERT INTO public.customer_subscription_events"))return{rows:[{id:"business-plus-event"}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("INSERT INTO public.customer_subscriptions"))return{rows:[{id:"subscription",current_period_id:null}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT version.id,version.display_name"))return{rows:[{id:"premium-config",display_name:"Business Plus",feature_snapshot:{website_limit:10}}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT coalesce(max(sequence_number)"))return{rows:[{next_sequence:1}],rowCount:1} as unknown as QueryResult<Row>;
  return{rows:[],rowCount:1} as unknown as QueryResult<Row>;
 },release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 const grantExpiry=new Date(Date.now()+30*86400000).toISOString();
 const result=await setBusinessPlusSubscription("customer","activate","admin","Support grant",()=>pool,grantExpiry);
 assert.equal(result.subscriptionState,"active");
 const closeTrial=statements.find(entry=>entry.sql.startsWith("UPDATE public.customer_lifecycles SET trial_state='expired'"));
 assert.ok(closeTrial,"activation expires any active temporary trial");
 assert.match(closeTrial.sql,/CASE WHEN trial_expires_at<=\$2 THEN trial_expires_at ELSE \$2 END/u);
 assert.deepEqual(closeTrial.values,["customer",grantTime]);
 const audit=statements.find(entry=>entry.sql.startsWith("INSERT INTO public.customer_trial_audit_events"));
 assert.ok(audit,"trial conversion is retained in immutable history");
 assert.equal(audit.values?.[1],"admin");assert.equal(audit.values?.[2],"converted");assert.equal(audit.values?.[8],grantTime);
 assert.ok(statements.some(entry=>entry.sql.startsWith("UPDATE public.customer_lifecycles SET subscription_state='active'")&&entry.values?.[2]===grantTime),"the paid grant starts at the trial conversion instant");
});

test("subscription usage includes matching reserved team capacity for each owned website",async()=>{
 const sites=[{website_id:"00000000-0000-4000-8000-000000000021",slug:"below",menu_items:1,menu_categories:1,gallery_images:0},{website_id:"00000000-0000-4000-8000-000000000022",slug:"at-limit",menu_items:2,menu_categories:3,gallery_images:4},{website_id:"00000000-0000-4000-8000-000000000023",slug:"over-limit",menu_items:5,menu_categories:1,gallery_images:8}];
 const values={website_limit:2,menu_item_limit:2,menu_category_limit:3,gallery_image_limit:4,team_member_limit:null};
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,queryValues?:unknown[]){if(sql==="BEGIN"||sql==="COMMIT"||sql==="ROLLBACK"||sql.startsWith("SET TRANSACTION"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT acquisition_type,subscription_state,subscription.plan_key AS subscription_plan_key,subscription_started_at"))return{rows:[{acquisition_type:"self_service",subscription_state:"active",subscription_plan_key:"basic",subscription_started_at:new Date("2026-01-01T00:00:00Z"),subscription_expires_at:new Date("2027-01-01T00:00:00Z"),trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:false,editing_access_enabled:false}],rowCount:1} as unknown as QueryResult<Row>;if(sql.includes("FROM public.customer_subscriptions subscription"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.includes("FROM public.customer_lifecycles lifecycle"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT cancel_at_period_end"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.includes("FROM public.customer_plan_assignments assignment JOIN public.customer_plans"))return{rows:[{plan_key:"basic",display_name:"Basic",assigned_at:new Date("2026-01-01T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;if(sql.includes("FROM public.customer_plan_assignments AS assignment"))return{rows:[{plan_key:"basic",display_name:"Basic"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.includes("FROM public.customer_plan_entitlements"))return{rows:PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>({feature_key:key,value:valueType==="boolean"?false:values[key as keyof typeof values]??null})),rowCount:PLAN_ENTITLEMENT_FEATURES.length} as unknown as QueryResult<Row>;if(sql.includes("FROM public.customer_plan_entitlement_overrides"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.includes("WITH owned AS"))return{rows:sites,rowCount:sites.length} as unknown as QueryResult<Row>;if(sql.includes("FROM public.website_memberships WHERE website_id=$1 AND role IN ('editor','viewer')")){const index=sites.findIndex(site=>site.website_id===queryValues?.[0]);return{rows:[{members:index+1,pending:index===0?1:0}],rowCount:1} as unknown as QueryResult<Row>;}if(sql.startsWith("SELECT display_name FROM public.customer_plans WHERE plan_key='legacy_free'"))return{rows:[{display_name:"Unpaid draft"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT granted_at,expires_at FROM public.customer_test_plan_grants"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;throw new Error(`Unexpected SQL: ${sql}`);},release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 const result=await getCustomerSubscriptionSummary("00000000-0000-4000-8000-000000000011",()=>pool);
 assert.equal(result.usage.websites,3);
 assert.deepEqual(result.usage.perWebsite.map(site=>[site.slug,site.menuItems,site.menuCategories,site.galleryImages]),[["below",1,1,0],["at-limit",2,3,4],["over-limit",5,1,8]]);
 assert.deepEqual(result.usage.perWebsite.map(site=>[site.teamMembers.members,site.teamMembers.pendingInvitations,site.teamMembers.used,site.teamMembers.limit]),[[1,1,2,null],[2,0,2,null],[3,0,3,null]]);
 assert.equal(result.entitlements.features.find(feature=>feature.key==="team_member_limit")?.value,null);
});

function publicPricesPool(rows:Record<string,unknown>[]){let query="";const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){query=sql;return{rows,rowCount:rows.length} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};return{getPool:()=>pool,getQuery:()=>query};}
test("public plan pricing exposes active promotion amounts from the existing checkout discount calculation",async()=>{
 const mock=publicPricesPool([{plan_key:"basic",currency:"ETB",billing_period:"monthly",amount:"100.00",promotion_id:"00000000-0000-4000-8000-000000000001",promotion_name:"Current offer",promotion_percentage:"15.00",promotion_starts_at:new Date("2026-01-01T00:00:00Z"),promotion_ends_at:new Date("2026-12-01T00:00:00Z"),upcoming_promotions:[]}]);
 const [price]=await listActivePlanPrices(mock.getPool);assert.equal(price?.amount,100);assert.deepEqual(price?.promotion,{id:"00000000-0000-4000-8000-000000000001",name:"Current offer",planKey:"basic",billingPeriod:"monthly",status:"active",percentage:15,baseAmount:100,discountAmount:15,finalAmount:85,startsAt:"2026-01-01T00:00:00.000Z",endsAt:"2026-12-01T00:00:00.000Z"});
});
test("public plan pricing exposes scheduled matching promotions without applying them to checkout price",async()=>{
 const mock=publicPricesPool([{plan_key:"basic",currency:"ETB",billing_period:"annual",amount:"1000.00",promotion_id:null,promotion_name:null,promotion_percentage:null,promotion_starts_at:null,promotion_ends_at:null,upcoming_promotions:[{id:"00000000-0000-4000-8000-000000000002",name:"Annual offer",percentage:20,startsAt:"2026-12-01T00:00:00.000Z",endsAt:"2027-01-01T00:00:00.000Z"}]}]);
 const [price]=await listActivePlanPrices(mock.getPool);assert.equal(price?.amount,1000);assert.equal(price?.promotion,undefined);assert.deepEqual(price?.upcomingPromotions,[{id:"00000000-0000-4000-8000-000000000002",name:"Annual offer",planKey:"basic",billingPeriod:"annual",status:"scheduled",percentage:20,baseAmount:1000,startsAt:"2026-12-01T00:00:00.000Z",endsAt:"2027-01-01T00:00:00.000Z"}]);
});
test("public promotion query uses inclusive start and exclusive end boundaries and excludes inactive and manual-billing offers",async()=>{
 const mock=publicPricesPool([{plan_key:"premium",currency:"ETB",billing_period:"manual",amount:"5000.00",promotion_id:null,promotion_name:null,promotion_percentage:null,promotion_starts_at:null,promotion_ends_at:null,upcoming_promotions:[]}]);
 const [price]=await listActivePlanPrices(mock.getPool);assert.equal(price?.promotion,undefined);assert.equal(price?.upcomingPromotions,undefined);const sql=mock.getQuery();assert.match(sql,/starts_at<=clock_timestamp\(\) AND ends_at>clock_timestamp\(\)/u);assert.match(sql,/scheduled\.starts_at>clock_timestamp\(\) AND scheduled\.ends_at>clock_timestamp\(\)/u);assert.match(sql,/scheduled\.is_active/u);assert.match(sql,/scheduled\.billing_period='both' OR scheduled\.billing_period=price\.billing_period/u);assert.match(sql,/price\.billing_period IN \('monthly','annual'\)/u);// Since 0068 Business Plus bills monthly/annually like other plans; promotions stay limited to recurring prices,
 // The public price list and both promotion subqueries are limited to recurring prices, so manual prices never carry promotions.
 assert.equal(sql.match(/price\.billing_period IN \('monthly','annual'\)/gu)?.length,3);
});

test("subscription summary takes paid plan, status, term and dates from the canonical current period",async()=>{
 const getPool=subscriptionSummaryPool({assignedPlan:"legacy_free",lifecycleState:"active",canonical:{plan_key:"basic",status:"active",current_period_id:"period-monthly",plan_display_name:"Professional",billing_period:"monthly",renewal_billing_period:"monthly",period_started_at:new Date("2026-03-01T00:00:00Z"),period_ends_at:new Date("2026-04-01T00:00:00Z"),cancel_at_period_end:false,scheduled_downgrade_plan_key:null,scheduled_downgrade_effective_at:null}});
 const result=await getCustomerSubscriptionSummary("customer-id",getPool);
 assert.equal(result.currentPlan.planKey,"basic");assert.equal(result.currentPlan.planName,"Professional");
 assert.equal(result.subscription?.status,"active");assert.equal(result.subscription?.billingPeriod,"monthly");assert.equal(result.subscription?.billingModel,"monthly");
 assert.equal(result.subscription?.startedAt,"2026-03-01T00:00:00.000Z");assert.equal(result.subscription?.expiresAt,"2026-04-01T00:00:00.000Z");
});

test("subscription summary preserves grace and expired states from the canonical subscription",async()=>{
 for(const status of ["grace","expired"] as const){const getPool=subscriptionSummaryPool({assignedPlan:"basic",lifecycleState:"active",canonical:{plan_key:"basic",status,current_period_id:`period-${status}`,plan_display_name:"Professional",billing_period:"annual",renewal_billing_period:"annual",period_started_at:new Date("2025-01-01T00:00:00Z"),period_ends_at:new Date("2026-01-01T00:00:00Z"),cancel_at_period_end:false,scheduled_downgrade_plan_key:null,scheduled_downgrade_effective_at:null}});const result=await getCustomerSubscriptionSummary("customer-id",getPool);assert.equal(result.subscription?.status,status);assert.equal(result.subscription?.billingPeriod,"yearly");assert.equal(result.subscription?.renewalBillingPeriod,"yearly");assert.equal(result.subscription?.expiresAt,"2026-01-01T00:00:00.000Z");}
});

test("subscription summary returns trial details without inventing a paid period",async()=>{
 const getPool=subscriptionSummaryPool({assignedPlan:"legacy_free",trial:true,canonical:{plan_key:"legacy_free",status:"awaiting_payment",current_period_id:null,plan_display_name:"Unpaid draft",billing_period:null,renewal_billing_period:null,period_started_at:null,period_ends_at:null,cancel_at_period_end:false,scheduled_downgrade_plan_key:null,scheduled_downgrade_effective_at:null}});
 const result=await getCustomerSubscriptionSummary("customer-id",getPool);
 assert.equal(result.subscription,null);assert.equal(result.trial.state,"active");assert.equal(result.trial.planKey,"basic");assert.equal(result.trial.startedAt,"2026-06-01T00:00:00.000Z");
});

test("subscription summary leaves subscription null when there is no paid current period",async()=>{
 const getPool=subscriptionSummaryPool({assignedPlan:"legacy_free",canonical:{plan_key:"legacy_free",status:"awaiting_payment",current_period_id:null,plan_display_name:"Unpaid draft",billing_period:null,renewal_billing_period:null,period_started_at:null,period_ends_at:null,cancel_at_period_end:false,scheduled_downgrade_plan_key:null,scheduled_downgrade_effective_at:null}});
 const result=await getCustomerSubscriptionSummary("customer-id",getPool);assert.equal(result.currentPlan.planKey,"legacy_free");assert.equal(result.subscription,null);
});

test("subscription summary separates immutable current-period billing from the next-renewal preference",async()=>{
 const getPool=subscriptionSummaryPool({assignedPlan:"basic",canonical:{plan_key:"basic",status:"active",current_period_id:"period-controls",plan_display_name:"Professional",billing_period:"monthly",renewal_billing_period:"annual",period_started_at:new Date("2026-01-01T00:00:00Z"),period_ends_at:new Date("2026-12-31T00:00:00Z"),cancel_at_period_end:true,scheduled_downgrade_plan_key:"free",scheduled_downgrade_effective_at:new Date("2026-12-31T00:00:00Z")}});
 const result=await getCustomerSubscriptionSummary("customer-id",getPool);
 assert.equal(result.subscription?.billingPeriod,"monthly");assert.equal(result.subscription?.renewalBillingPeriod,"yearly");assert.equal(result.subscription?.startedAt,"2026-01-01T00:00:00.000Z");assert.equal(result.subscription?.expiresAt,"2026-12-31T00:00:00.000Z");
 assert.equal(result.subscription?.cancellationScheduled,true);assert.equal(result.subscription?.cancellationEffectiveAt,"2026-12-31T00:00:00.000Z");
 assert.equal(result.subscription?.scheduledDowngradePlanKey,"free");assert.equal(result.subscription?.scheduledDowngradeAt,"2026-12-31T00:00:00.000Z");assert.equal("scheduledBillingPeriod" in result.subscription!,false);
});

test("subscription summary retains the applied downgrade timestamp for presentation",async()=>{
 const appliedAt=new Date("2026-12-31T00:00:00.000Z");
 const getPool=subscriptionSummaryPool({assignedPlan:"free",canonical:{plan_key:"free",status:"grace",current_period_id:"period-applied-downgrade",plan_display_name:"Essential",billing_period:"annual",renewal_billing_period:"annual",period_started_at:new Date("2026-01-01T00:00:00Z"),period_ends_at:new Date("2026-12-31T00:00:00Z"),cancel_at_period_end:false,scheduled_downgrade_plan_key:"free",scheduled_downgrade_effective_at:appliedAt,scheduled_downgrade_applied_at:appliedAt}});
 const result=await getCustomerSubscriptionSummary("customer-id",getPool);
 assert.equal(result.subscription?.scheduledDowngradePlanKey,"free");
 assert.equal(result.subscription?.scheduledDowngradeAppliedAt,appliedAt.toISOString());
});

test("customer request creation derives its customer scope from the authenticated service argument and rejects an existing active request",async()=>{const statements:string[]=[];let activeValues:unknown[]=[];const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){if(sql.startsWith(LIFECYCLE_SQL_PREFIX))return{rows:[currentLifecycleRow()],rowCount:1} as unknown as QueryResult<Row>;statements.push(sql);if(sql.startsWith("SELECT assignment.plan_key"))return{rows:[{plan_key:"free"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT price.amount"))return{rows:[{amount:"300.00"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT id FROM public.customer_plan_change_requests")){activeValues=values??[];return{rows:[{id:"existing-request"}],rowCount:1} as unknown as QueryResult<Row>;}return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};await assert.rejects(createCustomerPlanChangeRequest("customer-session-id","basic","Please review",()=>pool),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="ACTIVE_PLAN_CHANGE_REQUEST");assert.equal(activeValues[0],"customer-session-id");assert.equal(statements.some(s=>s.startsWith("INSERT INTO public.customer_plan_change_requests")),false);assert.equal(statements.some(s=>s.startsWith("UPDATE public.customer_plan_assignments")),false);});

test("request cancellation includes the session customer in its conditional update",async()=>{const statements:string[]=[];let updateValues:unknown[]=[];const now=new Date("2026-01-01T00:00:00Z");const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){statements.push(sql);if(sql.startsWith("UPDATE public.customer_plan_change_requests")){updateValues=values??[];return{rows:[{id:"00000000-0000-4000-8000-000000000010",current_plan_key:"free",requested_plan_key:"basic",status:"cancelled",message:null,created_at:now,decided_at:null,decision_reason:null,cancelled_at:now,closed_at:null,close_reason:null}],rowCount:1} as unknown as QueryResult<Row>;}return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};const result=await cancelCustomerPlanChangeRequest("customer-session-id","00000000-0000-4000-8000-000000000010",()=>pool);assert.equal(result.status,"cancelled");assert.ok(statements.find(s=>s.startsWith("UPDATE public.customer_plan_change_requests"))?.includes("status='awaiting_payment'"));assert.deepEqual(updateValues.slice(0,2),["00000000-0000-4000-8000-000000000010","customer-session-id"]);});


test("admin pricing reads issue sequential queries and include availability and visibility audits",async()=>{let queryInFlight=false;const statements:string[]=[];const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){assert.equal(queryInFlight,false,"a query started before the previous query completed");queryInFlight=true;statements.push(sql);await new Promise(resolve=>setImmediate(resolve));queryInFlight=false;return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};const result=await listAdminPlanPrices(()=>pool);assert.deepEqual(result,{plans:[],prices:[],audit:[]});assert.equal(statements.length,5);assert.match(statements[0]!,/FROM public\.customer_plans/u);assert.match(statements[1]!,/FROM public\.customer_plan_prices/u);assert.match(statements[2]!,/FROM public\.customer_plan_pricing_audit_events/u);assert.match(statements[3]!,/FROM public\.customer_plan_availability_audit_events/u);assert.match(statements[4]!,/FROM public\.customer_plan_visibility_audit_events/u);});

test("admin pricing distinguishes legacy monthly records from rows with a configured premium",async()=>{
 const now=new Date("2026-11-16T00:00:00Z");
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
  if(sql.startsWith("SELECT id,plan_key,currency,billing_period,amount,is_active,yearly_price_mode,monthly_premium"))return{rows:[
   {id:"legacy",plan_key:"basic",currency:"ETB",billing_period:"monthly",amount:"99.00",is_active:true,monthly_premium:null,created_at:now,updated_at:now},
   {id:"configured",plan_key:"basic",currency:"ETB",billing_period:"annual",amount:"1200.00",is_active:true,yearly_price_mode:"manual",monthly_premium:"20.00",created_at:now,updated_at:now},
  ],rowCount:2} as unknown as QueryResult<Row>;
  return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
 },release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 const result=await listAdminPlanPrices(()=>pool);
 assert.equal(result.prices.find(price=>price.id==="legacy")?.monthlyPremium,null);
 assert.equal(result.prices.find(price=>price.id==="configured")?.monthlyPremium,20);
});

test("admin plan request listing reads legacy request rows when migration 0028 request_type is not installed",async()=>{
 const statements:string[]=[];const now=new Date("2026-11-16T00:00:00Z");
 const row={id:"00000000-0000-4000-8000-000000000051",current_plan_key:"free",requested_plan_key:"basic",status:"awaiting_payment",message:null,created_at:now,decided_at:null,decision_reason:null,cancelled_at:null,closed_at:null,close_reason:null,customer_id:"00000000-0000-4000-8000-000000000052",customer_name:"Ada",customer_email:"ada@example.test",decided_by_name:null};
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){statements.push(sql);if(sql.includes("SELECT request.id"))return{rows:[row],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT count(*)::int total"))return{rows:[{total:"1"}],rowCount:1} as unknown as QueryResult<Row>;throw new Error(`Unexpected SQL: ${sql}`);},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 const result=await listAdminPlanRequests({limit:25,offset:0},()=>pool);
 assert.equal(result.requests[0]?.requestType,"plan_change");assert.equal(result.total,1);
 assert.match(statements[0]!,/COALESCE\(to_jsonb\(request\)->>'request_type','plan_change'\) AS request_type/u);
 assert.doesNotMatch(statements[0]!,/request\.request_type/u);
});

test("Essential and Professional yearly prices must use the fixed-premium recurring editor",async()=>{
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(){return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 await assert.rejects(configureAdminPlan("free",{amount:125,currency:"ETB",billingPeriod:"annual",priceActive:true,planActive:true,isPublic:true,reason:"Annual price review"},"admin-id",()=>pool),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="FIXED_PREMIUM_PRICING_REQUIRED");
});
test("admin assignments return existing customer plans and honor search and plan filters",async()=>{
 const statements:string[]=[];const now=new Date("2026-11-16T00:00:00Z");
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){statements.push(sql);if(sql.includes("SELECT u.id customer_id")){assert.deepEqual(values,["%Ada%","free",25,0]);return{rows:[{customer_id:"customer-1",customer_name:"Ada",customer_email:"ada@example.test",plan_key:"free",plan_name:"Free",assigned_at:now,updated_at:now,subscription_status:"active",subscription_started_at:now,subscription_expires_at:null}],rowCount:1} as unknown as QueryResult<Row>;}if(sql.includes("SELECT count(*)::int total")){assert.deepEqual(values,["%Ada%","free"]);return{rows:[{total:1}],rowCount:1} as unknown as QueryResult<Row>;}throw new Error(`Unexpected SQL: ${sql}`);},release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 const result=await listAdminAssignments({q:"Ada",planKey:"free",limit:25,offset:0},()=>pool);
 assert.equal(result.total,1);assert.deepEqual(result.customers[0],{customerId:"customer-1",customerName:"Ada",customerEmail:"ada@example.test",planKey:"free",planName:"Free",assignedAt:now.toISOString(),updatedAt:now.toISOString(),subscriptionStatus:"active",subscriptionStartedAt:now.toISOString(),subscriptionExpiresAt:null});
 assert.match(statements[0]!,/JOIN public\.customer_plans p ON p\.plan_key=a\.plan_key/u);
 assert.match(statements[0]!,/LEFT JOIN public\.customer_lifecycles lifecycle/u);
});

test("paid plan change request proceeds to awaiting payment and leaves the existing assignment unchanged",async()=>{const id="00000000-0000-4000-8000-000000000040";const now=new Date("2026-11-16T00:00:00Z");const statements:string[]=[];const created={id,current_plan_key:"free",requested_plan_key:"basic",status:"awaiting_payment",message:null,created_at:now,decided_at:null,decision_reason:null,cancelled_at:null,closed_at:null,close_reason:null};const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){if(sql.startsWith(LIFECYCLE_SQL_PREFIX))return{rows:[currentLifecycleRow()],rowCount:1} as unknown as QueryResult<Row>;statements.push(sql);if(sql.startsWith("SELECT assignment.plan_key"))return{rows:[{plan_key:"free"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT price.amount"))return{rows:[{amount:"300.00"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT id FROM public.customer_plan_change_requests"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.customer_plan_change_requests"))return{rows:[created],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT request.id"))return{rows:[created],rowCount:1} as unknown as QueryResult<Row>;return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};const request=await createCustomerPlanChangeRequest("customer-session-id","basic",undefined,()=>pool);assert.equal(request.status,"awaiting_payment");assert.equal(request.currentPlanKey,"free");assert.equal((await listCustomerPlanChangeRequests("customer-session-id",()=>pool))[0]?.id,id);assert.equal(statements.some(statement=>statement.includes("customer_plan_prices")),true);assert.equal(statements.some(statement=>statement.startsWith("UPDATE public.customer_plan_assignments")),false);const insertSql=statements.find(statement=>statement.startsWith("INSERT INTO public.customer_plan_change_requests"))??"";assert.match(insertSql,/RETURNING id,current_plan_key,requested_plan_key/u);assert.doesNotMatch(insertSql,/RETURNING request\./u);});

test("same-plan renewal requests defer monthly or yearly term selection to payment",async()=>{
 const statements:string[]=[];let values:unknown[]=[];const now=new Date("2026-11-16T00:00:00Z");
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,params?:unknown[]){if(sql.startsWith(LIFECYCLE_SQL_PREFIX))return{rows:[currentLifecycleRow()],rowCount:1} as unknown as QueryResult<Row>;statements.push(sql);if(sql.startsWith("SELECT status,plan_key,cancel_at_period_end"))return{rows:[{status:"active",plan_key:"free",cancel_at_period_end:false,scheduled_downgrade_plan_key:"free",scheduled_downgrade_applied_at:new Date("2026-10-01T00:00:00Z")}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT assignment.plan_key"))return{rows:[{plan_key:"free"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT price.amount"))return{rows:[{amount:"300.00"}],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT id FROM public.customer_plan_change_requests"))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;if(sql.startsWith("INSERT INTO public.customer_plan_change_requests")){values=params??[];return{rows:[{id:"00000000-0000-4000-8000-000000000041",current_plan_key:"free",requested_plan_key:"free",request_type:"renewal",status:"awaiting_payment",message:null,created_at:now,decided_at:null,decision_reason:null,cancelled_at:null,closed_at:null,close_reason:null}],rowCount:1} as unknown as QueryResult<Row>;}return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 const renewal=await createCustomerPlanChangeRequest("customer-session-id","free","Renew my current plan",()=>pool,"renewal");
 assert.equal(renewal.requestType,"renewal");assert.equal(values[4],"renewal");assert.equal(statements.some(sql=>sql.startsWith("UPDATE public.customer_plan_assignments")),false);
});

test("a pending scheduled downgrade still blocks a renewal request",async()=>{
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){if(sql.startsWith(LIFECYCLE_SQL_PREFIX))return{rows:[currentLifecycleRow()],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT status,plan_key,cancel_at_period_end"))return{rows:[{status:"active",plan_key:"free",cancel_at_period_end:false,scheduled_downgrade_plan_key:"free",scheduled_downgrade_applied_at:null}],rowCount:1} as unknown as QueryResult<Row>;
  if(sql.startsWith("SELECT assignment.plan_key"))return{rows:[{plan_key:"free"}],rowCount:1} as unknown as QueryResult<Row>;
  return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
 },release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 await assert.rejects(createCustomerPlanChangeRequest("customer-session-id","free",undefined,()=>pool,"renewal"),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="SUBSCRIPTION_DOWNGRADE_PENDING");
});

test("non-renewable plan error describes monthly and yearly request terms",async()=>{
 // Business Plus became renewable in 0068, so the error is exercised by renewing a plan other than the current one.
 const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){if(sql.startsWith(LIFECYCLE_SQL_PREFIX))return{rows:[currentLifecycleRow()],rowCount:1} as unknown as QueryResult<Row>;if(sql.startsWith("SELECT assignment.plan_key"))return{rows:[{plan_key:"basic"}],rowCount:1} as unknown as QueryResult<Row>;return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};
 const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
 await assert.rejects(createCustomerPlanChangeRequest("customer-session-id","premium",undefined,()=>pool,"renewal"),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="PLAN_NOT_RENEWABLE"&&/monthly or yearly/u.test(error.message)&&!/annual/u.test(error.message));
});

test("Essential and Professional prices cannot bypass fixed-premium recurring configuration",async()=>{const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(){return{rows:[],rowCount:0} as unknown as QueryResult<Row>;},release(){}};const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};for(const planKey of ["basic","free"] as const)await assert.rejects(saveAdminPlanPrice({planKey,currency:"ETB",billingPeriod:planKey==="free"?"annual":"monthly",amount:100,isActive:true,reason:"test"},"admin",undefined,()=>pool),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="FIXED_PREMIUM_PRICING_REQUIRED");});
