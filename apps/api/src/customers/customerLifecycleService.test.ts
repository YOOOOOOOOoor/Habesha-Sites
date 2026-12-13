import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient,ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { withTransaction } from "../database/transaction.js";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { resolveCustomerEntitlements } from "../entitlements/entitlementService.js";
import { enforceCustomerLifecycle,getDueSubscriptionExpiryReminderDays,grantCustomerTrial,processDueCustomerLifecycles } from "./customerLifecycleService.js";

const customerId="00000000-0000-4000-8000-000000000001",adminId="00000000-0000-4000-8000-000000000002";
const customerDataDeletion=/DELETE\s+FROM\s+public\.(websites|website_drafts|website_versions|media_assets|website_memberships|website_team_invitations|customer_lifecycles|customer_subscriptions|customer_subscription_events|customer_trial_audit_events|activity_events|customer_notifications|support_conversations|support_messages)/iu;
function poolFor(query:(sql:string,values?:unknown[])=>Record<string,unknown>[]){const statements:string[]=[];const parameters:unknown[][]=[];const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){statements.push(sql);parameters.push(values??[]);const rows=query(sql,values) as Row[];return{rows,rowCount:rows.length} as unknown as QueryResult<Row>},release(){}};return{pool:{async connect(){return client},async end(){}} as ManagedDatabasePool,statements,parameters};}

test("scheduled lifecycle scan locks only persisted deadlines and processes them in one recoverable transaction",async()=>{
  const f=poolFor(sql=>sql.includes("SELECT customer_id FROM public.customer_lifecycles")?[{customer_id:customerId}]:[]);
  const processed:string[]=[];
  const count=await processDueCustomerLifecycles(10,()=>f.pool,async(id,tx)=>{processed.push(id);await tx.query("SELECT $1",[id]);return {} as Awaited<ReturnType<typeof enforceCustomerLifecycle>>;});
  const select=f.statements.find(sql=>sql.includes("SELECT customer_id FROM public.customer_lifecycles"))??"";
  assert.equal(count,1);assert.deepEqual(processed,[customerId]);
  assert.match(select,/subscription_state='active' AND subscription_expires_at<=clock_timestamp\(\)/u);
  assert.match(select,/subscription_expires_at<=clock_timestamp\(\)-interval '168 hours'/u);
  assert.match(select,/trial_state='active' AND trial_expires_at<=clock_timestamp\(\)/u);
  assert.match(select,/FOR UPDATE SKIP LOCKED/u);
  assert.ok(f.statements.includes("BEGIN"));assert.ok(f.statements.includes("COMMIT"));
});

test("expiry reminder thresholds are inclusive, recover missed polls, and stop at expiry",()=>{
  const expiry=new Date("2026-12-10T12:00:00.000Z");
  assert.deepEqual(getDueSubscriptionExpiryReminderDays(expiry,new Date("2026-12-03T12:00:00.000Z")),[7]);
  assert.deepEqual(getDueSubscriptionExpiryReminderDays(expiry,new Date("2026-12-03T11:59:59.999Z")),[]);
  assert.deepEqual(getDueSubscriptionExpiryReminderDays(expiry,new Date("2026-12-09T12:00:00.000Z")),[7,1]);
  assert.deepEqual(getDueSubscriptionExpiryReminderDays(expiry,new Date("2026-12-09T12:00:00.001Z")),[7,1]);
  assert.deepEqual(getDueSubscriptionExpiryReminderDays(expiry,new Date("2026-12-10T12:00:00.000Z")),[]);
  assert.deepEqual(getDueSubscriptionExpiryReminderDays(expiry,new Date("2026-12-11T12:00:00.000Z")),[]);
});

