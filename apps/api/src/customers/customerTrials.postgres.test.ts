import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { createIsolatedPostgresTestPool } from "../auth/postgresTestTarget.js";
import { getMigrationStatuses, loadMigrationFiles, type MigrationClient } from "../../../../database/scripts/migrationRunner.js";

const target={host:"127.0.0.1",port:"55432",database:"habesha_sites_cash_idempotency_test_20261124",user:"habesha_migration_test",targetClass:"test"} as const;
function connectOnlyToAuthorizedDatabase(){
  for(const [name,value] of Object.entries({PGHOST:target.host,PGPORT:target.port,PGDATABASE:target.database,PGUSER:target.user,DATABASE_TARGET_CLASS:target.targetClass})){
    if(!process.env[name])throw new Error(`Trial PostgreSQL test refused: ${name} is missing from the test process.`);
    if(process.env[name]!==value)throw new Error(`Trial PostgreSQL test refused: ${name} does not match the exact authorized target.`);
  }
  const password=process.env.PGPASSWORD;if(!password)throw new Error("Trial PostgreSQL test refused: PGPASSWORD is unavailable in the test process.");
  const url=new URL(`postgresql://${encodeURIComponent(target.user)}@${target.host}:${target.port}/${target.database}`);url.password=password;
  process.env.DATABASE_URL=url.toString();
  return url.toString();
}
function servicePool(pool:Pool):()=>Pick<ManagedDatabasePool,"connect">{return()=>pool as unknown as ManagedDatabasePool;}
function serviceClient(client:PoolClient):DatabaseClient{return{async query<Row extends QueryResultRow=QueryResultRow>(sql:string,values?:unknown[]){return client.query<Row>(sql,values as never);},release(error?:Error|boolean){client.release(error);}};}

