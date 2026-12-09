import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { createIsolatedPostgresTestPool } from "../auth/postgresTestTarget.js";
import { loadMigrationFiles, getMigrationStatuses, type MigrationClient } from "../../../../database/scripts/migrationRunner.js";

const target = { host:"127.0.0.1",port:"55432",database:"habesha_sites_cash_idempotency_test_20261124",user:"habesha_migration_test",targetClass:"test" } as const;

function guardedConnectionString() {
  const expected:Record<string,string>={PGHOST:target.host,PGPORT:target.port,PGDATABASE:target.database,PGUSER:target.user,DATABASE_TARGET_CLASS:target.targetClass};
  for(const [name,value] of Object.entries(expected)) if(process.env[name]!==value) throw new Error(`Subscription-control PostgreSQL test refused: ${name} does not match the exact authorized target.`);
  const password=process.env.PGPASSWORD;
  if(!password) throw new Error("Subscription-control PostgreSQL test refused: PGPASSWORD is unavailable in the test process.");
  const url=new URL(`postgresql://${encodeURIComponent(target.user)}@${target.host}:${target.port}/${target.database}`);
  url.password=password;
  process.env.DATABASE_URL=url.toString();
  process.env.DATABASE_TARGET_CLASS=target.targetClass;
  return url.toString();
}

function asServicePool(pool:Pool):()=>Pick<ManagedDatabasePool,"connect"> { return ()=>pool as unknown as ManagedDatabasePool; }

function wrapClient(client:PoolClient,afterQuery?:(sql:string,result:QueryResult<QueryResultRow>)=>Promise<void>):DatabaseClient {
  return {async query<Row extends QueryResultRow=QueryResultRow>(sql:string,values?:unknown[]){const result=await client.query<Row>(sql,values as never);await afterQuery?.(sql,result as QueryResult<QueryResultRow>);return result;},release(error?:Error|boolean){client.release(error);}};
}

type Fixture={customerId:string;key:string;expiresAt:string;periodId:string;planKey:string};
type CashInput={idempotencyKey:string;customerId:string;planKey:string;priceId:string;amount:number;currency:string;note:string;reference:string};