test("upcoming reminders are transactionally deduplicated by customer, persisted expiry and interval",async()=>{
  const firstExpiry=new Date("2026-12-10T12:00:00.000Z"),now=new Date("2026-12-09T12:00:00.000Z");
  const ledgers=new Set<string>(),notifications:Array<unknown[]> = [];
  const f=poolFor((sql,values)=>{
    if(sql.includes("SELECT lifecycle.customer_id,lifecycle.subscription_expires_at"))return [{customer_id:customerId,subscription_expires_at:firstExpiry}];
    if(sql.includes("SELECT clock_timestamp() AS now_utc"))return [{now_utc:now}];
    if(sql.includes("INSERT INTO public.customer_subscription_expiry_reminders")){
      const key=`${String(values?.[0])}:${new Date(values?.[1] as Date|string).toISOString()}:${String(values?.[2])}`;
      if(ledgers.has(key))return [];
      ledgers.add(key);return [{id:`reminder-${String(values?.[2])}-${new Date(values?.[1] as Date|string).toISOString()}`}];
    }
    if(sql.includes("INSERT INTO public.customer_notifications")){notifications.push(values??[]);return [{id:"notification"}];}
    return [];
  });
  const first=await processDueCustomerLifecycles(10,()=>f.pool);
  const second=await processDueCustomerLifecycles(10,()=>f.pool);
  assert.equal(first,2);assert.equal(second,0);
  assert.equal(ledgers.size,2);assert.equal(notifications.length,2);
  assert.deepEqual(notifications.map(values=>values[1]).sort(),["subscription_expiring_1_day","subscription_expiring_7_days"]);
  for(const values of notifications){
    assert.match(String(values[3]),/2026-12-10/u);
    assert.equal(values[4],"/customer/subscription");
    assert.match(String(values[5]),/^subscription\.expiry_reminder\.(1|7)$/u);
  }
  const scan=f.statements.find(sql=>sql.includes("SELECT lifecycle.customer_id,lifecycle.subscription_expires_at"))??"";
  assert.match(scan,/subscription_state='active'/u);assert.match(scan,/subscription\.status='active'/u);
  assert.match(scan,/subscription\.cancel_at_period_end=false/u);assert.match(scan,/customer\.is_active/u);
  assert.match(scan,/subscription_expires_at>clock_timestamp\(\)/u);
  assert.match(scan,/FOR UPDATE OF lifecycle,subscription SKIP LOCKED/u);
  assert.match(scan,/NOT EXISTS \(SELECT 1 FROM public\.customer_subscription_expiry_reminders/u);
  assert.ok(f.statements.includes("BEGIN"));assert.ok(f.statements.includes("COMMIT"));
});

test("a changed expiry after renewal gets a new reminder identity while the prior expiry remains deduplicated",async()=>{
  const ledgers=new Set<string>(),expiryA=new Date("2026-12-10T12:00:00.000Z"),expiryB=new Date("2027-01-10T12:00:00.000Z");
  let currentExpiry:Date|string=expiryA;
  const f=poolFor((sql,values)=>{
    if(sql.includes("SELECT lifecycle.customer_id,lifecycle.subscription_expires_at"))return [{customer_id:customerId,subscription_expires_at:currentExpiry}];
    if(sql.includes("SELECT clock_timestamp() AS now_utc"))return [{now_utc:new Date(new Date(currentExpiry).getTime()-7*24*60*60*1000)}];
    if(sql.includes("INSERT INTO public.customer_subscription_expiry_reminders")){
      const key=`${String(values?.[0])}:${new Date(values?.[1] as Date|string).toISOString()}:${String(values?.[2])}`;
      if(ledgers.has(key))return [];
      ledgers.add(key);return [{id:`reminder-${ledgers.size}`}];
    }
    return [];
  });
  await processDueCustomerLifecycles(10,()=>f.pool);currentExpiry=expiryB;
  await processDueCustomerLifecycles(10,()=>f.pool);
  assert.equal(ledgers.size,2);
  assert.ok([...ledgers].some(key=>key.includes(expiryA.toISOString())));
  assert.ok([...ledgers].some(key=>key.includes(expiryB.toISOString())));
});

test("concurrent mocked workers rely on row locking and the unique reminder ledger to create at most one notification",async()=>{
  const expiry=new Date("2026-12-10T12:00:00.000Z"),now=new Date("2026-12-09T12:00:00.000Z"),ledgers=new Set<string>();let notificationCount=0;
  const f=poolFor((sql,values)=>{
    if(sql.includes("SELECT lifecycle.customer_id,lifecycle.subscription_expires_at"))return [{customer_id:customerId,subscription_expires_at:expiry}];
    if(sql.includes("SELECT clock_timestamp() AS now_utc"))return [{now_utc:now}];
    if(sql.includes("INSERT INTO public.customer_subscription_expiry_reminders")){
      const key=`${String(values?.[0])}:${new Date(values?.[1] as Date|string).toISOString()}:${String(values?.[2])}`;
      if(ledgers.has(key))return [];
      ledgers.add(key);return [{id:`reminder-${String(values?.[2])}`}];
    }
    if(sql.includes("INSERT INTO public.customer_notifications")){notificationCount++;return [{id:"notification"}];}
    return [];
  });
  await Promise.all([processDueCustomerLifecycles(10,()=>f.pool),processDueCustomerLifecycles(10,()=>f.pool)]);
  assert.equal(ledgers.size,2);assert.equal(notificationCount,2);
  assert.ok(f.statements.filter(sql=>sql.includes("INSERT INTO public.customer_subscription_expiry_reminders")).every(sql=>sql.includes("ON CONFLICT(customer_id,subscription_expires_at,reminder_days) DO NOTHING")));
  assert.ok(f.statements.filter(sql=>sql.includes("SELECT lifecycle.customer_id,lifecycle.subscription_expires_at")).every(sql=>sql.includes("SKIP LOCKED")));
});

test("cancelled, suspended, expired and inactive accounts are excluded from reminder discovery",async()=>{
  const f=poolFor(sql=>sql.includes("SELECT lifecycle.customer_id,lifecycle.subscription_expires_at")?[]:[]);
  const processed=await processDueCustomerLifecycles(10,()=>f.pool);
  const scan=f.statements.find(sql=>sql.includes("SELECT lifecycle.customer_id,lifecycle.subscription_expires_at"))??"";
  assert.equal(processed,0);
  assert.match(scan,/lifecycle\.subscription_state='active'/u);
  assert.match(scan,/subscription\.status='active'/u);
  assert.match(scan,/subscription\.cancel_at_period_end=false/u);
  assert.match(scan,/customer\.is_active/u);
  assert.match(scan,/lifecycle\.subscription_expires_at>clock_timestamp\(\)/u);
  assert.equal(f.statements.some(sql=>sql.includes("INSERT INTO public.customer_subscription_expiry_reminders")),false);
  assert.equal(f.statements.some(sql=>sql.includes("INSERT INTO public.customer_notifications")),false);
});

test("trial expiry is checked from stored UTC timestamps without changing website administration state",async()=>{
  const started=new Date(Date.now()-25*60*60*1000),expires=new Date(Date.now()-60*60*1000);
  const f=poolFor(sql=>sql.includes("SELECT acquisition_type")?[{acquisition_type:"admin_created",subscription_state:"awaiting_payment",trial_state:"active",trial_started_at:started,trial_expires_at:expires,trial_expired:true}]:sql.includes("UPDATE public.customer_lifecycles")?[{trial_started_at:started,trial_expires_at:expires}]:[]);
  const state=await enforceCustomerLifecycle(customerId,(await f.pool.connect()));
  assert.equal(state.trialState,"expired");
  assert.ok(f.parameters.some(values=>values.map(String).join(" ").includes(expires.toISOString().slice(0,10))&&values.map(String).join(" ").includes("UTC")));
  assert.ok(f.statements.some(sql=>sql.includes("customer_trial_audit_events")));
  assert.equal(f.statements.some(sql=>sql.includes("UPDATE public.websites")),false);
  assert.ok(!f.statements.some(sql=>customerDataDeletion.test(sql)),"trial expiry must preserve the website, draft, versions, media, memberships, and history");
});

test("configurable trial grants persist the selected plan, snapshot and exact duration for any customer",async()=>{
  const started=new Date("2026-11-16T00:00:00.000Z"),expires=new Date("2026-11-23T00:00:00.000Z");
  const active=poolFor(sql=>sql.includes("SELECT id FROM public.users")?[{id:adminId}]:sql.includes("SELECT subscription_state,trial_state")?[{subscription_state:"awaiting_payment",trial_state:"none"}]:sql.includes("SELECT status FROM public.customer_subscriptions")?[]:sql.includes("SELECT trial_state,trial_started_at")?[{trial_state:"none",trial_started_at:null,trial_expires_at:null}]:sql.includes("current_configuration_version_id AS configuration_version_id")?[{configuration_version_id:"00000000-0000-4000-8000-000000000003"}]:sql.includes("RETURNING trial_started_at started_at")?[{started_at:started,expires_at:expires}]:[]);
  const granted=await grantCustomerTrial(customerId,adminId,{planKey:"basic",durationDays:7},()=>active.pool);
  assert.equal(Date.parse(granted.expiresAt)-Date.parse(granted.startedAt),7*24*60*60*1000);
  assert.equal(granted.planKey,"basic"); assert.equal(granted.durationDays,7);
  assert.ok(active.statements.some(sql=>sql.includes("trial_duration_seconds=$2::integer")&&sql.includes("make_interval(secs=>($2::integer)::double precision)")));
  assert.ok(active.statements.some(sql=>sql.includes("trial_configuration_version_id")));
  assert.ok(active.statements.some(sql=>sql.includes("customer_trial_audit_events")));
  assert.equal(active.statements.some(sql=>sql.includes("UPDATE public.websites site SET status='active'")),false,"granting another access condition must not reactivate a suspended website");

  const denied=poolFor(sql=>sql.includes("SELECT id FROM public.users")?[{id:adminId}]:sql.includes("SELECT subscription_state,trial_state")?[{subscription_state:"awaiting_payment",trial_state:"active"}]:sql.includes("SELECT status FROM public.customer_subscriptions")?[]:sql.includes("SELECT trial_state,trial_started_at")?[{trial_state:"active",trial_started_at:started,trial_expires_at:new Date(Date.now()+86400000)}]:[]);
  await assert.rejects(grantCustomerTrial(customerId,adminId,{planKey:"basic",durationDays:14},()=>denied.pool),(error:unknown)=>error instanceof ApiError&&error.code==="TRIAL_ALREADY_ACTIVE");
});

test("trial lifecycle processing preserves website status and trial regrant does not automatically reactivate sites",async()=>{
  const started=new Date(Date.now()-8*86400000),expires=new Date(Date.now()-86400000);
  const snapshot=Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,key==="website_limit"?4:valueType==="boolean"?key==="custom_pages":null]));
  let trialState="active",websiteStatuses:Array<"active"|"suspended">=["active","suspended"],trialConfigurationId:string|null="old-config";
  const f=poolFor(sql=>{
    if(sql.includes("SELECT acquisition_type"))return[{acquisition_type:"admin_created",subscription_state:"expired",subscription_started_at:null,subscription_expires_at:null,trial_state:trialState,trial_started_at:started,trial_expires_at:expires,trial_duration_seconds:7*86400,trial_plan_key:"basic",trial_configuration_version_id:trialConfigurationId,trial_ended_at:null,trial_expired:true,subscription_expired:false,subscription_grace_ended:false,account_active:true,editing_access_enabled:false}];
    if(sql.startsWith("UPDATE public.customer_lifecycles SET trial_state='expired'")){trialState="expired";return[{trial_started_at:started,trial_expires_at:expires,trial_duration_seconds:7*86400,trial_plan_key:"basic",trial_configuration_version_id:"old-config",trial_ended_at:expires}];}
    if(sql.includes("SELECT id FROM public.users"))return[{id:adminId}];
    if(sql.startsWith("SELECT subscription_state,trial_state"))return[{subscription_state:"expired",trial_state:trialState}];
    if(sql.startsWith("SELECT status FROM public.customer_subscriptions"))return[{status:"expired"}];
    if(sql.startsWith("SELECT trial_state,trial_started_at"))return[{trial_state:trialState,trial_started_at:started,trial_expires_at:expires,trial_duration_seconds:7*86400,trial_plan_key:"basic",trial_configuration_version_id:trialConfigurationId,trial_has_ended:trialState==="active"}];
    if(sql.includes("current_configuration_version_id AS configuration_version_id"))return[{configuration_version_id:"new-config"}];
    if(sql.startsWith("UPDATE public.customer_lifecycles SET trial_state='active'")){trialState="active";trialConfigurationId="new-config";return[{started_at:new Date(),expires_at:new Date(Date.now()+14*86400000)}];}
    if(sql.includes("SELECT plan.plan_key, plan.display_name"))return[{plan_key:"free",display_name:"Essential"}];
    if(sql.startsWith("SELECT CASE WHEN subscription.status='grace'"))return[];
    if(sql.includes("WHERE lifecycle.customer_id=$1 AND lifecycle.trial_state='active'"))return[{plan_key:"basic",display_name:"Professional",feature_snapshot:snapshot}];
    if(sql.startsWith("SELECT DISTINCT ON (feature_key)"))return[];
    return[];
  });
  const client=await f.pool.connect();
  const expired=await enforceCustomerLifecycle(customerId,client);
  assert.equal(expired.trialState,"expired");
  assert.deepEqual(websiteStatuses,["active","suspended"]);
  assert.equal(f.statements.some(sql=>sql.includes("UPDATE public.websites")),false,"trial lifecycle processing preserves both active and administratively suspended website status");
  const granted=await grantCustomerTrial(customerId,adminId,{planKey:"basic",durationDays:14},()=>f.pool);
  assert.equal(granted.trialState,"active");assert.equal(granted.configurationVersionId,"new-config");
  assert.deepEqual(websiteStatuses,["active","suspended"]);
  assert.equal(f.statements.some(sql=>sql.includes("UPDATE public.websites site SET status='active'")),false);
  const entitlements=await resolveCustomerEntitlements(customerId,client);
  assert.equal(entitlements.planKey,"basic");assert.equal(entitlements.planName,"Professional");
  assert.deepEqual(Object.fromEntries(entitlements.features.map(feature=>[feature.key,feature.value])),snapshot);
  assert.ok(f.statements.some(sql=>sql.includes("customer_trial_audit_events")));
});

