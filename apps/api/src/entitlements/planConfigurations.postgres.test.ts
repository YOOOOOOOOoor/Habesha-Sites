import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import type { QueryResult, QueryResultRow } from "pg";
import { env } from "../config/env.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { processDuePlanConfigurations } from "./planConfigurationService.js";

const targetIsApproved=isolatedPostgresTestPoolConfig(env.DATABASE_URL,env.DATABASE_TARGET_CLASS)!==undefined;

test("isolated PostgreSQL activates a due configuration once and advances the current pointer",{skip:!targetIsApproved?"requires the explicitly classified isolated PostgreSQL test target":false},async()=>{
  const pool=createIsolatedPostgresTestPool(env.DATABASE_URL,env.DATABASE_TARGET_CLASS,config=>new Pool(config));
  if(!pool)throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  const client=await pool.connect();const id=randomUUID();const adminId=randomUUID();const email=`config-worker-${randomUUID().replaceAll("-","")}@example.test`;
  try{
    const schema=await client.query<{versions:string|null;schedules:string|null;audit:string|null}>("SELECT to_regclass('public.customer_plan_configuration_versions')::text versions,to_regclass('public.customer_plan_configuration_schedules')::text schedules,to_regclass('public.customer_plan_configuration_audit_events')::text audit");
    assert.ok(schema.rows[0]?.versions&&schema.rows[0]?.schedules&&schema.rows[0]?.audit,"configuration schedule migrations must be applied to the isolated test target");
    await client.query("BEGIN");
    await client.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'integration-test-only','Configuration Test Admin','admin',true)",[adminId,email]);
    const current=await client.query<{id:string;version_number:number;display_name:string;website_limit:number|null;feature_snapshot:Record<string,unknown>}>(`SELECT version.id,version.version_number,version.display_name,version.website_limit,version.feature_snapshot FROM public.customer_plans plan JOIN public.customer_plan_configuration_versions version ON version.id=plan.current_configuration_version_id WHERE plan.plan_key='basic'`);
    assert.ok(current.rows[0]);
    const snapshot={...current.rows[0]!.feature_snapshot,custom_pages:false};
    const next=await client.query<{version_number:number}>("SELECT coalesce(max(version_number),0)+1 version_number FROM public.customer_plan_configuration_versions WHERE plan_key='basic'");
    await client.query(`INSERT INTO public.customer_plan_configuration_versions(id,plan_key,version_number,display_name,website_limit,feature_snapshot,provenance,created_by_user_id,reason)
      VALUES($1,'basic',$2,$3,$4,$5::jsonb,'admin_update',$6,'Isolated activation test')`,[id,next.rows[0]!.version_number,current.rows[0]!.display_name,current.rows[0]!.website_limit,JSON.stringify(snapshot),adminId]);
    await client.query(`INSERT INTO public.customer_plan_configuration_schedules(configuration_version_id,plan_key,effective_at,scheduled_by_user_id,reason)
      VALUES($1,'basic',transaction_timestamp(),$2,'Isolated activation test')`,[id,adminId]);
    const transactionClient:DatabaseClient={async query<Row extends QueryResultRow=QueryResultRow>(sql:string,values?:unknown[]){if(["BEGIN","COMMIT","ROLLBACK"].includes(sql.trim().toUpperCase()))return{rows:[],rowCount:0} as unknown as QueryResult<Row>;return client.query<Row>(sql,values as never);},release(){}};
    const transactionPool:ManagedDatabasePool={async connect(){return transactionClient;},async end(){}};const getPool=()=>transactionPool;
    assert.equal(await processDuePlanConfigurations(10,getPool),1);
    assert.equal(await processDuePlanConfigurations(10,getPool),0);
    const immutable=await client.query<{lifecycle_status:string;feature_snapshot:Record<string,unknown>}>("SELECT lifecycle_status,feature_snapshot FROM public.customer_plan_configuration_versions WHERE id=$1",[id]);
    assert.equal(immutable.rows[0]?.lifecycle_status,"active");assert.deepEqual(immutable.rows[0]?.feature_snapshot,snapshot);
    const schedule=await client.query<{status:string;activated_at:Date|null}>("SELECT status,activated_at FROM public.customer_plan_configuration_schedules WHERE configuration_version_id=$1",[id]);
    assert.equal(schedule.rows[0]?.status,"activated");assert.ok(schedule.rows[0]?.activated_at);
    const published=await client.query<{current_configuration_version_id:string;value:boolean}>(`SELECT plan.current_configuration_version_id,entitlement.value #>> '{}' = 'true' AS value FROM public.customer_plans plan JOIN public.customer_plan_entitlements entitlement ON entitlement.plan_key=plan.plan_key AND entitlement.feature_key='custom_pages' WHERE plan.plan_key='basic'`);
    assert.equal(published.rows[0]?.current_configuration_version_id,id);assert.equal(published.rows[0]?.value,false);
    const audit=await client.query<{count:string}>("SELECT count(*)::text count FROM public.customer_plan_configuration_audit_events WHERE configuration_version_id=$1 AND action_type='activated'",[id]);assert.equal(audit.rows[0]?.count,"1");
    await client.query("ROLLBACK");
  }catch(error){try{await client.query("ROLLBACK");}catch{}throw error;}finally{client.release();await pool.end();}
});