test("Batch 3 subscription controls against isolated PostgreSQL",async(t)=>{
  const connectionString=guardedConnectionString();
  const guarded=createIsolatedPostgresTestPool(connectionString,process.env.DATABASE_TARGET_CLASS,config=>new Pool({...config,max:10,connectionTimeoutMillis:5000}));
  if(!guarded)throw new Error("Subscription-control PostgreSQL test refused: exact-target authorization guard rejected the connection configuration.");
  const pool=guarded as Pool;
  const syntheticUsers:string[]=[];
  let adminId:string|undefined;
  let basic:{id:string;amount:string;currency:string}|undefined;
  let premium:{id:string;amount:string;currency:string}|undefined;
  let service:typeof import("./paymentService.js")|undefined;
  let controls:typeof import("./subscriptionControlsService.js")|undefined;
  let lifecycle:typeof import("../customers/customerLifecycleService.js")|undefined;
  let entitlements:typeof import("../entitlements/entitlementService.js")|undefined;
  let primaryFailure:unknown;

  const scenario=async(name:string,body:(context:TestContext)=>Promise<void>)=>t.test(name,async(context)=>{try{await body(context);}catch(error){if(primaryFailure===undefined)primaryFailure=error;throw error;}});
  const createFixture=async(prefix:string):Promise<Fixture>=>{
    const customerId=randomUUID(),key=randomUUID(),suffix=randomUUID().replaceAll("-","");
    syntheticUsers.push(customerId);
    await pool.query(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
      VALUES($1,$2,'synthetic-test-hash',$3,'client',true)`,[customerId,`${prefix}-${suffix}@example.test`,`Batch 3 ${prefix}`]);
    await pool.query("UPDATE public.customer_plan_assignments SET plan_key='free' WHERE user_id=$1",[customerId]);
    const input:CashInput={idempotencyKey:key,customerId,planKey:"basic",priceId:basic!.id,amount:Number(basic!.amount),currency:basic!.currency.trim(),note:`Synthetic Batch 3 fixture ${prefix}`,reference:`${prefix}-${suffix}`};
    await service!.recordAdminCashPayment(input,adminId!,asServicePool(pool));
    const current=await pool.query<{subscription_expires_at:Date|string;current_period_id:string;plan_key:string}>(`SELECT lifecycle.subscription_expires_at,subscription.current_period_id,subscription.plan_key
      FROM public.customer_lifecycles lifecycle JOIN public.customer_subscriptions subscription USING(customer_id) WHERE lifecycle.customer_id=$1`,[customerId]);
    assert.ok(current.rows[0]?.subscription_expires_at&&current.rows[0].current_period_id,"fixture activation created the canonical subscription period");
    return {customerId,key,expiresAt:new Date(current.rows[0]!.subscription_expires_at).toISOString(),periodId:current.rows[0]!.current_period_id,planKey:current.rows[0]!.plan_key};
  };
  const state=async(customerId:string)=>{
    const result=await pool.query<Record<string,unknown>>(`SELECT lifecycle.subscription_state,lifecycle.subscription_expires_at,
      subscription.plan_key,subscription.status,subscription.cancel_at_period_end,subscription.cancellation_requested_at,
      subscription.scheduled_downgrade_plan_key,subscription.scheduled_downgrade_effective_at,subscription.scheduled_downgrade_applied_at,
      subscription.renewal_billing_period,subscription.current_period_id,period.billing_period AS current_period_billing_period
      FROM public.customer_lifecycles lifecycle JOIN public.customer_subscriptions subscription USING(customer_id)
      LEFT JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id AND period.subscription_id=subscription.id
      WHERE lifecycle.customer_id=$1`,[customerId]);
    assert.ok(result.rows[0],"synthetic canonical state exists"); return result.rows[0]!;
  };
  const recordCash=async(customerId:string,planKey:string,price:{id:string;amount:string;currency:string},note:string)=>service!.recordAdminCashPayment({idempotencyKey:randomUUID(),customerId,planKey,priceId:price.id,amount:Number(price.amount),currency:price.currency.trim(),note,reference:`batch3-${randomUUID()}`},adminId!,asServicePool(pool));

  try {
    // Identity and migration history are checked read-only before any synthetic fixture writes.
    const identity=await pool.query<{database:string;user:string;address:string;port:number;version:string}>("SELECT current_database() database,current_user user,inet_server_addr()::text address,inet_server_port() port,version()");
    assert.equal(identity.rows[0]?.database,target.database); assert.equal(identity.rows[0]?.user,target.user);
    assert.ok(identity.rows[0]?.address===target.host||identity.rows[0]?.address===`${target.host}/32`); assert.equal(identity.rows[0]?.port,Number(target.port));
    assert.match(identity.rows[0]?.version??"",/^PostgreSQL 17\.6\b/u);
    const migrations=await loadMigrationFiles(resolve(dirname(fileURLToPath(import.meta.url)),"../../../../database/migrations"));
    const migrationClient=await pool.connect();
    try {
      await migrationClient.query("BEGIN READ ONLY");
      const statuses=await getMigrationStatuses(migrationClient as unknown as MigrationClient,migrations);
      assert.equal(statuses.find(item=>item.version==="0047")?.status,"applied","migration 0047 is applied with its current checksum");
      assert.equal(statuses.find(item=>item.version==="0048")?.status,"applied","migration 0048 is applied with its current checksum");
      assert.equal(statuses.find(item=>item.version==="0056")?.status,"applied","migration 0056 is applied with its current checksum");
      assert.ok(statuses.filter(item=>item.version<="0056").every(item=>item.status==="applied"),"all local migrations through 0056 are applied and checksums match");
      await migrationClient.query("COMMIT");
    } catch(error) { await migrationClient.query("ROLLBACK").catch(()=>undefined); throw error; }
    finally { migrationClient.release(); }

    service=await import("./paymentService.js");
    controls=await import("./subscriptionControlsService.js");
    lifecycle=await import("../customers/customerLifecycleService.js");
    entitlements=await import("../entitlements/entitlementService.js");
    const catalog=await pool.query<{id:string;amount:string;currency:string;plan_key:string}>(`SELECT price.id,price.amount::text,price.currency::text,price.plan_key
      FROM public.customer_plan_prices price JOIN public.customer_plans plan USING(plan_key)
      JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable
      WHERE price.plan_key IN ('basic','premium') AND price.is_active AND plan.is_active AND plan.is_public
      ORDER BY price.plan_key,price.created_at,price.id`);
    basic=catalog.rows.find(item=>item.plan_key==="basic"); premium=catalog.rows.find(item=>item.plan_key==="premium");
    assert.ok(basic,"active purchasable Basic price exists"); assert.ok(premium,"active purchasable Premium manual price exists");
    adminId=randomUUID(); syntheticUsers.push(adminId);
    const adminSuffix=randomUUID().replaceAll("-","");
    await pool.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'synthetic-test-hash','Batch 3 Synthetic Admin','admin',true)",[adminId,`batch3-admin-${adminSuffix}@example.test`]);

    await scenario("1. cancellation preserves active access and the current paid expiry",async()=>{
      const fixture=await createFixture("cancel"); const before=await state(fixture.customerId);
      const accessBefore=await entitlements!.getCustomerEntitlements(fixture.customerId,asServicePool(pool));
      const result=await controls!.cancelCustomerSubscription(fixture.customerId,asServicePool(pool)); const after=await state(fixture.customerId);
      const accessAfter=await entitlements!.getCustomerEntitlements(fixture.customerId,asServicePool(pool));
      assert.equal(result.updated,true); assert.equal(after.cancel_at_period_end,true); assert.equal(after.subscription_state,"active");
      assert.equal(new Date(after.subscription_expires_at as Date|string).toISOString(),fixture.expiresAt);
      assert.equal(after.current_period_id,fixture.periodId);
      assert.equal(accessAfter.planKey,accessBefore.planKey); assert.deepEqual(accessAfter.features,accessBefore.features);
    });

    await scenario("2. reactivation clears cancellation and leaves scheduled downgrade intact",async()=>{
      const fixture=await createFixture("reactivate");
      await controls!.scheduleCustomerDowngrade(fixture.customerId,"free",asServicePool(pool));
      await controls!.cancelCustomerSubscription(fixture.customerId,asServicePool(pool));
      await controls!.reactivateCustomerSubscription(fixture.customerId,asServicePool(pool));
      const after=await state(fixture.customerId); assert.equal(after.cancel_at_period_end,false);
      assert.equal(after.cancellation_requested_at,null); assert.equal(after.scheduled_downgrade_plan_key,"free");
      assert.equal(new Date(after.subscription_expires_at as Date|string).toISOString(),fixture.expiresAt);
    });

    await scenario("3. cancelling a scheduled downgrade does not change cancellation state",async()=>{
      const fixture=await createFixture("cancel-downgrade");
      await controls!.cancelCustomerSubscription(fixture.customerId,asServicePool(pool));
      await controls!.scheduleCustomerDowngrade(fixture.customerId,"free",asServicePool(pool));
      await controls!.cancelCustomerScheduledDowngrade(fixture.customerId,asServicePool(pool));
      const after=await state(fixture.customerId); assert.equal(after.cancel_at_period_end,true);
      assert.equal(after.scheduled_downgrade_plan_key,null); assert.equal(after.scheduled_downgrade_effective_at,null);
      assert.equal(new Date(after.subscription_expires_at as Date|string).toISOString(),fixture.expiresAt);
    });

    await scenario("4. renewal before expiry extends from the original expiry",async()=>{
      const fixture=await createFixture("renew-before"); const before=await state(fixture.customerId);
      const result=await recordCash(fixture.customerId,"basic",basic!,"Synthetic renewal before expiry");
      const period=await pool.query<{started_at:Date|string;ends_at:Date|string;id:string}>("SELECT id,started_at,ends_at FROM public.customer_subscription_periods WHERE cash_payment_id=$1",[result.paymentId]);
      assert.equal(new Date(period.rows[0]!.started_at).toISOString(),fixture.expiresAt);
      assert.ok(new Date(period.rows[0]!.ends_at)>new Date(fixture.expiresAt));
      assert.equal((await state(fixture.customerId)).subscription_state,"active");
      assert.notEqual(before.current_period_id,period.rows[0]!.id);
    });

    await scenario("5. renewal during grace extends from the original expiry",async()=>{
      const fixture=await createFixture("renew-grace");
      await pool.query("UPDATE public.customer_lifecycles SET subscription_started_at=clock_timestamp()-interval '1 year'-interval '2 days',subscription_expires_at=clock_timestamp()-interval '2 days' WHERE customer_id=$1",[fixture.customerId]);
      const graceClient=await pool.connect(); try { await lifecycle!.enforceCustomerLifecycle(fixture.customerId,graceClient); } finally { graceClient.release(); }
      const expiredAt=await pool.query<{subscription_expires_at:Date|string;subscription_state:string}>("SELECT subscription_expires_at,subscription_state FROM public.customer_lifecycles WHERE customer_id=$1",[fixture.customerId]);
      assert.equal(expiredAt.rows[0]?.subscription_state,"grace");
      const result=await recordCash(fixture.customerId,"basic",basic!,"Synthetic renewal during grace");
      const period=await pool.query<{started_at:Date|string;ends_at:Date|string}>("SELECT started_at,ends_at FROM public.customer_subscription_periods WHERE cash_payment_id=$1",[result.paymentId]);
      assert.equal(new Date(period.rows[0]!.started_at).toISOString(),new Date(expiredAt.rows[0]!.subscription_expires_at).toISOString());
      assert.ok(new Date(period.rows[0]!.ends_at)>new Date(period.rows[0]!.started_at));
    });

    await scenario("6. renewal after grace starts its period at payment approval time",async()=>{
      const fixture=await createFixture("renew-after-grace");
      await pool.query("UPDATE public.customer_lifecycles SET subscription_started_at=clock_timestamp()-interval '1 year'-interval '8 days',subscription_expires_at=clock_timestamp()-interval '8 days' WHERE customer_id=$1",[fixture.customerId]);
      const client=await pool.connect(); try { await lifecycle!.enforceCustomerLifecycle(fixture.customerId,client); } finally { client.release(); }
      assert.equal((await state(fixture.customerId)).subscription_state,"expired");
      const beforeApproval=await pool.query<{at:Date|string}>("SELECT clock_timestamp() at");
      const result=await recordCash(fixture.customerId,"basic",basic!,"Synthetic renewal after grace");
      const afterApproval=await pool.query<{at:Date|string}>("SELECT clock_timestamp() at");
      const period=await pool.query<{started_at:Date|string;ends_at:Date|string}>(`SELECT period.started_at,period.ends_at FROM public.customer_subscription_periods period WHERE period.cash_payment_id=$1`,[result.paymentId]);
      assert.ok(new Date(period.rows[0]!.started_at)>=new Date(beforeApproval.rows[0]!.at));
      assert.ok(new Date(period.rows[0]!.started_at)<=new Date(afterApproval.rows[0]!.at));
      assert.ok(new Date(period.rows[0]!.ends_at)>new Date(period.rows[0]!.started_at));
    });

    await scenario("7. paid upgrade changes plan, snapshots Premium, and preserves finite expiry",async()=>{
      const fixture=await createFixture("upgrade");
      const result=await recordCash(fixture.customerId,"premium",premium!,"Synthetic immediate upgrade");
      const after=await state(fixture.customerId);
      const period=await pool.query<{plan_key:string;billing_period:string;started_at:Date|string;ends_at:Date|string;configuration_version_id:string;price_version_id:string}>("SELECT plan_key,billing_period,started_at,ends_at,configuration_version_id,price_version_id FROM public.customer_subscription_periods WHERE cash_payment_id=$1",[result.paymentId]);
      assert.equal(after.plan_key,"premium"); assert.equal(new Date(after.subscription_expires_at as Date|string).toISOString(),fixture.expiresAt);
      assert.equal(period.rows[0]?.plan_key,"premium"); assert.equal(period.rows[0]?.billing_period,"manual");
      assert.ok(period.rows[0]?.configuration_version_id); assert.ok(period.rows[0]?.price_version_id);
      assert.ok(new Date(period.rows[0]!.started_at)<new Date(fixture.expiresAt)); assert.equal(new Date(period.rows[0]!.ends_at).toISOString(),fixture.expiresAt);
    });

    await scenario("8. scheduled downgrade stays pending before expiry and applies at the expiry boundary",async()=>{
      const fixture=await createFixture("downgrade-boundary");
      await controls!.scheduleCustomerDowngrade(fixture.customerId,"free",asServicePool(pool));
      const client=await pool.connect(); try { await lifecycle!.enforceCustomerLifecycle(fixture.customerId,client); } finally { client.release(); }
      assert.equal((await state(fixture.customerId)).plan_key,"basic");
      const boundary=await pool.query<{expires_at:Date|string}>("UPDATE public.customer_lifecycles SET subscription_started_at=clock_timestamp()-interval '1 year'-interval '1 millisecond',subscription_expires_at=clock_timestamp()-interval '1 millisecond' WHERE customer_id=$1 RETURNING subscription_expires_at expires_at",[fixture.customerId]);
      await pool.query("UPDATE public.customer_subscriptions SET scheduled_downgrade_effective_at=$2 WHERE customer_id=$1",[fixture.customerId,boundary.rows[0]!.expires_at]);
      const boundaryClient=await pool.connect(); try { await lifecycle!.enforceCustomerLifecycle(fixture.customerId,boundaryClient); } finally { boundaryClient.release(); }
      const after=await state(fixture.customerId); assert.equal(after.plan_key,"free"); assert.equal(after.subscription_state,"grace");
      assert.ok(after.scheduled_downgrade_applied_at); assert.equal(new Date(after.scheduled_downgrade_effective_at as Date|string).getTime(),new Date(boundary.rows[0]!.expires_at).getTime());
    });

    await scenario("9. downgrade configuration governs entitlements during grace",async()=>{
      const fixture=await createFixture("downgrade-entitlements");
      await controls!.scheduleCustomerDowngrade(fixture.customerId,"free",asServicePool(pool));
      const boundary=await pool.query<{expires_at:Date|string}>("UPDATE public.customer_lifecycles SET subscription_started_at=clock_timestamp()-interval '1 year'-interval '2 days',subscription_expires_at=clock_timestamp()-interval '2 days' WHERE customer_id=$1 RETURNING subscription_expires_at expires_at",[fixture.customerId]);
      await pool.query("UPDATE public.customer_subscriptions SET scheduled_downgrade_effective_at=$2 WHERE customer_id=$1",[fixture.customerId,boundary.rows[0]!.expires_at]);
      const client=await pool.connect(); try { await lifecycle!.enforceCustomerLifecycle(fixture.customerId,client); } finally { client.release(); }
      const assigned=await pool.query<{plan_key:string}>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1",[fixture.customerId]);
      const resolved=await entitlements!.getCustomerEntitlements(fixture.customerId,asServicePool(pool));
      assert.equal(assigned.rows[0]?.plan_key,"free"); assert.equal(resolved.planKey,"free"); assert.equal(resolved.planName,"Essential");
      assert.equal((await state(fixture.customerId)).subscription_state,"grace");
    });

    await scenario("10. immediate billing preference switch preserves period snapshot, expiry, cancellation and downgrade",async(context)=>{
      const fixture=await createFixture("billing-switch");
      await controls!.cancelCustomerSubscription(fixture.customerId,asServicePool(pool));
      await controls!.scheduleCustomerDowngrade(fixture.customerId,"free",asServicePool(pool));
      const options=await pool.query<{billing_period:string}>(`SELECT DISTINCT price.billing_period FROM public.customer_plan_prices price
        JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable
        WHERE price.plan_key='basic' AND price.is_active AND price.billing_period IN ('monthly','annual','yearly') AND price.billing_period<>'annual'`);
      const before=await state(fixture.customerId);
      if(options.rows[0]){
        const result=await controls!.changeCustomerBillingPeriod(fixture.customerId,options.rows[0].billing_period,asServicePool(pool));
        assert.equal(result.billingPeriod,options.rows[0].billing_period==="annual"?"yearly":options.rows[0].billing_period);
      }else{
        await assert.rejects(controls!.changeCustomerBillingPeriod(fixture.customerId,"monthly",asServicePool(pool)),(error:unknown)=>Boolean(error&&typeof error==="object"&&"code" in error&&(error as {code:string}).code==="BILLING_PERIOD_UNAVAILABLE"));
        context.diagnostic("No alternate purchasable billing period exists in the current catalog; verified unavailable response leaves schedules untouched.");
      }
      const after=await state(fixture.customerId); assert.equal(after.cancel_at_period_end,true);
      assert.equal(after.scheduled_downgrade_plan_key,"free");
      if(options.rows[0])assert.equal(after.renewal_billing_period,options.rows[0].billing_period==="yearly"?"annual":options.rows[0].billing_period);
      assert.equal(after.current_period_id,before.current_period_id);
      assert.equal(after.current_period_billing_period,before.current_period_billing_period);
      assert.equal(new Date(after.subscription_expires_at as Date|string).toISOString(),fixture.expiresAt);
    });

    await scenario("11. duplicate cancellation requests contend on independent PostgreSQL backends and commit one event",async()=>{
      const fixture=await createFixture("concurrent-cancel");
      let lockedFirst!:()=>void,releaseFirst!:()=>void;
      const firstHasLock=new Promise<void>(resolve=>{lockedFirst=resolve;}); const firstCanContinue=new Promise<void>(resolve=>{releaseFirst=resolve;});
      let firstPid:number|undefined,secondPid:number|undefined;
      let blocking:{wait_event_type:string;blockers:number[]}|undefined;
      const gatedPool=(isFirst:boolean):()=>Pick<ManagedDatabasePool,"connect">=>()=>({async connect(){
        const client=await pool.connect(); const pid=await client.query<{pid:number}>("SELECT pg_backend_pid() pid");
        if(isFirst)firstPid=pid.rows[0]!.pid; else secondPid=pid.rows[0]!.pid;
        return wrapClient(client,async(sql)=>{if(isFirst&&sql.includes("FOR UPDATE OF lifecycle,subscription")){lockedFirst();await firstCanContinue;}});
      }});
      let first:Promise<unknown>|undefined,second:Promise<unknown>|undefined;
      try{
        first=controls!.cancelCustomerSubscription(fixture.customerId,gatedPool(true));
        let timer:ReturnType<typeof setTimeout>|undefined;
        await Promise.race([firstHasLock,first.then(()=>{throw new Error("first operation completed before holding the subscription lock");}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("timed out waiting for first backend lock")),20000);})]).finally(()=>{if(timer)clearTimeout(timer);});
        second=controls!.cancelCustomerSubscription(fixture.customerId,gatedPool(false));
        const deadline=Date.now()+20000;
        while(Date.now()<deadline&&!blocking){
          if(secondPid!==undefined){const wait=await pool.query<{wait_event_type:string;blockers:number[]}>("SELECT wait_event_type,pg_blocking_pids(pid)::int[] blockers FROM pg_stat_activity WHERE pid=$1",[secondPid]);
            if(wait.rows[0]?.wait_event_type==="Lock"&&wait.rows[0].blockers.includes(firstPid!))blocking=wait.rows[0];}
          if(!blocking)await new Promise(resolve=>setTimeout(resolve,50));
        }
        assert.ok(firstPid&&secondPid&&firstPid!==secondPid,"requests used separate backend PIDs");
        assert.ok(blocking,"second backend was observed blocked by the first PostgreSQL backend");
      }finally{releaseFirst();}
      await Promise.all([first!,second!]);
      const count=await pool.query<{total:number}>("SELECT count(*)::int total FROM public.customer_subscription_events WHERE customer_id=$1 AND event_type='cancellation_scheduled'",[fixture.customerId]);
      assert.equal(count.rows[0]?.total,1); assert.equal((await state(fixture.customerId)).cancel_at_period_end,true);
      console.log("batch3 concurrency evidence",JSON.stringify({customerId:fixture.customerId,firstBackendPid:firstPid,secondBackendPid:secondPid,waitEvent:blocking?.wait_event_type,blockingBackendPid:firstPid,cancellationEvents:count.rows[0]?.total}));
    });

    await scenario("12. injected failure rolls back cancellation state and audit event",async()=>{
      const fixture=await createFixture("rollback"); let injected=false;
      const failingPool=()=>({async connect(){const client=await pool.connect();return wrapClient(client,async(sql)=>{if(!injected&&sql.includes("cancel_at_period_end=true")){injected=true;throw new Error("synthetic failure after cancellation state update");}});}});
      await assert.rejects(controls!.cancelCustomerSubscription(fixture.customerId,failingPool),/synthetic failure after cancellation state update/u);
      assert.equal(injected,true); const after=await state(fixture.customerId); assert.equal(after.cancel_at_period_end,false); assert.equal(after.cancellation_requested_at,null);
      const events=await pool.query<{total:number}>("SELECT count(*)::int total FROM public.customer_subscription_events WHERE customer_id=$1 AND event_type='cancellation_scheduled'",[fixture.customerId]);
      assert.equal(events.rows[0]?.total,0);
    });
  }catch(error){primaryFailure=error;throw error;}
  finally{
    let cleanupFailure:unknown;
    try{
      if(syntheticUsers.length){
        const inventory=await pool.query<Record<string,unknown>>(`SELECT
          (SELECT count(*)::int FROM public.users WHERE id=ANY($1::uuid[])) synthetic_users,
          (SELECT count(*)::int FROM public.customer_plan_change_requests WHERE customer_id=ANY($2::uuid[])) plan_change_requests,
          (SELECT count(*)::int FROM public.admin_cash_payments WHERE customer_id=ANY($2::uuid[])) cash_payments,
          (SELECT count(*)::int FROM public.customer_plan_price_versions version JOIN public.admin_cash_payments cash ON cash.id=version.source_cash_payment_id WHERE cash.customer_id=ANY($2::uuid[])) price_snapshots,
          (SELECT count(*)::int FROM public.customer_subscription_periods WHERE customer_id=ANY($2::uuid[])) subscription_periods,
          (SELECT count(*)::int FROM public.admin_cash_payment_audit_events audit JOIN public.admin_cash_payments cash ON cash.id=audit.payment_id WHERE cash.customer_id=ANY($2::uuid[])) cash_audit_events,
          (SELECT count(*)::int FROM public.customer_plan_assignment_events WHERE customer_id=ANY($2::uuid[])) assignment_events,
          (SELECT count(*)::int FROM public.customer_subscription_events WHERE customer_id=ANY($2::uuid[])) subscription_events,
          (SELECT count(*)::int FROM public.customer_subscription_event_period_links link JOIN public.customer_subscription_events event ON event.id=link.event_id WHERE event.customer_id=ANY($2::uuid[])) event_period_links,
          (SELECT count(*)::int FROM public.customer_notifications WHERE user_id=ANY($2::uuid[])) notifications,
          (SELECT count(*)::int FROM public.customer_subscriptions WHERE customer_id=ANY($2::uuid[])) customer_subscriptions,
          (SELECT count(*)::int FROM public.customer_plan_assignments WHERE user_id=ANY($2::uuid[])) customer_plan_assignments,
          (SELECT count(*)::int FROM public.customer_lifecycles WHERE customer_id=ANY($2::uuid[])) customer_lifecycles`,[syntheticUsers,syntheticUsers.filter(id=>id!==adminId)]);
        console.log("batch3 synthetic records retained; no test data or existing synthetic records were deleted",JSON.stringify({userIds:syntheticUsers,...inventory.rows[0]}));
      }
    }catch(error){cleanupFailure=error;}
    try{await pool.end();}catch(error){cleanupFailure??=error;}
    if(cleanupFailure){if(primaryFailure!==undefined)console.error("Batch 3 inventory or pool cleanup also failed; original test failure is preserved.");else throw cleanupFailure;}
  }
});