test("paid expiry enters grace without suspending websites",async()=>{
  const started=new Date("2025-11-16T00:00:00Z"),expires=new Date("2026-11-16T00:00:00Z");
  const f=poolFor(sql=>sql.includes("SELECT acquisition_type")?[{acquisition_type:"self_service",subscription_state:"active",subscription_started_at:started,subscription_expires_at:expires,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:true,subscription_grace_ended:false,account_active:true,editing_access_enabled:false}]:sql.includes("SET subscription_state='grace'")?[{subscription_started_at:started,subscription_expires_at:expires}]:sql.includes("INSERT INTO public.customer_subscription_events")&&sql.includes("'grace_started'")?[{id:"grace-event"}]:sql.includes("SELECT $1,assignment.plan_key")?[{plan_key:"basic"}]:[]);
  const client=await f.pool.connect();
  const state=await enforceCustomerLifecycle(customerId,client);
  assert.equal(state.subscriptionState,"grace");
  assert.equal(state.subscriptionStartedAt,started.toISOString());
  assert.equal(state.subscriptionExpiresAt,expires.toISOString());
  assert.ok(f.statements.some(sql=>sql.includes("customer_subscription_events")));
  assert.ok(f.statements.some(sql=>sql.includes("'grace_started'")));
  assert.ok(f.parameters.some(values=>values[1]==="subscription_grace_started"&&values[5]==="subscription.grace_started"));
  assert.ok(f.parameters.some(values=>values.map(String).join(" ").includes("2026-11-23")&&values.map(String).join(" ").includes("editing and publishing are paused")));
  assert.equal(f.statements.some(sql=>sql.includes("lifecycle_suspended=true")),false);
  assert.equal(f.statements.some(sql=>sql.includes("UPDATE public.websites")),false);
  assert.equal(f.statements.some(sql=>sql.includes("'subscription_expired'")),false);
  assert.ok(!f.statements.some(sql=>/UPDATE public\.customer_plan_assignments/u.test(sql)));
});

