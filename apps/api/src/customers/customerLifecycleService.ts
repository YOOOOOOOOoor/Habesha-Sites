import { randomUUID } from "node:crypto";
import type { ManagedDatabasePool, DatabaseQueryExecutor } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { formatCustomerUtcDate } from "./notificationContent.js";
import { createCustomerNotificationOnce } from "./createCustomerNotification.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

/** Expiry is enforced on every access check, including when no worker is running. */
export async function enforceCustomerLifecycle(customerId: string, tx: DatabaseQueryExecutor) {
  const result = await tx.query<{ acquisition_type:string; subscription_state:string; subscription_plan_key:string; subscription_started_at:Date|string|null; subscription_expires_at:Date|string|null; trial_state:string; trial_expires_at:Date|string|null; trial_started_at:Date|string|null; trial_duration_seconds:number|null; trial_plan_key:string|null; trial_configuration_version_id:string|null; trial_ended_at:Date|string|null; trial_expired:boolean; subscription_expired:boolean; subscription_grace_ended:boolean; account_active:boolean }>(
    `SELECT acquisition_type,subscription_state,subscription.plan_key AS subscription_plan_key,subscription_started_at,subscription_expires_at,trial_state,trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_ended_at,customer.is_active AS account_active,
       (lifecycle.subscription_state IN ('active','grace') AND lifecycle.subscription_expires_at IS NOT NULL AND lifecycle.subscription_expires_at<=transaction_timestamp()) AS subscription_expired,
       (lifecycle.subscription_state IN ('active','grace') AND lifecycle.subscription_expires_at IS NOT NULL AND
         CASE WHEN subscription.plan_key='test_plan' THEN lifecycle.subscription_expires_at<=transaction_timestamp()
              ELSE lifecycle.subscription_expires_at+interval '168 hours'<=transaction_timestamp() END) AS subscription_grace_ended,
       (lifecycle.trial_expires_at IS NOT NULL AND lifecycle.trial_expires_at<=transaction_timestamp()) AS trial_expired
       FROM public.customer_lifecycles lifecycle JOIN public.users customer ON customer.id=lifecycle.customer_id
       JOIN public.customer_subscriptions subscription ON subscription.customer_id=lifecycle.customer_id AND subscription.website_id IS NULL
       WHERE lifecycle.customer_id=$1 FOR UPDATE OF lifecycle,subscription`,[customerId]);
  const row=result.rows[0];
  if(!row) throw new ApiError(503,"CUSTOMER_LIFECYCLE_UNAVAILABLE","Customer access status could not be loaded.");
  const expiredSubscription=row.subscription_state==="active" && row.subscription_grace_ended;
  const enteredGrace=row.subscription_state==="active" && row.subscription_expired && !row.subscription_grace_ended;
  if(row.subscription_expired && (row.subscription_state==="active" || row.subscription_state==="grace")){
    const downgrade = await tx.query<{plan_key:string;effective_at:Date|string;started_at:Date|string|null;expires_at:Date|string}>(
      `SELECT scheduled_downgrade_plan_key AS plan_key,scheduled_downgrade_effective_at AS effective_at,
        lifecycle.subscription_started_at AS started_at,lifecycle.subscription_expires_at AS expires_at
       FROM public.customer_subscriptions subscription JOIN public.customer_lifecycles lifecycle USING(customer_id)
       WHERE subscription.customer_id=$1 AND subscription.website_id IS NULL AND subscription.scheduled_downgrade_plan_key IS NOT NULL
         AND subscription.scheduled_downgrade_applied_at IS NULL
         AND subscription.scheduled_downgrade_effective_at<=transaction_timestamp()
         AND NOT EXISTS(SELECT 1 FROM public.customer_subscription_periods current_period
           JOIN public.customer_subscription_events grant_event ON grant_event.id=current_period.source_event_id
           WHERE current_period.id=subscription.current_period_id AND current_period.source_kind='manual'
             AND current_period.plan_key='premium' AND grant_event.event_type IN ('business_plus_activated','business_plus_reactivated')
             AND grant_event.actor_admin_user_id IS NOT NULL)
       FOR UPDATE OF subscription`,[customerId]);
    const scheduled=downgrade.rows[0];
    if(scheduled){
      await tx.query("UPDATE public.customer_plan_assignments SET plan_key=$2,assigned_at=$3,updated_at=clock_timestamp() WHERE user_id=$1",[customerId,scheduled.plan_key,scheduled.effective_at]);
      // Retain the schedule snapshot as historical state; the applied timestamp makes it non-pending.
      await tx.query("UPDATE public.customer_subscriptions SET plan_key=$2,scheduled_downgrade_applied_at=clock_timestamp(),updated_at=clock_timestamp() WHERE customer_id=$1 AND website_id IS NULL",[customerId,scheduled.plan_key]);
      const applied=await tx.query<{id:string}>("INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,expires_at,actor_customer_user_id,reason) VALUES($1::uuid,$2::text,'downgraded',$3::timestamptz,$4::timestamptz,$1::uuid,'Scheduled downgrade became effective at paid period expiry.') RETURNING id",[customerId,scheduled.plan_key,scheduled.started_at,scheduled.expires_at]);
      if(applied.rows[0])await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_downgrade_applied",title:"Scheduled downgrade applied",message:"Your scheduled plan change is now active.",targetPath:"/customer/subscription",sourceEventType:"subscription.downgrade_applied",sourceEventId:applied.rows[0].id});
    }
  }
  if(enteredGrace){
    const transitioned=await tx.query<{subscription_started_at:Date|string|null;subscription_expires_at:Date|string}>(
      `UPDATE public.customer_lifecycles SET subscription_state='grace',updated_at=clock_timestamp()
       WHERE customer_id=$1 AND subscription_state='active' AND subscription_expires_at IS NOT NULL
         AND subscription_expires_at<=clock_timestamp() AND subscription_expires_at+interval '168 hours'>clock_timestamp()
         AND EXISTS(SELECT 1 FROM public.customer_subscriptions WHERE customer_id=$1 AND website_id IS NULL AND plan_key<>'test_plan')
       RETURNING subscription_started_at,subscription_expires_at`,[customerId]);
    if(transitioned.rows[0]){
      const event=await tx.query<{id:string}>(`INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,expires_at)
        SELECT $1::uuid,period.plan_key,'grace_started',$2::timestamptz,$3::timestamptz FROM public.customer_subscriptions subscription
        JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id
        WHERE subscription.customer_id=$1 AND subscription.website_id IS NULL RETURNING id`,[customerId,transitioned.rows[0].subscription_started_at,transitioned.rows[0].subscription_expires_at]);
      await tx.query("UPDATE public.customer_subscriptions SET status='grace',updated_at=clock_timestamp() WHERE customer_id=$1 AND website_id IS NULL",[customerId]);
      if(event.rows[0]) await tx.query(`INSERT INTO public.customer_subscription_event_period_links(event_id,period_id,customer_id,plan_key)
        SELECT $1,period.id,$2,period.plan_key FROM public.customer_subscriptions subscription
        JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id
        WHERE subscription.customer_id=$2 AND subscription.website_id IS NULL ON CONFLICT(event_id) DO NOTHING`,[event.rows[0].id,customerId]);
      const graceEndsAt = new Date(new Date(transitioned.rows[0].subscription_expires_at).getTime() + 168 * 60 * 60 * 1000);
      if(event.rows[0])await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_grace_started",title:"Subscription grace period started",message:`Your paid period ended on ${formatCustomerUtcDate(transitioned.rows[0].subscription_expires_at)}. Your public website stays online until ${formatCustomerUtcDate(graceEndsAt)}, but editing and publishing are paused. Renew before then to restore paid access.`,targetPath:"/customer/subscription",sourceEventType:"subscription.grace_started",sourceEventId:event.rows[0].id});
      row.subscription_state="grace";
    }
  }
  if((expiredSubscription || (row.subscription_state==="grace" && row.subscription_grace_ended))){
    const transitioned=await tx.query<{subscription_started_at:Date|string|null;subscription_expires_at:Date|string}>(
      `UPDATE public.customer_lifecycles SET subscription_state='expired',updated_at=clock_timestamp()
       WHERE customer_id=$1 AND subscription_state IN ('active','grace') AND subscription_expires_at IS NOT NULL
         AND EXISTS(SELECT 1 FROM public.customer_subscriptions subscription WHERE subscription.customer_id=$1 AND subscription.website_id IS NULL
           AND ((subscription.plan_key='test_plan' AND subscription_expires_at<=clock_timestamp())
             OR (subscription.plan_key<>'test_plan' AND subscription_expires_at+interval '168 hours'<=clock_timestamp())))
       RETURNING subscription_started_at,subscription_expires_at`,[customerId]);
    const expired=transitioned.rows[0];
    if(expired){
      const event=await tx.query<{id:string}>(`INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,expires_at)
        SELECT $1::uuid,period.plan_key,'expired',$2::timestamptz,$3::timestamptz FROM public.customer_subscriptions subscription
        JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id
        WHERE subscription.customer_id=$1 AND subscription.website_id IS NULL RETURNING id`,[customerId,expired.subscription_started_at,expired.subscription_expires_at]);
      await tx.query("UPDATE public.customer_subscriptions SET status='expired',updated_at=clock_timestamp() WHERE customer_id=$1 AND website_id IS NULL",[customerId]);
      if(event.rows[0]) await tx.query(`INSERT INTO public.customer_subscription_event_period_links(event_id,period_id,customer_id,plan_key)
        SELECT $1,period.id,$2,period.plan_key FROM public.customer_subscriptions subscription
        JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id
        WHERE subscription.customer_id=$2 AND subscription.website_id IS NULL
        ON CONFLICT(event_id) DO NOTHING`,[event.rows[0].id,customerId]);
      const testPlan = row.subscription_plan_key === "test_plan";
      const graceEndedAt = new Date(new Date(expired.subscription_expires_at).getTime() + 168 * 60 * 60 * 1000);
      if(event.rows[0])await createCustomerNotificationOnce(tx,{userId:customerId,type:"subscription_expired",title:testPlan?"Test Plan ended":"Subscription ended",message:testPlan?`Your ten-minute Test Plan ended on ${formatCustomerUtcDate(expired.subscription_expires_at)}. Choose a paid plan to restore subscription access.`:`Your subscription grace period ended on ${formatCustomerUtcDate(graceEndedAt)}. Renew your plan to restore paid access.`,targetPath:"/customer/subscription",sourceEventType:"subscription.expired",sourceEventId:event.rows[0].id});
      row.subscription_state="expired";
    }
  }
  const expired=row.trial_state==="active" && row.trial_expired;
  if(expired){
    const transitioned=await tx.query<{trial_started_at:Date|string;trial_expires_at:Date|string;trial_duration_seconds:number;trial_plan_key:string|null;trial_configuration_version_id:string|null;trial_ended_at:Date|string}>("UPDATE public.customer_lifecycles SET trial_state='expired',trial_ended_at=trial_expires_at,updated_at=clock_timestamp() WHERE customer_id=$1 AND trial_state='active' AND trial_expires_at<=clock_timestamp() RETURNING trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_ended_at",[customerId]);
    const trialExpiryEventId=transitioned.rows[0]?randomUUID():null;
    if(transitioned.rows[0])await tx.query("INSERT INTO public.customer_trial_audit_events(id,customer_id,admin_user_id,action,trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_ended_at) VALUES($1::uuid,$2::uuid,NULL,'expired',$3::timestamptz,$4::timestamptz,$5::integer,$6::text,$7::uuid,$8::timestamptz)",[trialExpiryEventId,customerId,transitioned.rows[0].trial_started_at,transitioned.rows[0].trial_expires_at,transitioned.rows[0].trial_duration_seconds,transitioned.rows[0].trial_plan_key,transitioned.rows[0].trial_configuration_version_id,transitioned.rows[0].trial_ended_at]);
    if(transitioned.rows[0]&&trialExpiryEventId&&row.subscription_state!=="active"&&row.subscription_state!=="grace")await createCustomerNotificationOnce(tx,{userId:customerId,type:"trial_expired",title:"Trial period ended",message:`Your trial ended on ${formatCustomerUtcDate(transitioned.rows[0].trial_expires_at)}. Your account retains its unpaid access.`,targetPath:"/customer/dashboard",sourceEventType:"trial.expired",sourceEventId:trialExpiryEventId});
    row.trial_state="expired";row.trial_ended_at=transitioned.rows[0]?.trial_ended_at??row.trial_ended_at;
  }
  return { acquisitionType:row.acquisition_type, accountActive:row.account_active, subscriptionPlanKey:row.subscription_plan_key, subscriptionState:row.subscription_state, subscriptionStartedAt:row.subscription_started_at===null||row.subscription_started_at===undefined?null:new Date(row.subscription_started_at).toISOString(), subscriptionExpiresAt:row.subscription_expires_at===null||row.subscription_expires_at===undefined?null:new Date(row.subscription_expires_at).toISOString(), trialState:row.trial_state,
    trialStartedAt:row.trial_started_at===null?null:new Date(row.trial_started_at).toISOString(),
    trialExpiresAt:row.trial_expires_at===null?null:new Date(row.trial_expires_at).toISOString(),
    trialEndedAt:row.trial_ended_at===undefined||row.trial_ended_at===null?null:new Date(row.trial_ended_at).toISOString(),
    trialDurationDays:row.trial_duration_seconds===null||row.trial_duration_seconds===undefined?null:Number(row.trial_duration_seconds)/86400,
    trialPlanKey:row.trial_plan_key??null,trialConfigurationVersionId:row.trial_configuration_version_id??null };
}

