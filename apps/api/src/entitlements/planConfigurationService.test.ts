import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { ApiError } from "../errors/apiError.js";
import { processDuePlanConfigurations, schedulePlanConfiguration } from "./planConfigurationService.js";

const valid={displayName:"Professional",websiteLimit:5,features:Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,key==="website_limit"?5:valueType==="boolean"?true:null]))};

test("configuration scheduling requires a reason and every registered value before opening a database connection",async()=>{
  const unused=()=>{throw new Error("Invalid configuration must be rejected before database access.");};
  await assert.rejects(schedulePlanConfiguration("basic",valid,"2030-01-01T00:00:00Z"," ","admin",unused),(error)=>error instanceof ApiError&&error.code==="PLAN_CONFIGURATION_REASON_REQUIRED");
  await assert.rejects(schedulePlanConfiguration("basic",{...valid,features:{...valid.features,unknown_feature:true}},"2030-01-01T00:00:00Z","planned change","admin",unused),(error)=>error instanceof ApiError&&error.code==="INVALID_PLAN_CONFIGURATION");
  await assert.rejects(schedulePlanConfiguration("basic",{...valid,websiteLimit:6},"2030-01-01T00:00:00Z","planned change","admin",unused),(error)=>error instanceof ApiError&&error.code==="INVALID_PLAN_CONFIGURATION");
});

test("activation retries from the schedule row and never updates the immutable configuration version",async()=>{
  const nextSnapshot={...valid.features,custom_pages:false};
  let scheduleStatus="pending",pointer="old-version",auditEvents=0,failAudit=true;
  const version={id:"scheduled-version",plan_key:"basic",version_number:2,display_name:"Professional",website_limit:5,feature_snapshot:nextSnapshot,provenance:"admin_update",lifecycle_status:"active"};
  const sqlCalls:string[]=[];
  const client={async query(sql:string,values?:unknown[]){sqlCalls.push(sql);if(sql==="BEGIN")return{rows:[]};if(sql==="COMMIT")return{rows:[]};if(sql==="ROLLBACK"){scheduleStatus="pending";pointer="old-version";auditEvents=0;return{rows:[]};}
      if(sql.includes("FROM public.customer_plan_configuration_schedules schedule JOIN"))return{rows:scheduleStatus==="pending"?[{schedule_id:"schedule-id",configuration_version_id:version.id,plan_key:"basic",effective_at:new Date(),reason:"Planned update",display_name:version.display_name,website_limit:5,feature_snapshot:nextSnapshot}]:[]};
      if(sql.includes("SELECT version.* FROM public.customer_plans"))return{rows:[{...version,id:pointer,feature_snapshot:valid.features}]};
      if(sql.startsWith("UPDATE public.customer_plans SET")){pointer=String(values?.[3]??"");return{rows:[]};}
      if(sql.startsWith("UPDATE public.customer_plan_configuration_schedules SET status='activated'")){scheduleStatus="activated";return{rows:[]};}
      if(sql.startsWith("INSERT INTO public.customer_plan_configuration_audit_events")){if(failAudit){failAudit=false;throw new Error("simulated audit insert failure");}auditEvents++;return{rows:[]};}
      return{rows:[]};},release(){}};
  const getPool=()=>({async connect(){return client;},async end(){}}) as never;
  await assert.rejects(processDuePlanConfigurations(10,getPool),/simulated audit insert failure/u);
  assert.equal(scheduleStatus,"pending");assert.equal(pointer,"old-version");
  assert.equal(await processDuePlanConfigurations(10,getPool),1);
  assert.equal(await processDuePlanConfigurations(10,getPool),0);
  assert.equal(scheduleStatus,"activated");assert.equal(pointer,"scheduled-version");assert.equal(auditEvents,1);
  assert.equal(version.lifecycle_status,"active");assert.deepEqual(version.feature_snapshot,nextSnapshot);
  assert.ok(sqlCalls.some(sql=>sql.includes("schedule.effective_at<=transaction_timestamp()")&&sql.includes("FOR UPDATE OF schedule SKIP LOCKED")));
  assert.ok(sqlCalls.some(sql=>sql.includes("NOT EXISTS (SELECT 1 FROM public.customer_plan_configuration_schedules earlier")));
  assert.equal(sqlCalls.some(sql=>/^\s*UPDATE public\.customer_plan_configuration_versions\b/u.test(sql)),false);
});