test("scheduled downgrade applies at expiry while grace history stays linked to the paid snapshot",async()=>{
  const started=new Date("2025-11-16T00:00:00Z"),expires=new Date("2026-11-16T00:00:00Z");
  let lifecycleState="active",downgradeApplied=false,downgradeEvents=0;
  const f=poolFor(sql=>{
    if(sql.includes("SELECT acquisition_type"))return[{acquisition_type:"self_service",subscription_state:lifecycleState,subscription_started_at:started,subscription_expires_at:expires,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:lifecycleState==="active",subscription_grace_ended:false,account_active:true,editing_access_enabled:false}];
    if(sql.includes("SELECT scheduled_downgrade_plan_key")){assert.match(sql,/scheduled_downgrade_plan_key IS NOT NULL[\s\S]*scheduled_downgrade_applied_at IS NULL/u);return downgradeApplied?[]:[{plan_key:"free",effective_at:expires,started_at:started,expires_at:expires}];}
    if(sql.startsWith("UPDATE public.customer_subscriptions SET plan_key=$2")){downgradeApplied=true;return[];}
    if(sql.startsWith("UPDATE public.customer_lifecycles SET subscription_state='grace'")){lifecycleState="grace";return[{subscription_started_at:started,subscription_expires_at:expires}];}
    if(sql.includes("INSERT INTO public.customer_subscription_events")&&sql.includes("'downgraded'")){downgradeEvents++;return[];}
    if(sql.includes("INSERT INTO public.customer_subscription_events")&&sql.includes("'grace_started'"))return[{id:"grace-event"}];
    return[];
  });
  const client=await f.pool.connect();
  await enforceCustomerLifecycle(customerId,client);
  await enforceCustomerLifecycle(customerId,client);
  assert.ok(f.statements.some(sql=>sql.startsWith("UPDATE public.customer_plan_assignments SET plan_key=$2")));
  assert.ok(f.statements.some(sql=>sql.includes("scheduled_downgrade_applied_at=clock_timestamp")));
  assert.equal(f.statements.filter(sql=>sql.includes("'downgraded'")).length,1);
  assert.equal(downgradeEvents,1);
  assert.ok(f.statements.some(sql=>sql.includes("SELECT $1::uuid,period.plan_key,'grace_started'")));
  assert.ok(f.statements.some(sql=>sql.includes("SELECT $1,period.id,$2,period.plan_key")));
});

