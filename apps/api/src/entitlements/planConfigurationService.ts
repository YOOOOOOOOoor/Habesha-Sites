import { randomUUID } from "node:crypto";
import { PLAN_ENTITLEMENT_FEATURES, isRegisteredEntitlementValue, type PlanEntitlementValue, type PlanKey } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type Configuration = { displayName: string; websiteLimit: number | null; features: Record<string, PlanEntitlementValue> };
function requiredReason(reason: string) { const value = reason.trim(); if (!value || value.length > 500) throw new ApiError(400,"PLAN_CONFIGURATION_REASON_REQUIRED","A reason of 1 to 500 characters is required."); return value; }
function validateConfiguration(value: Configuration) {
  if (!value.displayName.trim() || value.displayName.length > 80 || (value.websiteLimit !== null && (!Number.isSafeInteger(value.websiteLimit) || value.websiteLimit < 0)) || value.features.website_limit !== value.websiteLimit) throw new ApiError(400,"INVALID_PLAN_CONFIGURATION","The plan name or website limit is invalid.");
  const expected = PLAN_ENTITLEMENT_FEATURES.map(item=>item.key).sort();
  if (Object.keys(value.features).sort().join("|") !== expected.join("|") || expected.some(key=>!isRegisteredEntitlementValue(key,value.features[key]))) throw new ApiError(400,"INVALID_PLAN_CONFIGURATION","Provide a valid value for every registered entitlement.");
}
async function currentConfiguration(tx: {query: (sql:string,values?:unknown[])=>Promise<{rows:Record<string,unknown>[]}>}, planKey: PlanKey) {
  const row=(await tx.query(`SELECT version.* FROM public.customer_plans plan JOIN public.customer_plan_configuration_versions version ON version.id=plan.current_configuration_version_id WHERE plan.plan_key=$1 FOR UPDATE OF plan`,[planKey])).rows[0];
  if(!row) throw new ApiError(404,"PLAN_NOT_FOUND","The plan configuration was not found.");
  return {id:String(row.id),displayName:String(row.display_name),websiteLimit:row.website_limit===null?null:Number(row.website_limit),features:row.feature_snapshot as Record<string,PlanEntitlementValue>};
}
export async function schedulePlanConfiguration(planKey:PlanKey, configuration:Configuration,effectiveAt:string,reason:string,actor:string,getPool:GetPool) {
  if(planKey==="test_plan")throw new ApiError(422,"TEST_PLAN_CONFIGURATION_LOCKED","Test Plan configuration is copied from Business Plus when an administrator grants it.");
  validateConfiguration(configuration); const note=requiredReason(reason); const instant=new Date(effectiveAt);
  if(!Number.isFinite(instant.getTime())) throw new ApiError(400,"INVALID_EFFECTIVE_DATE","Provide a valid effective date.");
  return withTransaction(async tx=>{
    const before=await currentConfiguration(tx,planKey);
    const now=await tx.query<{now:Date|string}>("SELECT transaction_timestamp() AS now");
    if(instant.getTime()<=new Date(now.rows[0]!.now).getTime()) throw new ApiError(400,"EFFECTIVE_DATE_NOT_FUTURE","The effective date must be in the future.");
    const version=await tx.query<{next:number}>("SELECT coalesce(max(version_number),0)+1 AS next FROM public.customer_plan_configuration_versions WHERE plan_key=$1",[planKey]);
    const id=randomUUID(); const snapshot=JSON.stringify(configuration.features);
    await tx.query(`INSERT INTO public.customer_plan_configuration_versions(id,plan_key,version_number,display_name,website_limit,feature_snapshot,provenance,created_by_user_id,reason)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,'admin_update',$7,$8)`,[id,planKey,version.rows[0]!.next,configuration.displayName,configuration.websiteLimit,snapshot,actor,note]);
    await tx.query(`INSERT INTO public.customer_plan_configuration_schedules(configuration_version_id,plan_key,effective_at,scheduled_by_user_id,reason)
      VALUES($1,$2,$3,$4,$5)`,[id,planKey,instant.toISOString(),actor,note]);
    await tx.query(`INSERT INTO public.customer_plan_configuration_audit_events(configuration_version_id,plan_key,actor_user_id,action_type,reason,before_configuration,after_configuration)
      VALUES($1,$2,$3,'scheduled',$4,$5::jsonb,$6::jsonb)`,[id,planKey,actor,note,JSON.stringify({displayName:before.displayName,websiteLimit:before.websiteLimit,features:before.features}),JSON.stringify(configuration)]);
    return {id,planKey,versionNumber:version.rows[0]!.next,status:"scheduled",effectiveAt:instant.toISOString(),reason:note,configuration};
  },getPool);
}
export async function listPlanConfigurations(planKey:PlanKey|undefined,getPool:GetPool) {
  const c=await getPool().connect(); try { const r=await c.query<Record<string,unknown>>(`SELECT v.*,schedule.status schedule_status,schedule.effective_at schedule_effective_at,schedule.created_at schedule_created_at,schedule.reason schedule_reason,schedule.activated_at schedule_activated_at,schedule.cancelled_at schedule_cancelled_at,schedule.cancellation_reason schedule_cancellation_reason,
      actor.display_name actor_name,scheduler.display_name scheduler_name,canceller.display_name canceller_name,
      coalesce((SELECT jsonb_agg(jsonb_build_object('action',event.action_type,'actorUserId',event.actor_user_id,'actorName',event_actor.display_name,'reason',event.reason,'occurredAt',event.occurred_at,'beforeConfiguration',event.before_configuration,'afterConfiguration',event.after_configuration) ORDER BY event.occurred_at,event.id)
        FROM public.customer_plan_configuration_audit_events event LEFT JOIN public.users event_actor ON event_actor.id=event.actor_user_id WHERE event.configuration_version_id=v.id),'[]'::jsonb) audit_events
      FROM public.customer_plan_configuration_versions v LEFT JOIN public.customer_plan_configuration_schedules schedule ON schedule.configuration_version_id=v.id
      LEFT JOIN public.users actor ON actor.id=v.created_by_user_id LEFT JOIN public.users scheduler ON scheduler.id=schedule.scheduled_by_user_id LEFT JOIN public.users canceller ON canceller.id=schedule.cancelled_by_user_id
      WHERE ($1::text IS NULL OR v.plan_key=$1) ORDER BY v.plan_key,v.version_number DESC`,[planKey??null]); return r.rows.map(v=>({id:String(v.id),planKey:String(v.plan_key),versionNumber:Number(v.version_number),displayName:String(v.display_name),websiteLimit:v.website_limit===null?null:Number(v.website_limit),features:v.feature_snapshot,status:String(v.schedule_status??"active"),effectiveAt:v.schedule_effective_at?new Date(v.schedule_effective_at as Date|string).toISOString():null,createdAt:new Date((v.schedule_created_at??v.created_at) as Date|string).toISOString(),createdByUserId:v.created_by_user_id,createdByName:v.scheduler_name??v.actor_name,reason:v.schedule_reason??v.reason,cancelledAt:v.schedule_cancelled_at?new Date(v.schedule_cancelled_at as Date|string).toISOString():null,cancelledByName:v.canceller_name,cancellationReason:v.schedule_cancellation_reason,activatedAt:v.schedule_activated_at?new Date(v.schedule_activated_at as Date|string).toISOString():null,auditEvents:v.audit_events})); } finally {c.release();}
}
export async function cancelPlanConfiguration(id:string,reason:string,actor:string,getPool:GetPool) {
  const note=requiredReason(reason);
  return withTransaction(async tx=>{const found=await tx.query<{plan_key:PlanKey;feature_snapshot:unknown;display_name:string;website_limit:number|null;effective_at:Date|string}>(`SELECT schedule.plan_key,version.feature_snapshot,version.display_name,version.website_limit,schedule.effective_at FROM public.customer_plan_configuration_schedules schedule JOIN public.customer_plan_configuration_versions version ON version.id=schedule.configuration_version_id WHERE schedule.configuration_version_id=$1 AND schedule.status='pending' FOR UPDATE OF schedule`,[id]); const v=found.rows[0]; if(!v)throw new ApiError(409,"PLAN_CONFIGURATION_NOT_PENDING","Only a pending scheduled configuration can be cancelled.");if(v.plan_key==="test_plan")throw new ApiError(409,"TEST_PLAN_CONFIGURATION_LOCKED","Test Plan configuration schedules cannot be changed.");
    await tx.query("UPDATE public.customer_plan_configuration_schedules SET status='cancelled',cancelled_at=clock_timestamp(),cancelled_by_user_id=$2,cancellation_reason=$3 WHERE configuration_version_id=$1 AND status='pending'",[id,actor,note]);
    await tx.query(`INSERT INTO public.customer_plan_configuration_audit_events(configuration_version_id,plan_key,actor_user_id,action_type,reason,after_configuration) VALUES($1,$2,$3,'cancelled',$4,$5::jsonb)`,[id,v.plan_key,actor,note,JSON.stringify({displayName:v.display_name,websiteLimit:v.website_limit,features:v.feature_snapshot,effectiveAt:v.effective_at})]); return {id,status:"cancelled"};
  },getPool);
}
export async function processDuePlanConfigurations(batchSize:number,getPool:GetPool) {
  return withTransaction(async tx=>{const due=await tx.query<Record<string,unknown>>(`SELECT schedule.id AS schedule_id,schedule.configuration_version_id,schedule.plan_key,schedule.effective_at,schedule.reason,version.display_name,version.website_limit,version.feature_snapshot
      FROM public.customer_plan_configuration_schedules schedule JOIN public.customer_plan_configuration_versions version ON version.id=schedule.configuration_version_id AND version.plan_key=schedule.plan_key
      WHERE schedule.status='pending' AND schedule.plan_key<>'test_plan' AND schedule.effective_at<=transaction_timestamp()
        AND NOT EXISTS (SELECT 1 FROM public.customer_plan_configuration_schedules earlier WHERE earlier.plan_key=schedule.plan_key AND earlier.status='pending' AND (earlier.effective_at,earlier.id)<(schedule.effective_at,schedule.id))
      ORDER BY schedule.effective_at,schedule.id LIMIT $1 FOR UPDATE OF schedule SKIP LOCKED`,[batchSize]); let processed=0;
    for(const v of due.rows){const before=await currentConfiguration(tx,v.plan_key as PlanKey); const snapshot=v.feature_snapshot as Record<string,PlanEntitlementValue>;
      await tx.query("UPDATE public.customer_plans SET display_name=$2,website_limit=$3,current_configuration_version_id=$4 WHERE plan_key=$1",[v.plan_key,v.display_name,v.website_limit,v.configuration_version_id]);
      for(const [key,value] of Object.entries(snapshot)) await tx.query("INSERT INTO public.customer_plan_entitlements(plan_key,feature_key,value) VALUES($1,$2,$3::jsonb) ON CONFLICT(plan_key,feature_key) DO UPDATE SET value=EXCLUDED.value,updated_at=clock_timestamp()",[v.plan_key,key,JSON.stringify(value)]);
      await tx.query("UPDATE public.customer_plan_configuration_schedules SET status='activated',activated_at=clock_timestamp() WHERE id=$1 AND status='pending'",[v.schedule_id]);
      await tx.query(`INSERT INTO public.customer_plan_configuration_audit_events(configuration_version_id,plan_key,action_type,reason,before_configuration,after_configuration) VALUES($1,$2,'activated',$3,$4::jsonb,$5::jsonb)
        ON CONFLICT (configuration_version_id) WHERE action_type='activated' DO NOTHING`,[v.configuration_version_id,v.plan_key,v.reason,JSON.stringify({displayName:before.displayName,websiteLimit:before.websiteLimit,features:before.features}),JSON.stringify({displayName:v.display_name,websiteLimit:v.website_limit,features:snapshot})]); processed++;
    } return processed;
  },getPool);
}