export const CUSTOMER_LIFECYCLE_WORKER_BATCH_SIZE = 50;

const DAY_MS = 24 * 60 * 60 * 1000;
export function getDueSubscriptionExpiryReminderDays(expiresAt: Date | string, now: Date | string): Array<7 | 1> {
  const expiryMs = new Date(expiresAt).getTime();
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(expiryMs) || !Number.isFinite(nowMs) || expiryMs <= nowMs) return [];
  const due: Array<7 | 1> = [];
  if (expiryMs <= nowMs + 7 * DAY_MS) due.push(7);
  if (expiryMs <= nowMs + DAY_MS) due.push(1);
  return due;
}

/** Reconcile persisted lifecycle deadlines without waiting for a customer access check. */
export async function processDueCustomerLifecycles(
  batchSize: number,
  getPool: GetPool,
  enforce = enforceCustomerLifecycle,
): Promise<number> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) throw new Error("Customer lifecycle batch size must be between 1 and 1000.");
  return withTransaction(async (tx) => {
    const due = await tx.query<{ customer_id: string }>(`SELECT customer_id FROM public.customer_lifecycles
      WHERE (subscription_state='active' AND subscription_expires_at<=clock_timestamp())
         OR (subscription_state='grace' AND subscription_expires_at<=clock_timestamp()-interval '168 hours')
         OR (subscription_state='grace' AND subscription_expires_at<=clock_timestamp() AND EXISTS(
           SELECT 1 FROM public.customer_subscriptions subscription WHERE subscription.customer_id=customer_lifecycles.customer_id AND subscription.website_id IS NULL AND subscription.plan_key='test_plan'))
         OR (trial_state='active' AND trial_expires_at<=clock_timestamp())
      ORDER BY updated_at,customer_id LIMIT $1 FOR UPDATE SKIP LOCKED`, [batchSize]);
    for (const row of due.rows) await enforce(row.customer_id, tx);

    // Pick active finite subscriptions whose reminder windows have opened. The
    // lifecycle and canonical subscription locks serialize this with renewals,
    // cancellation, and other lifecycle workers; the ledger uniqueness is the
    // final cross-poll and cross-worker guard.
    const upcoming = await tx.query<{ customer_id: string; subscription_expires_at: Date | string }>(`SELECT lifecycle.customer_id,lifecycle.subscription_expires_at
      FROM public.customer_lifecycles lifecycle
      JOIN public.customer_subscriptions subscription ON subscription.customer_id=lifecycle.customer_id AND subscription.website_id IS NULL
      JOIN public.users customer ON customer.id=lifecycle.customer_id
      WHERE lifecycle.subscription_state='active' AND lifecycle.subscription_expires_at IS NOT NULL
        AND lifecycle.subscription_expires_at>clock_timestamp()
        AND lifecycle.subscription_expires_at<=clock_timestamp()+interval '7 days'
        AND subscription.status='active' AND subscription.current_period_id IS NOT NULL\n
        AND subscription.cancel_at_period_end=false AND customer.is_active
        AND ((lifecycle.subscription_expires_at<=clock_timestamp()+interval '7 days'
              AND NOT EXISTS (SELECT 1 FROM public.customer_subscription_expiry_reminders reminder
                WHERE reminder.customer_id=lifecycle.customer_id AND reminder.subscription_expires_at=lifecycle.subscription_expires_at AND reminder.reminder_days=7))
          OR (lifecycle.subscription_expires_at<=clock_timestamp()+interval '1 day'
              AND NOT EXISTS (SELECT 1 FROM public.customer_subscription_expiry_reminders reminder
                WHERE reminder.customer_id=lifecycle.customer_id AND reminder.subscription_expires_at=lifecycle.subscription_expires_at AND reminder.reminder_days=1)))
      ORDER BY lifecycle.subscription_expires_at,lifecycle.customer_id
      LIMIT $1 FOR UPDATE OF lifecycle,subscription SKIP LOCKED`, [batchSize]);
    let remindersCreated = 0;
    for (const row of upcoming.rows) {
      const clock = await tx.query<{ now_utc: Date | string }>("SELECT clock_timestamp() AS now_utc");
      const intervals = getDueSubscriptionExpiryReminderDays(row.subscription_expires_at, clock.rows[0]?.now_utc ?? new Date());
      for (const days of intervals) {
        const reminder = await tx.query<{ id: string }>(`INSERT INTO public.customer_subscription_expiry_reminders
          (customer_id,subscription_expires_at,reminder_days) VALUES($1,$2,$3)
          ON CONFLICT(customer_id,subscription_expires_at,reminder_days) DO NOTHING RETURNING id`,
        [row.customer_id,row.subscription_expires_at,days]);
        const reminderId = reminder.rows[0]?.id;
        if (!reminderId) continue;
        const expiryDate = formatCustomerUtcDate(row.subscription_expires_at);
        const type = days === 7 ? "subscription_expiring_7_days" : "subscription_expiring_1_day";
        await createCustomerNotificationOnce(tx, {
          userId: row.customer_id,
          type,
          title: days === 7 ? "Subscription expires in 7 days" : "Subscription expires tomorrow",
          message: `Your subscription expires on ${expiryDate}. Renew before then to keep your current plan active.`,
          targetPath: "/customer/subscription",
          sourceEventType: `subscription.expiry_reminder.${days}`,
          sourceEventId: reminderId,
        });
        remindersCreated += 1;
      }
    }
    return due.rows.length + remindersCreated;
  }, getPool);
}