test("the exact end of paid grace records account expiry without changing website status or expiry",async()=>{
  const started=new Date("2025-11-16T00:00:00Z"),expires=new Date("2026-11-16T00:00:00Z");
  const f=poolFor(sql=>sql.includes("SELECT acquisition_type")?[{acquisition_type:"self_service",subscription_state:"grace",subscription_started_at:started,subscription_expires_at:expires,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:false,subscription_grace_ended:true,account_active:true,editing_access_enabled:false}]:sql.includes("SET subscription_state='expired'")?[{subscription_started_at:started,subscription_expires_at:expires}]:sql.includes("INSERT INTO public.customer_subscription_events")&&sql.includes("'expired'")?[{id:"expired-event"}]:sql.includes("SELECT $1,assignment.plan_key")?[{plan_key:"basic"}]:[]);
  const state=await enforceCustomerLifecycle(customerId,await f.pool.connect());
  assert.equal(state.subscriptionState,"expired");
  assert.ok(f.statements.some(sql=>sql.includes("subscription_expires_at+interval '168 hours'<=clock_timestamp()")));
  assert.ok(f.parameters.some(values=>values[1]==="subscription_expired"&&values[5]==="subscription.expired"));
  assert.ok(f.parameters.some(values=>values.map(String).join(" ").includes("2026-11-23")&&values.map(String).join(" ").includes("Renew your plan")));
  assert.equal(f.statements.some(sql=>sql.includes("UPDATE public.websites")),false,"account expiry must preserve active and administratively suspended websites and their expiry values");
  assert.ok(!f.statements.some(sql=>customerDataDeletion.test(sql)),"subscription expiry must preserve customer website data and lifecycle history");
});