test("configurable account trials use isolated PostgreSQL and production services",async(t:TestContext)=>{
  const guarded=createIsolatedPostgresTestPool(connectOnlyToAuthorizedDatabase(),process.env.DATABASE_TARGET_CLASS,config=>new Pool({...config,max:10,connectionTimeoutMillis:5000}));
  if(!guarded)throw new Error("Trial PostgreSQL test refused: exact-target authorization guard rejected the connection configuration.");
  const pool=guarded as Pool;
  const syntheticUsers:string[]=[];
  let adminId="";
  let cashService:typeof import("../subscriptions/paymentService.js")|undefined;
  let lifecycle:typeof import("./customerLifecycleService.js")|undefined;
  let entitlements:typeof import("../entitlements/entitlementService.js")|undefined;
  let basicPrice:{id:string;amount:string;currency:string}|undefined;
  let primaryFailure:unknown;
  const scenario=(name:string,body:(context:TestContext)=>Promise<void>)=>t.test(name,async context=>{try{await body(context);}catch(error){if(primaryFailure===undefined)primaryFailure=error;throw error;}});
  const customer=async(label:string)=>{
    const id=randomUUID();syntheticUsers.push(id);const suffix=randomUUID().replaceAll("-","");
    await pool.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'synthetic-trial-test-hash',$3,'client',true)",[id,`trial-${label}-${suffix}@example.test`,`Synthetic trial ${label}`]);
    await pool.query("UPDATE public.customer_plan_assignments SET plan_key='free',assigned_at=clock_timestamp(),updated_at=clock_timestamp() WHERE user_id=$1",[id]);
    return id;
  };
  const grant=(id:string,durationDays:number,planKey:"free"|"basic"|"premium"="basic",reason?:string)=>lifecycle!.grantCustomerTrial(id,adminId,{planKey,durationDays,...(reason?{reason}:{})},servicePool(pool));
  try{
    const identity=await pool.query<{database:string;user:string;address:string;port:number;version:string}>("SELECT current_database() database,current_user user,inet_server_addr()::text address,inet_server_port() port,version()");
    assert.equal(identity.rows[0]?.database,target.database);assert.equal(identity.rows[0]?.user,target.user);
    assert.ok(identity.rows[0]?.address===target.host||identity.rows[0]?.address===`${target.host}/32`);assert.equal(identity.rows[0]?.port,Number(target.port));assert.match(identity.rows[0]?.version??"",/^PostgreSQL 17\.6\b/u);
    const files=await loadMigrationFiles(resolve(dirname(fileURLToPath(import.meta.url)),"../../../../database/migrations"));
    const migrationClient=await pool.connect();try{await migrationClient.query("BEGIN READ ONLY");const statuses=await getMigrationStatuses(migrationClient as unknown as MigrationClient,files);assert.equal(statuses.find(row=>row.version==="0049")?.status,"applied","migration 0049 must be applied with its current checksum before trial fixtures are written");assert.ok(statuses.filter(row=>row.version<="0049").every(row=>row.status==="applied"),"migrations through 0049 are applied and checksums match");await migrationClient.query("COMMIT");}catch(error){await migrationClient.query("ROLLBACK").catch(()=>undefined);throw error;}finally{migrationClient.release();}
    lifecycle=await import("./customerLifecycleService.js");entitlements=await import("../entitlements/entitlementService.js");cashService=await import("../subscriptions/paymentService.js");
    const plan=await pool.query<{id:string;amount:string;currency:string}>(`SELECT price.id,price.amount::text,price.currency::text FROM public.customer_plan_prices price
      JOIN public.customer_plans p USING(plan_key) JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable
      WHERE price.plan_key='basic' AND price.is_active AND p.is_active AND p.is_public ORDER BY price.created_at,price.id LIMIT 1`);
    basicPrice=plan.rows[0];assert.ok(basicPrice,"active Basic price exists for paid-conversion verification");
    adminId=randomUUID();syntheticUsers.push(adminId);await pool.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'synthetic-trial-test-hash','Synthetic Trial Admin','admin',true)",[adminId,`trial-admin-${randomUUID().replaceAll("-","")}@example.test`]);

    for(const days of [7,14,30,5])await scenario(`${days===5?"custom":days+"-day"} trial records exact start, duration, plan and configuration`,async()=>{
      const id=await customer(`duration-${days}`);const before=await pool.query<{count:string}>("SELECT count(*)::text count FROM public.customer_trial_audit_events WHERE customer_id=$1",[id]);
      const result=await grant(id,days,days===14?"free":"basic");
      assert.equal(Date.parse(result.expiresAt)-Date.parse(result.startedAt),days*86400000);assert.equal(result.durationDays,days);assert.equal(result.planKey,days===14?"free":"basic");
      const saved=await pool.query<{trial_state:string;trial_started_at:Date;trial_expires_at:Date;trial_duration_seconds:number;trial_plan_key:string;trial_configuration_version_id:string}>("SELECT trial_state,trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id FROM public.customer_lifecycles WHERE customer_id=$1",[id]);
      assert.equal(saved.rows[0]?.trial_state,"active");assert.equal(saved.rows[0]?.trial_duration_seconds,days*86400);assert.equal(saved.rows[0]?.trial_plan_key,result.planKey);assert.ok(saved.rows[0]?.trial_configuration_version_id);assert.equal(saved.rows[0]?.trial_expires_at.toISOString(),result.expiresAt);
      const history=await pool.query<{count:string}>("SELECT count(*)::text count FROM public.customer_trial_audit_events WHERE customer_id=$1",[id]);assert.equal(Number(history.rows[0]?.count),Number(before.rows[0]?.count)+1);
      const audit=await pool.query<{admin_user_id:string;action:string;trial_duration_seconds:number;trial_plan_key:string;trial_configuration_version_id:string;trial_started_at:Date;trial_expires_at:Date}>("SELECT admin_user_id,action,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_started_at,trial_expires_at FROM public.customer_trial_audit_events WHERE customer_id=$1 AND action='granted'",[id]);
      assert.equal(audit.rows[0]?.admin_user_id,adminId);assert.equal(audit.rows[0]?.action,"granted");assert.equal(audit.rows[0]?.trial_duration_seconds,days*86400);assert.equal(audit.rows[0]?.trial_plan_key,result.planKey);assert.ok(audit.rows[0]?.trial_configuration_version_id);assert.equal(audit.rows[0]?.trial_expires_at.toISOString(),result.expiresAt);
      const resolved=await entitlements!.getCustomerEntitlements(id,servicePool(pool));assert.equal(resolved.planKey,result.planKey,"trial uses its selected saved entitlement configuration");
    });

    await scenario("expiry is enforced exactly at the stored boundary with no trial grace",async()=>{
      const id=await customer("expiry");await grant(id,7);await pool.query(`WITH boundary AS (SELECT clock_timestamp() AS at) UPDATE public.customer_lifecycles lifecycle SET trial_expires_at=boundary.at,trial_started_at=boundary.at-make_interval(secs=>trial_duration_seconds) FROM boundary WHERE customer_id=$1`,[id]);
      const client=await pool.connect();try{const state=await lifecycle!.enforceCustomerLifecycle(id,serviceClient(client));assert.equal(state.trialState,"expired");}finally{client.release();}
      const saved=await pool.query<{trial_state:string;trial_ended_at:Date;subscription_state:string}>("SELECT lifecycle.trial_state,lifecycle.trial_ended_at,lifecycle.subscription_state FROM public.customer_lifecycles lifecycle WHERE customer_id=$1",[id]);assert.equal(saved.rows[0]?.trial_state,"expired");assert.ok(saved.rows[0]?.trial_ended_at);assert.notEqual(saved.rows[0]?.subscription_state,"grace");
      assert.equal((await pool.query("SELECT id FROM public.websites WHERE id IN (SELECT website_id FROM public.website_memberships WHERE user_id=$1)",[id])).rowCount,0,"the synthetic customer has no websites to delete or alter");
    });

    await scenario("active paid and paid grace subscriptions block trial grants",async()=>{
      for(const status of ["active","grace"] as const){const id=await customer(`paid-${status}`);await pool.query("INSERT INTO public.customer_subscriptions(customer_id,plan_key,status,provenance) VALUES($1,'basic',$2,'canonical_activation') ON CONFLICT(customer_id) WHERE website_id IS NULL DO UPDATE SET plan_key=EXCLUDED.plan_key,status=EXCLUDED.status",[id,status]);await assert.rejects(grant(id,7),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="TRIAL_SUBSCRIPTION_ACTIVE");const state=await pool.query<{trial_state:string}>("SELECT trial_state FROM public.customer_lifecycles WHERE customer_id=$1",[id]);assert.equal(state.rows[0]?.trial_state,"none");}
    });

    await scenario("pending payment requests do not block an otherwise eligible trial",async()=>{
      const id=await customer("pending-payment");const requestId=randomUUID(),receiptId=randomUUID(),suffix=randomUUID().replaceAll("-","");
      await pool.query("INSERT INTO public.customer_plan_change_requests(id,customer_id,current_plan_key,requested_plan_key,request_type,status,message) VALUES($1,$2,'free','basic','plan_change','awaiting_payment','synthetic pending trial payment')",[requestId,id]);
      await pool.query("INSERT INTO public.payment_receipts(id,customer_id,storage_key,media_type,size_bytes) VALUES($1,$2,$3,'image/png',1)",[receiptId,id,`${receiptId}.png`]);
      await pool.query("INSERT INTO public.customer_payment_requests(customer_id,plan_change_request_id,plan_key,price_id,billing_period,amount,currency,method,transaction_reference,receipt_id) VALUES($1,$2,'basic',$3,'annual',$4,$5,'cbe',$6,$7)",[id,requestId,basicPrice!.id,basicPrice!.amount,basicPrice!.currency,`trial-pending-${suffix}`,receiptId]);
      assert.equal((await grant(id,7)).trialState,"active");
    });

    await scenario("regrant is rejected while active and allowed only after expiry with immutable history",async()=>{
      const id=await customer("regrant");await grant(id,7);await assert.rejects(grant(id,14),(error:unknown)=>error instanceof Error&&"code" in error&&(error as {code:string}).code==="TRIAL_ALREADY_ACTIVE");
      await pool.query(`WITH boundary AS (SELECT clock_timestamp()-interval '1 second' AS at) UPDATE public.customer_lifecycles lifecycle SET trial_expires_at=boundary.at,trial_started_at=boundary.at-make_interval(secs=>trial_duration_seconds) FROM boundary WHERE customer_id=$1`,[id]);
      const expiryClient=await pool.connect();try{assert.equal((await lifecycle!.enforceCustomerLifecycle(id,serviceClient(expiryClient))).trialState,"expired");}finally{expiryClient.release();}
      const second=await grant(id,14,"premium");assert.equal(second.durationDays,14);assert.equal(second.planKey,"premium");
      const events=await pool.query<{action:string;trial_plan_key:string;trial_duration_seconds:number;configuration_version_id:string}>("SELECT action,trial_plan_key,trial_duration_seconds,trial_configuration_version_id configuration_version_id FROM public.customer_trial_audit_events WHERE customer_id=$1 AND action IN ('granted','regranted') ORDER BY occurred_at",[id]);
      assert.deepEqual(events.rows.map(row=>[row.action,row.trial_plan_key,row.trial_duration_seconds]),[["granted","basic",604800],["regranted","premium",1209600]]);assert.ok(events.rows.every(row=>row.configuration_version_id));
      assert.equal((await pool.query("SELECT id FROM public.customer_trial_audit_events WHERE customer_id=$1 AND action='expired'",[id])).rowCount,1,"the prior grant's expiration remains in immutable history");
    });

    await scenario("paid approval ends an active trial at approval and starts the paid term then",async()=>{
      const id=await customer("conversion");const trial=await grant(id,30,"basic");const paid=await cashService!.recordAdminCashPayment({idempotencyKey:randomUUID(),customerId:id,planKey:"basic",priceId:basicPrice!.id,amount:Number(basicPrice!.amount),currency:basicPrice!.currency.trim(),reference:`trial-conversion-${randomUUID()}`,note:"Synthetic trial conversion"},adminId,servicePool(pool));
      const rows=await pool.query<{trial_state:string;trial_ended_at:Date;subscription_started_at:Date;action:string}>(`SELECT lifecycle.trial_state,lifecycle.trial_ended_at,lifecycle.subscription_started_at,event.action FROM public.customer_lifecycles lifecycle JOIN public.customer_trial_audit_events event ON event.customer_id=lifecycle.customer_id AND event.action='converted' WHERE lifecycle.customer_id=$1`,[id]);
      assert.equal(rows.rows[0]?.trial_state,"expired");assert.ok(rows.rows[0]?.trial_ended_at);assert.equal(rows.rows[0]?.action,"converted");assert.equal(rows.rows[0]?.trial_ended_at.toISOString(),rows.rows[0]?.subscription_started_at.toISOString());assert.ok(Date.parse(rows.rows[0]!.subscription_started_at.toISOString())>=Date.parse(trial.startedAt));assert.ok(paid.subscriptionExpiresAt);
    });

    await scenario("concurrent grants serialize on independent backends and cannot overlap",async()=>{
      const id=await customer("concurrent");let lockHeld!:()=>void;let secondReached!:()=>void;let releaseFirst!:()=>void;
      const held=new Promise<void>(resolve=>lockHeld=resolve),second=new Promise<void>(resolve=>secondReached=resolve),gate=new Promise<void>(resolve=>releaseFirst=resolve);
      const backendIds:number[]=[];let acquisition=0;
      const waitFor=async<T>(promise:Promise<T>,message:string):Promise<T>=>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([promise,new Promise<never>((_,reject)=>timer=setTimeout(()=>reject(new Error(message)),10000))]);}finally{if(timer)clearTimeout(timer);}};
      const concurrentPool=()=>({async connect(){const client=await pool.connect();const who=acquisition++;const pidResult=await client.query<{pid:number}>("SELECT pg_backend_pid() pid");backendIds[who]=pidResult.rows[0]!.pid;return{async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){if(sql.includes("SELECT subscription_state,trial_state")){if(who===0){const result=await client.query<Row>(sql,values as never);lockHeld();await gate;return result;}if(who===1){const pending=client.query<Row>(sql,values as never);secondReached();return pending;}}return client.query<Row>(sql,values as never);},release(error?:Error|boolean){client.release(error);}} as DatabaseClient;}} as unknown as ManagedDatabasePool);
      const first=grantWithPool(id,7,concurrentPool);let secondGrant:Promise<unknown>|undefined;let observedBlocker=false;
      try{
        await waitFor(held,"The first trial transaction did not acquire its lifecycle row lock.");
        secondGrant=grantWithPool(id,7,concurrentPool);
        await waitFor(second,"The second trial transaction did not reach the lifecycle lock query.");
        const deadline=Date.now()+10000;
        while(Date.now()<deadline){
          const activity=await pool.query<{blockers:number[]}>("SELECT pg_blocking_pids($1) AS blockers",[backendIds[1]]);
          if(activity.rows[0]?.blockers.includes(backendIds[0])){observedBlocker=true;break;}
          await new Promise(resolve=>setTimeout(resolve,25));
        }
      }finally{releaseFirst();}
      const results=await Promise.allSettled([first,...(secondGrant?[secondGrant]:[])]);
      assert.notEqual(backendIds[0],backendIds[1],"concurrent operations used separate PostgreSQL backends");
      assert.ok(observedBlocker,"pg_blocking_pids observed the second backend waiting on the first transaction's lifecycle row lock");
      assert.equal(results.filter(result=>result.status==="fulfilled").length,1);assert.equal(results.filter(result=>result.status==="rejected").length,1);
      const rejected=results.find((result):result is PromiseRejectedResult=>result.status==="rejected");assert.equal((rejected?.reason as {code?:string})?.code,"TRIAL_ALREADY_ACTIVE");
      const counts=await pool.query<{grants:string;active:string}>("SELECT count(*) FILTER(WHERE action IN ('granted','regranted'))::text grants,(SELECT count(*) FROM public.customer_lifecycles WHERE customer_id=$1 AND trial_state='active')::text active FROM public.customer_trial_audit_events WHERE customer_id=$1",[id]);assert.equal(Number(counts.rows[0]?.grants),1);assert.equal(Number(counts.rows[0]?.active),1);
      function grantWithPool(customerId:string,durationDays:number,getPool:()=>Pick<ManagedDatabasePool,"connect">){return lifecycle!.grantCustomerTrial(customerId,adminId,{planKey:"basic",durationDays},getPool);}
    });

    await scenario("a database error after projection update rolls back projection and audit writes",async()=>{
      const id=await customer("rollback");const attempted:string[]=[];
      const trackingPool=()=>({async connect(){const client=await pool.connect();return{async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){attempted.push(sql);return client.query<Row>(sql,values as never);},release(error?:Error|boolean){client.release(error);}} as DatabaseClient;}} as unknown as ManagedDatabasePool);
      await assert.rejects(lifecycle!.grantCustomerTrial(id,adminId,{planKey:"basic",durationDays:7,reason:"\u0000synthetic injected failure"},trackingPool),(error:unknown)=>typeof error==="object"&&error!==null&&"code" in error&&(error as {code:string}).code==="22021");
      assert.ok(attempted.some(sql=>sql.startsWith("UPDATE public.customer_lifecycles SET trial_state='active'")),"the trial projection update ran inside the transaction");
      assert.ok(attempted.some(sql=>sql.includes("INSERT INTO public.customer_trial_audit_events")),"the database failure occurred while inserting the audit record after the projection update");
      const state=await pool.query<{trial_state:string;events:string}>("SELECT lifecycle.trial_state,(SELECT count(*)::text FROM public.customer_trial_audit_events event WHERE event.customer_id=lifecycle.customer_id) events FROM public.customer_lifecycles lifecycle WHERE customer_id=$1",[id]);assert.equal(state.rows[0]?.trial_state,"none");assert.equal(Number(state.rows[0]?.events),0);
      const retry=await grant(id,7);assert.equal(retry.trialState,"active");assert.equal((await pool.query("SELECT id FROM public.customer_trial_audit_events WHERE customer_id=$1 AND action='granted'",[id])).rowCount,1);
    });

    const retained=await pool.query<{users:string;lifecycles:string;subscriptions:string;trialEvents:string;cashPayments:string}>(`SELECT
      (SELECT count(*)::text FROM public.users WHERE id=ANY($1::uuid[])) users,
      (SELECT count(*)::text FROM public.customer_lifecycles WHERE customer_id=ANY($1::uuid[])) lifecycles,
      (SELECT count(*)::text FROM public.customer_subscriptions WHERE customer_id=ANY($1::uuid[])) subscriptions,
      (SELECT count(*)::text FROM public.customer_trial_audit_events WHERE customer_id=ANY($1::uuid[])) "trialEvents",
      (SELECT count(*)::text FROM public.admin_cash_payments WHERE customer_id=ANY($1::uuid[])) "cashPayments"`,[syntheticUsers]);
    t.diagnostic(`Synthetic records retained by this run: ${JSON.stringify(retained.rows[0])}; no synthetic or pre-existing records are deleted.`);
  }catch(error){primaryFailure=error;throw error;}finally{
    await pool.end();
    if(primaryFailure!==undefined)console.error(`Synthetic trial fixture user ids retained for diagnosis: ${syntheticUsers.join(",")}`);
  }
});