export async function grantCustomerTrial(customerId:string,adminId:string,input:{planKey:string;durationDays:number;reason?:string},getPool:GetPool){
  if(!Number.isInteger(input.durationDays)||input.durationDays<1||input.durationDays>365)throw new ApiError(400,"TRIAL_DURATION_INVALID","Choose a trial duration from 1 to 365 days.");
  return withTransaction(async tx=>{
    const actor=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]);
    if(!actor.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
    const customer=await tx.query<{subscription_state:string;trial_state:string}>(
      "SELECT subscription_state,trial_state FROM public.customer_lifecycles WHERE customer_id=$1 FOR UPDATE",[customerId]);
    const lifecycle=customer.rows[0];
    if(!lifecycle)throw new ApiError(404,"CUSTOMER_NOT_FOUND","The customer lifecycle was not found.");
    const paid=await tx.query<{status:string}>("SELECT status FROM public.customer_subscriptions WHERE customer_id=$1 AND website_id IS NULL FOR UPDATE",[customerId]);
    const paidStatus=paid.rows[0]?.status;
    if(paidStatus==="active"||paidStatus==="grace")throw new ApiError(409,"TRIAL_SUBSCRIPTION_ACTIVE","An active or grace-period paid subscription blocks a trial.");
    // Resolve an elapsed active trial before deciding whether this is an allowed regrant.
    const prior=await tx.query<{trial_state:string;trial_expires_at:Date|string|null;trial_started_at:Date|string|null;trial_duration_seconds:number|null;trial_plan_key:string|null;trial_configuration_version_id:string|null;trial_has_ended:boolean}>("SELECT trial_state,trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,(trial_expires_at<=clock_timestamp()) AS trial_has_ended FROM public.customer_lifecycles WHERE customer_id=$1",[customerId]);
    let priorState=prior.rows[0]?.trial_state;
    if(priorState==="active"&&prior.rows[0]?.trial_has_ended){
      await enforceCustomerLifecycle(customerId,tx);
      priorState="expired";
    }
    if(priorState==="active")throw new ApiError(409,"TRIAL_ALREADY_ACTIVE","An active trial cannot be extended or replaced.");
    const selected=await tx.query<{configuration_version_id:string}>(`SELECT plan.current_configuration_version_id AS configuration_version_id
      FROM public.customer_plans plan JOIN public.customer_plan_configuration_versions config
        ON config.id=plan.current_configuration_version_id AND config.plan_key=plan.plan_key
      WHERE plan.plan_key=$1 AND plan.is_active AND plan.is_public AND plan.plan_key<>'legacy_free' FOR SHARE OF plan,config`,[input.planKey]);
    const configurationVersionId=selected.rows[0]?.configuration_version_id;
    if(!configurationVersionId)throw new ApiError(422,"TRIAL_PLAN_UNAVAILABLE","Choose an active public plan with a saved configuration.");
    const durationSeconds=input.durationDays*86400;
    // $2 stays integer for the stored duration; make_interval's seconds argument is float8.
    const timestamps=await tx.query<{started_at:Date|string;expires_at:Date|string}>(
      `UPDATE public.customer_lifecycles SET trial_state='active',trial_started_at=transaction_timestamp(),trial_ended_at=NULL,
       trial_duration_seconds=$2::integer,trial_expires_at=transaction_timestamp()+make_interval(secs=>($2::integer)::double precision),trial_plan_key=$3,
       trial_configuration_version_id=$4,updated_at=clock_timestamp()
       WHERE customer_id=$1 AND trial_state IN ('none','expired') RETURNING trial_started_at started_at,trial_expires_at expires_at`,[customerId,durationSeconds,input.planKey,configurationVersionId]);
    if(!timestamps.rows[0])throw new ApiError(409,"TRIAL_ALREADY_ACTIVE","An active trial cannot be extended or replaced.");
    const trial=timestamps.rows[0]!;
    const action=priorState==="expired"?"regranted":"granted";
    const trialEventId=randomUUID();
    await tx.query("INSERT INTO public.customer_trial_audit_events(id,customer_id,admin_user_id,action,trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[trialEventId,customerId,adminId,action,trial.started_at,trial.expires_at,durationSeconds,input.planKey,configurationVersionId,input.reason?.trim()||null]);
    await createCustomerNotificationOnce(tx,{userId:customerId,type:"trial_granted",title:`A ${input.durationDays}-day trial is active`,message:`You can edit and publish using the ${input.planKey} plan until ${formatCustomerUtcDate(trial.expires_at)}.`,targetPath:"/customer/dashboard",sourceEventType:"trial.granted",sourceEventId:trialEventId});
    return {customerId,trialState:"active" as const,planKey:input.planKey,configurationVersionId,durationDays:input.durationDays,startedAt:new Date(trial.started_at).toISOString(),expiresAt:new Date(trial.expires_at).toISOString()};
  },getPool);
}