test("account suspension does not pause the subscription clock",async()=>{
  const started=new Date("2025-11-16T00:00:00Z"),expires=new Date("2026-11-16T00:00:00Z");
  const f=poolFor(sql=>sql.includes("SELECT acquisition_type")?[{acquisition_type:"self_service",subscription_state:"active",subscription_started_at:started,subscription_expires_at:expires,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:true,subscription_grace_ended:false,account_active:false,editing_access_enabled:false}]:sql.includes("SET subscription_state='grace'")?[{subscription_started_at:started,subscription_expires_at:expires}]:sql.includes("SELECT $1,assignment.plan_key")?[{plan_key:"basic"}]:[]);
  const state=await enforceCustomerLifecycle(customerId,await f.pool.connect());
  assert.equal(state.accountActive,false);
  assert.equal(state.subscriptionState,"grace");
  assert.ok(f.statements.some(sql=>sql.includes("SET subscription_state='grace'")));
});

test("lifecycle expiry rolls back all writes when canonical projection fails",async()=>{
  const started=new Date("2025-11-16T00:00:00Z"),expires=new Date("2026-11-16T00:00:00Z");
  const f=poolFor((sql)=>{
    if(sql.includes("SELECT acquisition_type"))return[{acquisition_type:"self_service",subscription_state:"active",subscription_started_at:started,subscription_expires_at:expires,trial_state:"none",trial_started_at:null,trial_expires_at:null,trial_expired:false,subscription_expired:true,subscription_grace_ended:false,account_active:true,editing_access_enabled:false}];
    if(sql.includes("UPDATE public.customer_lifecycles SET subscription_state='grace'"))return[{subscription_started_at:started,subscription_expires_at:expires}];
    if(sql.includes("INSERT INTO public.customer_subscription_events"))return[{id:"expiry-event"}];
    return[];
  });
  const original=f.pool.connect.bind(f.pool);
  f.pool.connect=async()=>{
    const client=await original();
    const query=client.query.bind(client);
    client.query=async(sql,values)=>{
      if(sql.includes("UPDATE public.customer_subscriptions SET status='grace'"))throw new Error("injected canonical write failure");
      return query(sql,values);
    };
    return client;
  };
  await assert.rejects(withTransaction(tx=>enforceCustomerLifecycle(customerId,tx),()=>f.pool),/injected canonical write failure/u);
  assert.ok(f.statements.includes("BEGIN"));
  assert.ok(f.statements.includes("ROLLBACK"));
  assert.equal(f.statements.includes("COMMIT"),false);
});
