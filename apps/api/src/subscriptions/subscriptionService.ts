import { randomUUID } from "node:crypto";
import type { ManagedDatabasePool, DatabaseQueryExecutor } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { createCustomerNotificationOnce } from "../customers/createCustomerNotification.js";
import { ApiError } from "../errors/apiError.js";
import type { PlanKey } from "@habesha/contracts";
import { resolveCustomerEntitlements } from "../entitlements/entitlementService.js";
import { getWebsiteTeamCapacity } from "../websites/teamService.js";
import { enforceCustomerLifecycle } from "../customers/customerLifecycleService.js";
import { recordCanonicalSubscriptionPeriod } from "./subscriptionPeriodService.js";
import { calculateBillingPeriodEnd } from "./billingPeriod.js";
import { calculatePercentageDiscount } from "./pricingPromotionService.js";
import { hasPendingScheduledDowngrade } from "./subscriptionControlState.js";
import { getAdminBusinessPlusGrantStatus, isAdminBusinessPlusGrantInPaidWindow } from "./adminBusinessPlusGrant.js";
import { quoteCustomerPrice } from "./accountCategoryService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
async function appendPriceVersion(tx: DatabaseQueryExecutor, price: {id:string;plan_key:string;currency:string;billing_period:string;amount:number|string;is_active:boolean;monthly_premium?:number|string|null}) {
  const inserted = await tx.query<{id:string}>(
    `INSERT INTO public.customer_plan_price_versions(source_price_id,plan_key,currency,billing_period,amount,monthly_premium,purchasable,provenance)
     VALUES($1,$2,$3,$4,$5,$6,$7,'admin_update') RETURNING id`,
    [price.id,price.plan_key,price.currency,price.billing_period,price.amount,price.monthly_premium??null,price.is_active && Number(price.amount)>0 && ["monthly","annual"].includes(price.billing_period)]);
  await tx.query("UPDATE public.customer_plan_prices SET current_price_version_id=$2 WHERE id=$1",[price.id,inserted.rows[0]!.id]);
  return inserted.rows[0]!.id;
}
const columns = `request.id, request.current_plan_key, request.requested_plan_key, request.status, request.message,
 COALESCE(to_jsonb(request)->>'request_type','plan_change') AS request_type,
 request.created_at, request.decided_at, request.decision_reason, request.cancelled_at, request.closed_at, request.close_reason`;
function iso(value: Date | string | null) { return value === null ? null : new Date(value).toISOString(); }
function planRequest(row: Record<string, unknown>) {
  return { id: String(row.id), currentPlanKey: row.current_plan_key as PlanKey, requestedPlanKey: row.requested_plan_key as PlanKey, requestType: row.request_type === "renewal" ? "renewal" as const : "plan_change" as const,
    status: String(row.status), message: row.message === null ? null : String(row.message), createdAt: iso(row.created_at as Date|string)!,
    decidedAt: iso(row.decided_at as Date|string|null), decisionReason: row.decision_reason === null ? null : String(row.decision_reason),
    decidedByName: row.decided_by_name === undefined ? undefined : row.decided_by_name === null ? null : String(row.decided_by_name),
    cancelledAt: iso(row.cancelled_at as Date|string|null), closedAt: iso(row.closed_at as Date|string|null), closeReason: row.close_reason === null ? null : String(row.close_reason) };
}

export async function getCustomerSubscriptionSummary(customerId: string, getPool: GetPool) {
  return withTransaction(async (client) => {
    const lifecycle = await enforceCustomerLifecycle(customerId, client);
    const [assignment, entitlements, usage, canonicalSubscription, unpaidDraft, testPlanGrant] = await Promise.all([
      client.query<{plan_key: PlanKey; display_name:string; assigned_at:Date|string}>(`SELECT assignment.plan_key, plan.display_name, assignment.assigned_at FROM public.customer_plan_assignments assignment JOIN public.customer_plans plan USING(plan_key) WHERE assignment.user_id=$1`,[customerId]),
      resolveCustomerEntitlements(customerId, client),
      client.query<{website_id:string;slug:string;menu_items:number;menu_categories:number;gallery_images:number}>(`WITH owned AS (
         SELECT site.id AS website_id, site.slug FROM public.website_memberships membership
         JOIN public.websites site ON site.id=membership.website_id WHERE membership.user_id=$1 AND membership.role='owner'
       )
       SELECT owned.website_id, owned.slug,
         ((SELECT count(*) FROM public.website_products p WHERE p.website_id=owned.website_id)
          + COALESCE((SELECT sum(jsonb_array_length(category->'items')) FROM public.website_drafts d,
            jsonb_array_elements(COALESCE(d.content->'menu'->'categories','[]'::jsonb)) category WHERE d.website_id=owned.website_id),0))::int AS menu_items,
         ((SELECT count(*) FROM public.website_product_categories c WHERE c.website_id=owned.website_id)
          + COALESCE((SELECT jsonb_array_length(d.content->'menu'->'categories') FROM public.website_drafts d WHERE d.website_id=owned.website_id),0))::int AS menu_categories,
         COALESCE((SELECT jsonb_array_length(d.content->'gallery'->'images') FROM public.website_drafts d WHERE d.website_id=owned.website_id),0)::int AS gallery_images
       FROM owned ORDER BY owned.slug`,[customerId]),
      client.query<{plan_key:PlanKey;status:string;current_period_id:string|null;plan_display_name:string|null;billing_period:string|null;renewal_billing_period:string|null;period_started_at:Date|string|null;period_ends_at:Date|string|null;cancel_at_period_end:boolean;scheduled_downgrade_plan_key:PlanKey|null;scheduled_downgrade_effective_at:Date|string|null;scheduled_downgrade_applied_at:Date|string|null}>(
        `SELECT subscription.plan_key,subscription.status,subscription.current_period_id,plan.display_name AS plan_display_name,
           period.billing_period,subscription.renewal_billing_period,period.started_at AS period_started_at,
           COALESCE(lifecycle.subscription_expires_at,period.ends_at) AS period_ends_at,
           subscription.cancel_at_period_end,subscription.scheduled_downgrade_plan_key,subscription.scheduled_downgrade_effective_at,
           subscription.scheduled_downgrade_applied_at
         FROM public.customer_subscriptions subscription
         LEFT JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=subscription.customer_id
         LEFT JOIN public.customer_plans plan ON plan.plan_key=subscription.plan_key
         LEFT JOIN public.customer_subscription_periods period
           ON period.id=subscription.current_period_id AND period.subscription_id=subscription.id
         WHERE subscription.customer_id=$1 AND subscription.website_id IS NULL`,[customerId]),
      client.query<{display_name:string}>("SELECT display_name FROM public.customer_plans WHERE plan_key='legacy_free'",[]),
      client.query<{granted_at:Date|string;expires_at:Date|string}>("SELECT granted_at,expires_at FROM public.customer_test_plan_grants WHERE customer_id=$1",[customerId]),
    ]);
    const assignedPlan=assignment.rows[0];
    const canonical=canonicalSubscription.rows[0];
    const hasCanonicalPeriod=Boolean(canonical?.current_period_id && canonical.period_started_at);
    const manuallyDeactivated=canonical?.status==="manually_deactivated";
    const currentPlanKey=manuallyDeactivated ? "legacy_free" : hasCanonicalPeriod ? canonical!.plan_key : assignedPlan?.plan_key;
    const currentPlanName=manuallyDeactivated ? unpaidDraft.rows[0]?.display_name : hasCanonicalPeriod ? canonical!.plan_display_name : assignedPlan?.display_name;
    const assignedAt=assignedPlan?.assigned_at;
    if(!currentPlanKey||!currentPlanName||!assignedAt) throw new ApiError(503,"PLAN_ASSIGNMENT_UNAVAILABLE","Your current plan could not be loaded.");
    const perWebsite = [];
    for (const counts of usage.rows) {
      const teamCapacity = await getWebsiteTeamCapacity(counts.website_id, customerId, client);
      perWebsite.push({
        websiteId: counts.website_id,
        slug: counts.slug,
        menuItems: Number(counts.menu_items),
        menuCategories: Number(counts.menu_categories),
        galleryImages: Number(counts.gallery_images),
        teamMembers: { members: teamCapacity.members, pendingInvitations: teamCapacity.pendingInvitations, used: teamCapacity.used, limit: teamCapacity.limit },
      });
    }
    const billingPeriod=hasCanonicalPeriod
      ? canonical!.billing_period==="monthly"?"monthly" as const:canonical!.billing_period==="annual"?"yearly" as const:canonical!.billing_period==="manual"?"manual" as const:null
      : null;
    const subscription = !hasCanonicalPeriod || !canonical ? null : {
      status: canonical.status as "awaiting_payment" | "active" | "grace" | "expired" | "cancelled" | "manually_deactivated",
      billingPeriod,
      // Keep the legacy field for existing clients while exposing yearly in the canonical period field.
      billingModel: billingPeriod === "yearly" ? "annual" as const : billingPeriod ?? "none" as const,
      startedAt: iso(canonical.period_started_at as Date|string),
      expiresAt: iso(canonical.period_ends_at as Date|string|null),
      cancellationScheduled: Boolean(canonical.cancel_at_period_end),
      cancellationEffectiveAt: canonical.cancel_at_period_end ? iso(canonical.period_ends_at as Date|string|null) : null,
      scheduledDowngradePlanKey: canonical.scheduled_downgrade_plan_key,
      scheduledDowngradeAt: iso(canonical.scheduled_downgrade_effective_at),
      scheduledDowngradeAppliedAt: iso(canonical.scheduled_downgrade_applied_at ?? null),
      renewalBillingPeriod: canonical.renewal_billing_period === "annual" ? "yearly" : canonical.renewal_billing_period === "monthly" || canonical.renewal_billing_period === "yearly" || canonical.renewal_billing_period === "manual" ? canonical.renewal_billing_period : billingPeriod,
    };
    return {currentPlan:{planKey:currentPlanKey,planName:currentPlanName,planType:currentPlanKey==="legacy_free"?"free":"paid_tier",assignedAt:iso(assignedAt)!},trial:{state:lifecycle.trialState as "none"|"active"|"expired",startedAt:lifecycle.trialStartedAt,expiresAt:lifecycle.trialExpiresAt,endedAt:lifecycle.trialEndedAt,durationDays:lifecycle.trialDurationDays,planKey:lifecycle.trialPlanKey as PlanKey|null,configurationVersionId:lifecycle.trialConfigurationVersionId},subscription,testPlanGrant:testPlanGrant.rows[0]?{grantedAt:iso(testPlanGrant.rows[0].granted_at)!,expiresAt:iso(testPlanGrant.rows[0].expires_at)!}:null,entitlements,usage:{websites:usage.rows.length,perWebsite}};
  }, getPool);
}

export async function listCustomerPlanChangeRequests(customerId:string,getPool:GetPool) {
  const c=await getPool().connect(); try { const r=await c.query<Record<string,unknown>>(`SELECT ${columns} FROM public.customer_plan_change_requests request WHERE customer_id=$1 ORDER BY created_at DESC`,[customerId]); return r.rows.map(planRequest); } finally { c.release(); }
}
export async function createCustomerPlanChangeRequest(customerId:string,requestedPlanKey:PlanKey,message:string|undefined,getPool:GetPool,requestType:"plan_change"|"renewal"="plan_change") {
 return withTransaction(async tx=>{
  await enforceCustomerLifecycle(customerId,tx);
  if(requestedPlanKey==="test_plan")throw new ApiError(403,"TEST_PLAN_ADMIN_ONLY","Test Plan can only be granted once by an administrator.");
  const canonical=await tx.query<{status:string;plan_key:PlanKey;cancel_at_period_end:boolean;scheduled_downgrade_plan_key:string|null;scheduled_downgrade_applied_at:Date|string|null}>("SELECT status,plan_key,cancel_at_period_end,scheduled_downgrade_plan_key,scheduled_downgrade_applied_at FROM public.customer_subscriptions WHERE customer_id=$1 AND website_id IS NULL FOR UPDATE",[customerId]);
  const assignment=await tx.query<{plan_key:PlanKey}>(`SELECT assignment.plan_key FROM public.customer_plan_assignments assignment JOIN public.users u ON u.id=assignment.user_id AND u.platform_role='client' AND u.is_active=true WHERE assignment.user_id=$1 FOR UPDATE`,[customerId]);
  const assignedPlan=assignment.rows[0]?.plan_key;if(!assignedPlan)throw new ApiError(404,"CUSTOMER_PLAN_NOT_FOUND","The current plan could not be found.");
  const adminGrant=await getAdminBusinessPlusGrantStatus(tx,customerId);
  if(requestType==="renewal"&&isAdminBusinessPlusGrantInPaidWindow(adminGrant))throw new ApiError(409,"ADMIN_BUSINESS_PLUS_GRANT_RENEWAL_BLOCKED","An administrator-granted Business Plus expiry is fixed. A renewal cannot replace it while the grant is Active or in Grace.");
  const newPaidPlanAfterGrant=Boolean(adminGrant?.currentPeriodIsAdminGrant&&!isAdminBusinessPlusGrantInPaidWindow(adminGrant)&&requestedPlanKey==="premium");
  if(newPaidPlanAfterGrant&&requestType==="renewal")requestType="plan_change";
  if(canonical.rows[0]?.plan_key==="test_plan"&&canonical.rows[0]?.status==="active")throw new ApiError(409,"TEST_PLAN_ACTIVE","Test Plan is active for ten minutes and cannot be replaced or renewed during its term.");
  if(canonical.rows[0]?.plan_key==="test_plan"&&requestType==="renewal")throw new ApiError(409,"TEST_PLAN_NOT_RENEWABLE","Test Plan is a one-time grant and cannot be renewed.");
  const current=canonical.rows[0]?.status==="manually_deactivated"?"legacy_free":assignedPlan;
  if(requestType==="renewal"){
    if(current!==requestedPlanKey)throw new ApiError(400,"PLAN_NOT_RENEWABLE","Only your current plan can be renewed with a monthly or yearly payment request.");
    if(canonical.rows[0]?.cancel_at_period_end)throw new ApiError(409,"SUBSCRIPTION_CANCELLATION_PENDING","Reactivate the subscription before requesting renewal.");
    if(hasPendingScheduledDowngrade(canonical.rows[0]?.scheduled_downgrade_plan_key,canonical.rows[0]?.scheduled_downgrade_applied_at))throw new ApiError(409,"SUBSCRIPTION_DOWNGRADE_PENDING","Cancel the scheduled downgrade before requesting renewal.");
  } else if(current===requestedPlanKey&&!newPaidPlanAfterGrant)throw new ApiError(400,"PLAN_ALREADY_ASSIGNED","This plan is already assigned to your account.");
  else if(({legacy_free:-1,test_plan:-1,free:0,basic:1,premium:2}[requestedPlanKey]??-1)<({legacy_free:-1,test_plan:-1,free:0,basic:1,premium:2}[current]??-1))throw new ApiError(409,"DOWNGRADE_SCHEDULING_REQUIRED","Plan downgrades must be scheduled for the end of the current paid period.");
  const target=await tx.query<{amount:string;billing_period:string;monthly_checkout_enabled?:boolean;annual_checkout_enabled?:boolean}>(`SELECT price.amount,price.billing_period,plan.monthly_checkout_enabled,plan.annual_checkout_enabled FROM public.customer_plans plan JOIN public.customer_plan_prices price USING(plan_key) JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key WHERE plan.plan_key=$1 AND plan.is_active=true AND plan.is_public=true AND plan.plan_key<>'legacy_free' AND price.is_active AND price.currency='ETB' AND (version.purchasable OR (price.plan_key='free' AND price.amount=0)) AND price.billing_period IN ('monthly','annual') ORDER BY CASE price.billing_period WHEN 'annual' THEN 0 WHEN 'monthly' THEN 1 ELSE 2 END,price.updated_at DESC LIMIT 1 FOR SHARE OF plan,price,version`,[requestedPlanKey]);if(!target.rows[0])throw new ApiError(400,"PLAN_UNAVAILABLE","That plan does not have an active configured price.");
  const active=await tx.query(`SELECT id FROM public.customer_plan_change_requests WHERE customer_id=$1 AND status='awaiting_payment' FOR UPDATE`,[customerId]);if(active.rowCount)throw new ApiError(409,"ACTIVE_PLAN_CHANGE_REQUEST","You already have an active plan-change request.");
  // A new plan needs checkout open for at least one billing period. Renewals keep their current period.
  if(requestType!=="renewal"&&target.rows[0].monthly_checkout_enabled===false&&target.rows[0].annual_checkout_enabled===false)throw new ApiError(409,"PLAN_CHECKOUT_UNAVAILABLE","Checkout for this plan is not available right now.");
  // The server prices the request from the account's category; a zero price activates immediately only for Free.
  const targetQuote=await quoteCustomerPrice(tx,{customerId,planKey:requestedPlanKey,billingPeriod:target.rows[0].billing_period,defaultAmount:Number(target.rows[0].amount)});
  const id=randomUUID();
  const immediate=targetQuote.amount===0;
  if(immediate&&requestedPlanKey!=="free")throw new ApiError(409,"ZERO_PRICE_AUTO_ACTIVATION_UNSUPPORTED","Only the configured Free plan supports zero-price automatic activation.");
  const status=immediate?"approved":"awaiting_payment";
  const inserted=await tx.query<Record<string,unknown>>(`INSERT INTO public.customer_plan_change_requests(id,customer_id,current_plan_key,requested_plan_key,request_type,message,status,decided_at,decision_reason) VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $7='approved' THEN clock_timestamp() END,CASE WHEN $7='approved' THEN 'Automatically activated because the configured plan price is zero.' END) RETURNING id,current_plan_key,requested_plan_key,request_type,status,message,created_at,decided_at,decision_reason,cancelled_at,closed_at,close_reason`,[id,customerId,current,requestedPlanKey,requestType,message??null,status]);
  if(immediate){
    if(requestType!=="renewal"){
      const changed=await tx.query(`UPDATE public.customer_plan_assignments SET plan_key=$2,assigned_at=clock_timestamp(),updated_at=clock_timestamp() WHERE user_id=$1 AND plan_key=$3`,[customerId,requestedPlanKey,current]);
      if(!changed.rowCount)throw new ApiError(409,"PLAN_ASSIGNMENT_CHANGED","Your plan changed while this request was being processed.");
      await tx.query(`INSERT INTO public.customer_plan_assignment_events(customer_id,previous_plan_key,new_plan_key,actor_admin_user_id,reason,request_id) VALUES($1,$2,$3,NULL,$4,$5)`,[customerId,current,requestedPlanKey,"Automatically activated zero-price plan change.",id]);
    }
    const lifecycle=await tx.query<{subscription_state:string;subscription_started_at:Date|string|null;subscription_expires_at:Date|string|null}>("SELECT subscription_state,subscription_started_at,subscription_expires_at FROM public.customer_lifecycles WHERE customer_id=$1 FOR UPDATE",[customerId]);
    const now=new Date();const early=requestType==="renewal"&&lifecycle.rows[0]?.subscription_state==="active"&&lifecycle.rows[0].subscription_expires_at!==null&&new Date(lifecycle.rows[0].subscription_expires_at)>now;
    const started=early&&lifecycle.rows[0]?.subscription_started_at?lifecycle.rows[0].subscription_started_at:now;
    const expiry=new Date(new Date(early?lifecycle.rows[0]!.subscription_expires_at!:now).getTime());
    const expirySql=expiry;
  const configuredPeriod=target.rows[0].billing_period??"annual";
    const periodEnd=calculateBillingPeriodEnd(expirySql,configuredPeriod);
    await tx.query("UPDATE public.customer_lifecycles SET subscription_state='active',subscription_started_at=$2,subscription_expires_at=$3,updated_at=clock_timestamp() WHERE customer_id=$1",[customerId,started,periodEnd]);
    const event=await tx.query<{id:string}>(`INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,expires_at,actor_admin_user_id,plan_change_request_id,reason) VALUES($1,$2,$3,$4,$5,NULL,$6,$7) RETURNING id`,[customerId,requestedPlanKey,requestType==="renewal"?"renewed":"activated",started,periodEnd,id,"Automatically activated zero-price plan."]);
    await recordCanonicalSubscriptionPeriod(tx,{customerId,planKey:requestedPlanKey,eventId:event.rows[0]!.id,startedAt:started,endsAt:periodEnd});
    const notificationType=requestType==="renewal"?"subscription_renewed":"subscription_activated";
    await createCustomerNotificationOnce(tx,{userId:customerId,type:notificationType,title:"Plan updated",message:"Your zero-price plan change is now active.",targetPath:"/customer/subscription",sourceEventType:`subscription.notification.${notificationType}`,sourceEventId:event.rows[0]!.id});
  } else await createCustomerNotificationOnce(tx,{userId:customerId,type:"plan_payment_needed",title:"Payment needed",message:"Your plan request is ready. Submit payment to activate the requested plan.",targetPath:"/customer/subscription",sourceEventType:"plan.payment_needed",sourceEventId:id});
  return planRequest(inserted.rows[0]!);
 },getPool);
}
export async function cancelCustomerPlanChangeRequest(customerId:string,id:string,getPool:GetPool){
 return withTransaction(async tx=>{const u=await tx.query<Record<string,unknown>>(`UPDATE public.customer_plan_change_requests AS request SET status='cancelled',cancelled_at=clock_timestamp() WHERE id=$1 AND customer_id=$2 AND status='awaiting_payment' AND NOT EXISTS (SELECT 1 FROM public.customer_payment_requests payment WHERE payment.plan_change_request_id=request.id AND payment.status='pending') RETURNING ${columns},cancelled_at`,[id,customerId]);if(u.rows[0])return planRequest(u.rows[0]);const exists=await tx.query<{status:string}>(`SELECT status FROM public.customer_plan_change_requests WHERE id=$1 AND customer_id=$2`,[id,customerId]);if(!exists.rowCount)throw new ApiError(404,"PLAN_REQUEST_NOT_FOUND","The request was not found.");throw new ApiError(409,"PLAN_REQUEST_ALREADY_PROCESSED","This request cannot be cancelled after a payment has been submitted or it has already been processed.");},getPool);
}

export async function listAdminPlanRequests(filters:{status?:string;requestedPlanKey?:PlanKey;limit:number;offset:number},getPool:GetPool){const c=await getPool().connect();try{const [rows,count]=await Promise.all([c.query<Record<string,unknown>>(`SELECT ${columns},u.id customer_id,u.display_name customer_name,u.email customer_email,actor.display_name decided_by_name FROM public.customer_plan_change_requests request JOIN public.users u ON u.id=request.customer_id LEFT JOIN public.users actor ON actor.id=request.decided_by_user_id WHERE ($1::text IS NULL OR request.status=$1) AND ($2::text IS NULL OR request.requested_plan_key=$2) ORDER BY request.created_at DESC LIMIT $3 OFFSET $4`,[filters.status??null,filters.requestedPlanKey??null,filters.limit,filters.offset]),c.query<{total:string}>(`SELECT count(*)::int total FROM public.customer_plan_change_requests WHERE ($1::text IS NULL OR status=$1) AND ($2::text IS NULL OR requested_plan_key=$2)`,[filters.status??null,filters.requestedPlanKey??null])]);return{requests:rows.rows.map(r=>({...planRequest(r),customerId:String(r.customer_id),customerName:String(r.customer_name),customerEmail:String(r.customer_email)})),total:Number(count.rows[0]?.total??0),limit:filters.limit,offset:filters.offset};}finally{c.release();}}

export async function updatePlanAvailability(planKey:PlanKey,isActive:boolean,adminId:string,reason:string,getPool:GetPool){
 return withTransaction(async tx=>{
  if(planKey==="test_plan")throw new ApiError(422,"TEST_PLAN_CONFIGURATION_LOCKED","Test Plan availability is managed by its one-time grant flow.");
  if(planKey==="legacy_free"&&isActive)throw new ApiError(422,"DEFAULT_PLAN_PRIVATE","The unpaid draft plan must remain inactive.");
  const current=await tx.query<{is_active:boolean}>("SELECT is_active FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE",[planKey]);
  if(!current.rows[0])throw new ApiError(404,"PLAN_NOT_FOUND","The plan was not found.");
  if(current.rows[0].is_active===isActive)return{planKey,isActive,updated:false};
  await tx.query("UPDATE public.customer_plans SET is_active=$2 WHERE plan_key=$1",[planKey,isActive]);
  await tx.query("INSERT INTO public.customer_plan_availability_audit_events(admin_user_id,plan_key,previous_is_active,is_active,reason) VALUES($1,$2,$3,$4,$5)",[adminId,planKey,current.rows[0].is_active,isActive,reason.trim()]);
  return{planKey,isActive,updated:true};
 },getPool);
}
export async function updatePlanVisibility(planKey:PlanKey,isPublic:boolean,adminId:string,reason:string,getPool:GetPool){
 if(planKey==="test_plan")throw new ApiError(422,"TEST_PLAN_VISIBILITY_LOCKED","Test Plan must remain private and unavailable for customer purchase.");
 return withTransaction(async tx=>{if(planKey==="legacy_free"&&isPublic)throw new ApiError(422,"DEFAULT_PLAN_PRIVATE","The unpaid draft plan must remain private.");const current=await tx.query<{is_public:boolean}>("SELECT is_public FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE",[planKey]);if(!current.rows[0])throw new ApiError(404,"PLAN_NOT_FOUND","The plan was not found.");if(current.rows[0].is_public===isPublic)return{planKey,isPublic,updated:false};if(isPublic){const configured=await tx.query(`SELECT 1 FROM public.customer_plan_prices price JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable WHERE price.plan_key=$1 AND price.currency='ETB' AND price.billing_period IN ('monthly','annual') AND price.amount>0 AND price.is_active FOR SHARE OF price,version`,[planKey]);if(!configured.rows[0])throw new ApiError(422,"PLAN_PRICE_REQUIRED","Configure a valid ETB price and billing period before making this plan public.");}await tx.query("UPDATE public.customer_plans SET is_public=$2 WHERE plan_key=$1",[planKey,isPublic]);await tx.query("INSERT INTO public.customer_plan_visibility_audit_events(admin_user_id,plan_key,previous_is_public,is_public,reason) VALUES($1,$2,$3,$4,$5)",[adminId,planKey,current.rows[0].is_public,isPublic,reason.trim()]);return{planKey,isPublic,updated:true};},getPool);
}

export async function setBusinessPlusSubscription(customerId:string,action:"activate"|"deactivate",adminId:string,reason:string,getPool:GetPool,expiresAtInput?:string){
 if(String(action)==="activate")throw new ApiError(409,"WEBSITE_REQUIRED_FOR_BILLING","Administrator plan grants must target a website now; account-wide grants are reserved for preserved legacy subscriptions.");
 const note=reason.trim();if(!note)throw new ApiError(422,"BUSINESS_PLUS_REASON_REQUIRED","A reason is required for Business Plus activation changes.");
 const expiresAt=expiresAtInput?new Date(expiresAtInput):null;
 if(action==="activate"&&(!expiresAt||!Number.isFinite(expiresAt.getTime())||expiresAt.getTime()<=Date.now()))throw new ApiError(422,"BUSINESS_PLUS_EXPIRY_REQUIRED","Choose a valid expiry date and time in the future.");
 if(action==="deactivate"&&expiresAtInput)throw new ApiError(422,"BUSINESS_PLUS_EXPIRY_IMMUTABLE","An assigned Business Plus expiry cannot be changed.");
 return withTransaction(async tx=>{
  const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]);if(!admin.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
  if(action==="activate"){
   const future=await tx.query<{valid:boolean}>("SELECT $1::timestamptz>clock_timestamp() AS valid",[expiresAt]);
   if(!future.rows[0]?.valid)throw new ApiError(422,"BUSINESS_PLUS_EXPIRY_INVALID","The Business Plus expiry must be in the future.");
  }
  const assignment=await tx.query<{plan_key:string}>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1 FOR UPDATE",[customerId]);const current=assignment.rows[0]?.plan_key;if(!current)throw new ApiError(404,"CUSTOMER_PLAN_NOT_FOUND","The customer's current plan could not be found.");
  const life=await tx.query<{subscription_state:string;subscription_started_at:Date|string|null}>("SELECT subscription_state,subscription_started_at FROM public.customer_lifecycles WHERE customer_id=$1 FOR UPDATE",[customerId]);const state=life.rows[0];if(!state)throw new ApiError(404,"CUSTOMER_NOT_FOUND","The customer lifecycle was not found.");
  if(action==="deactivate"){
   if(current!=="premium")throw new ApiError(409,"BUSINESS_PLUS_NOT_ASSIGNED","Only an account assigned to Business Plus can be deactivated here.");
   const manualGrant=await tx.query<{id:string}>(`SELECT period.id FROM public.customer_subscriptions subscription
     JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id
     JOIN public.customer_subscription_events event ON event.id=period.source_event_id
     WHERE subscription.customer_id=$1 AND subscription.plan_key='premium' AND period.source_kind='manual'
       AND event.event_type IN ('business_plus_activated','business_plus_reactivated') AND event.actor_admin_user_id IS NOT NULL`,[customerId]);
   if(!manualGrant.rowCount)throw new ApiError(409,"BUSINESS_PLUS_NOT_ADMIN_GRANTED","Only an administrator-granted Business Plus assignment can be deactivated here.");
   if(state.subscription_state==="manually_deactivated")return{customerId,planKey:"premium",subscriptionState:"manually_deactivated",updated:false};
   if(!["active","grace","expired"].includes(state.subscription_state))throw new ApiError(409,"BUSINESS_PLUS_NOT_ACTIVE","Business Plus is not currently assigned in a deactivatable lifecycle state.");
   await tx.query("UPDATE public.customer_lifecycles SET subscription_state='manually_deactivated',updated_at=clock_timestamp() WHERE customer_id=$1",[customerId]);
   await tx.query("UPDATE public.customer_subscriptions SET status='manually_deactivated',updated_at=clock_timestamp() WHERE customer_id=$1 AND website_id IS NULL",[customerId]);
   const event=await tx.query<{id:string;occurred_at:Date|string}>("INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,actor_admin_user_id,reason) VALUES($1,'premium','business_plus_deactivated',$2,$3,$4) RETURNING id,occurred_at",[customerId,state.subscription_started_at,adminId,note.slice(0,500)]);
   await tx.query(`INSERT INTO public.customer_subscription_event_period_links(event_id,period_id,customer_id,plan_key)
     SELECT $1,current_period_id,$2,'premium' FROM public.customer_subscriptions WHERE customer_id=$2 AND website_id IS NULL AND current_period_id IS NOT NULL
     ON CONFLICT(event_id) DO NOTHING`,[event.rows[0]!.id,customerId]);
   await createCustomerNotificationOnce(tx,{userId:customerId,type:"business_plus_deactivated",title:"Business Plus deactivated",message:"An administrator deactivated Business Plus for your account. Contact support if you need help.",targetPath:"/customer/subscription",sourceEventType:"subscription.business_plus_deactivated",sourceEventId:event.rows[0]!.id});
   return{customerId,planKey:"premium",subscriptionState:"manually_deactivated",updated:true};
  }
  const priorGrant=await getAdminBusinessPlusGrantStatus(tx,customerId);
  if(priorGrant?.hasAdminGrant)throw new ApiError(409,"BUSINESS_PLUS_ADMIN_GRANT_EXISTS","This customer already has an administrator-granted Business Plus record. Its original expiry cannot be replaced.");
  if(current==="premium"&&state.subscription_state==="active")throw new ApiError(409,"BUSINESS_PLUS_ALREADY_ACTIVE","Business Plus is already assigned. Its expiry cannot be replaced.");
  if(current!=="premium"){
   await tx.query("UPDATE public.customer_plan_assignments SET plan_key='premium',assigned_at=clock_timestamp(),updated_at=clock_timestamp() WHERE user_id=$1",[customerId]);
   await tx.query("INSERT INTO public.customer_plan_assignment_events(customer_id,previous_plan_key,new_plan_key,actor_admin_user_id,reason) VALUES($1,$2,'premium',$3,$4)",[customerId,current,adminId,note.slice(0,500)]);
  }
  const schedule=await tx.query<{plan_key:string;scheduled_downgrade_plan_key:string|null;scheduled_downgrade_effective_at:Date|string|null;scheduled_downgrade_applied_at:Date|string|null}>("SELECT plan_key,scheduled_downgrade_plan_key,scheduled_downgrade_effective_at,scheduled_downgrade_applied_at FROM public.customer_subscriptions WHERE customer_id=$1 AND website_id IS NULL FOR UPDATE",[customerId]);
  if(schedule.rows[0]&&hasPendingScheduledDowngrade(schedule.rows[0].scheduled_downgrade_plan_key,schedule.rows[0].scheduled_downgrade_applied_at)){
   await tx.query(`UPDATE public.customer_subscriptions SET scheduled_downgrade_plan_key=NULL,scheduled_downgrade_configuration_version_id=NULL,
     scheduled_downgrade_price_version_id=NULL,scheduled_downgrade_billing_period=NULL,scheduled_downgrade_effective_at=NULL,
     updated_at=clock_timestamp() WHERE customer_id=$1 AND website_id IS NULL`,[customerId]);
   await tx.query(`INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,expires_at,actor_admin_user_id,reason)
     VALUES($1,$2,'downgrade_cancelled',$3,$4,$5,$6)`,[customerId,schedule.rows[0].plan_key,state.subscription_started_at,schedule.rows[0].scheduled_downgrade_effective_at,adminId,`Pending scheduled downgrade cancelled because Business Plus was granted: ${note}`.slice(0,500)]);
  }
  const grantTime=await tx.query<{granted_at:Date|string}>("SELECT clock_timestamp() AS granted_at");
  const convertedTrial=await tx.query<{trial_started_at:Date|string;trial_expires_at:Date|string;trial_duration_seconds:number;trial_plan_key:string|null;trial_configuration_version_id:string|null;trial_ended_at:Date|string;action:string}>(
   `UPDATE public.customer_lifecycles SET trial_state='expired',
      trial_ended_at=CASE WHEN trial_expires_at<=$2 THEN trial_expires_at ELSE $2 END,updated_at=clock_timestamp()
    WHERE customer_id=$1 AND trial_state='active'
    RETURNING trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_ended_at,
      CASE WHEN trial_expires_at<=$2 THEN 'expired' ELSE 'converted' END AS action`,[customerId,grantTime.rows[0]!.granted_at]);
  const endedTrial=convertedTrial.rows[0];
  if(endedTrial)await tx.query(
   `INSERT INTO public.customer_trial_audit_events(customer_id,admin_user_id,action,trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_ended_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[customerId,adminId,endedTrial.action,endedTrial.trial_started_at,endedTrial.trial_expires_at,endedTrial.trial_duration_seconds,endedTrial.trial_plan_key,endedTrial.trial_configuration_version_id,endedTrial.trial_ended_at]);
  const verified=await tx.query<{started_at:Date|string}>("UPDATE public.customer_lifecycles SET subscription_state='active',subscription_started_at=$3,subscription_expires_at=$2,updated_at=clock_timestamp() WHERE customer_id=$1 RETURNING subscription_started_at AS started_at",[customerId,expiresAt,grantTime.rows[0]!.granted_at]);
  const eventType=state.subscription_state==="manually_deactivated"?"business_plus_reactivated":"business_plus_activated";
  const event=await tx.query<{id:string}>("INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,expires_at,actor_admin_user_id,reason) VALUES($1,'premium',$2,$3,$4,$5,$6) RETURNING id",[customerId,eventType,verified.rows[0]!.started_at,expiresAt,adminId,note.slice(0,500)]);
  await recordCanonicalSubscriptionPeriod(tx,{customerId,planKey:"premium",eventId:event.rows[0]!.id,startedAt:verified.rows[0]!.started_at,endsAt:expiresAt});
  await createCustomerNotificationOnce(tx,{userId:customerId,type:eventType,title:eventType==="business_plus_reactivated"?"Business Plus reactivated":"Business Plus activated",message:eventType==="business_plus_reactivated"?"An administrator reactivated Business Plus for your account.":"An administrator activated Business Plus for your account.",targetPath:"/customer/subscription",sourceEventType:`subscription.${eventType}`,sourceEventId:event.rows[0]!.id});
  return{customerId,planKey:"premium",subscriptionState:"active",updated:true};
 },getPool);
}
export async function listAdminAssignments(filters:{q?:string;planKey?:PlanKey;limit:number;offset:number},getPool:GetPool){const c=await getPool().connect();try{const values=[filters.q?`%${filters.q}%`:null,filters.planKey??null,filters.limit,filters.offset];const [rows,count]=await Promise.all([c.query<Record<string,unknown>>(`SELECT u.id customer_id,u.display_name customer_name,u.email customer_email,a.plan_key,p.display_name plan_name,a.assigned_at,a.updated_at,
    CASE WHEN lifecycle.subscription_state='awaiting_payment' AND lifecycle.trial_state='active' AND lifecycle.trial_expires_at>clock_timestamp() THEN 'trial'
      WHEN lifecycle.subscription_state IN ('awaiting_payment','active','grace','expired','cancelled','manually_deactivated') THEN lifecycle.subscription_state ELSE NULL END subscription_status,
    lifecycle.subscription_started_at,lifecycle.subscription_expires_at
    FROM public.customer_plan_assignments a JOIN public.users u ON u.id=a.user_id JOIN public.customer_plans p ON p.plan_key=a.plan_key
    LEFT JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=a.user_id
    WHERE ($1::text IS NULL OR u.display_name ILIKE $1 OR u.email ILIKE $1) AND ($2::text IS NULL OR a.plan_key=$2) ORDER BY u.display_name LIMIT $3 OFFSET $4`,values),c.query<{total:string}>(`SELECT count(*)::int total FROM public.customer_plan_assignments a JOIN public.users u ON u.id=a.user_id WHERE ($1::text IS NULL OR u.display_name ILIKE $1 OR u.email ILIKE $1) AND ($2::text IS NULL OR a.plan_key=$2)`,values.slice(0,2))]);return{customers:rows.rows.map(r=>({customerId:String(r.customer_id),customerName:String(r.customer_name),customerEmail:String(r.customer_email),planKey:r.plan_key,planName:String(r.plan_name),assignedAt:iso(r.assigned_at as Date|string)!,updatedAt:iso(r.updated_at as Date|string)!,subscriptionStatus:r.subscription_status==null?null:String(r.subscription_status),subscriptionStartedAt:r.subscription_started_at==null?null:iso(r.subscription_started_at as Date|string)!,subscriptionExpiresAt:r.subscription_expires_at==null?null:iso(r.subscription_expires_at as Date|string)!})),total:Number(count.rows[0]?.total??0),limit:filters.limit,offset:filters.offset};}finally{c.release();}}

export async function listCustomerPlanHistory(customerId:string,getPool:GetPool){const c=await getPool().connect();try{const r=await c.query<Record<string,unknown>>(`SELECT event.id,event.customer_id,event.previous_plan_key,event.new_plan_key,actor.display_name actor_name,event.reason,event.request_id,event.occurred_at FROM public.customer_plan_assignment_events event LEFT JOIN public.users actor ON actor.id=event.actor_admin_user_id WHERE event.customer_id=$1 ORDER BY event.occurred_at DESC LIMIT 100`,[customerId]);return{events:r.rows.map(e=>({id:String(e.id),customerId:String(e.customer_id),previousPlanKey:e.previous_plan_key,newPlanKey:e.new_plan_key,actorName:e.actor_name===null?null:String(e.actor_name),reason:String(e.reason),requestId:e.request_id===null?null:String(e.request_id),occurredAt:iso(e.occurred_at as Date|string)!}))};}finally{c.release();}}

export async function listActivePlanPrices(getPool:GetPool){
 const c=await getPool().connect();
 try{
  const r=await c.query<Record<string,unknown>>(`SELECT price.plan_key,price.currency,price.billing_period,price.amount,
    promo.id promotion_id,promo.name promotion_name,promo.percentage promotion_percentage,promo.starts_at promotion_starts_at,promo.ends_at promotion_ends_at,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',scheduled.id,'name',scheduled.name,'percentage',scheduled.percentage,'startsAt',scheduled.starts_at,'endsAt',scheduled.ends_at) ORDER BY scheduled.starts_at)
      FROM public.customer_plan_promotions scheduled
      WHERE scheduled.plan_key=price.plan_key AND scheduled.is_active AND scheduled.starts_at>clock_timestamp() AND scheduled.ends_at>clock_timestamp()
        AND (scheduled.billing_period='both' OR scheduled.billing_period=price.billing_period)
        AND price.billing_period IN ('monthly','annual')), '[]'::jsonb) upcoming_promotions
    FROM public.customer_plan_prices price
    JOIN public.customer_plans plan USING(plan_key)
    JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable
    LEFT JOIN LATERAL (SELECT id,name,percentage,starts_at,ends_at FROM public.customer_plan_promotions
      WHERE plan_key=price.plan_key AND is_active AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp()
        AND (billing_period='both' OR billing_period=price.billing_period) AND price.billing_period IN ('monthly','annual')
      ORDER BY starts_at DESC LIMIT 1) promo ON true
    WHERE price.is_active AND plan.is_active AND plan.is_public AND price.amount>0 AND price.currency='ETB'
      AND price.billing_period IN ('monthly','annual')
    ORDER BY price.plan_key,price.currency,price.billing_period`);
  return r.rows.map(p=>{
   const amount=Number(p.amount);
   const planKey=p.plan_key as PlanKey;
   const billingPeriod=String(p.billing_period);
   const percentage=p.promotion_percentage==null?null:Number(p.promotion_percentage);
   const activeDiscount=percentage===null?null:calculatePercentageDiscount(amount,percentage);
   const upcoming=(Array.isArray(p.upcoming_promotions)?p.upcoming_promotions:[]).map((item)=>{
    const scheduled=item as Record<string,unknown>;
    return{id:String(scheduled.id),name:String(scheduled.name),planKey,billingPeriod,status:"scheduled" as const,percentage:Number(scheduled.percentage),baseAmount:amount,startsAt:iso(scheduled.startsAt as Date|string)!,endsAt:iso(scheduled.endsAt as Date|string)!};
   });
   return{planKey,currency:String(p.currency).trim(),billingPeriod,amount,
    ...(percentage===null?{}:{promotion:{id:String(p.promotion_id),name:String(p.promotion_name),planKey,billingPeriod,status:"active" as const,percentage,baseAmount:amount,discountAmount:activeDiscount!.discountAmount,finalAmount:activeDiscount!.finalAmount,startsAt:iso(p.promotion_starts_at as Date|string)!,endsAt:iso(p.promotion_ends_at as Date|string)!}}),
    ...(upcoming.length?{upcomingPromotions:upcoming}:{})};
  });
 }finally{c.release();}
}
export async function listAdminPlanPrices(getPool:GetPool){const c=await getPool().connect();try{const plans=await c.query<Record<string,unknown>>(`SELECT plan_key,display_name,is_active,is_public,(SELECT count(*)::int FROM public.customer_plan_assignments a WHERE a.plan_key=p.plan_key) assignment_count FROM public.customer_plans p WHERE plan_key NOT IN ('legacy_free','test_plan') ORDER BY CASE plan_key WHEN 'free' THEN 1 WHEN 'basic' THEN 2 ELSE 3 END`);const prices=await c.query<Record<string,unknown>>(`SELECT id,plan_key,currency,billing_period,amount,is_active,yearly_price_mode,monthly_premium,created_at,updated_at FROM public.customer_plan_prices WHERE plan_key NOT IN ('legacy_free','test_plan') ORDER BY plan_key,currency,billing_period`);const audit=await c.query<Record<string,unknown>>(`SELECT id,admin_user_id,action_type,plan_key,previous_value,new_value,reason,occurred_at FROM public.customer_plan_pricing_audit_events ORDER BY occurred_at DESC LIMIT 100`);const availabilityAudit=await c.query<Record<string,unknown>>(`SELECT id,admin_user_id,plan_key,previous_is_active,is_active,reason,occurred_at FROM public.customer_plan_availability_audit_events ORDER BY occurred_at DESC LIMIT 100`);const visibilityAudit=await c.query<Record<string,unknown>>(`SELECT id,admin_user_id,plan_key,previous_is_public,is_public,reason,occurred_at FROM public.customer_plan_visibility_audit_events ORDER BY occurred_at DESC LIMIT 100`);return{plans:plans.rows.map(p=>({planKey:p.plan_key,displayName:String(p.display_name),isActive:Boolean(p.is_active),isPublic:Boolean(p.is_public),assignmentCount:Number(p.assignment_count)})),prices:prices.rows.map(p=>({id:String(p.id),planKey:p.plan_key,currency:String(p.currency).trim(),billingPeriod:String(p.billing_period),amount:Number(p.amount),isActive:Boolean(p.is_active),yearlyPriceMode:p.billing_period==='annual'?(p.yearly_price_mode??'manual'):null,monthlyPremium:p.monthly_premium==null?null:Number(p.monthly_premium),createdAt:iso(p.created_at as Date|string)!,updatedAt:iso(p.updated_at as Date|string)!})),audit:[...audit.rows.map(a=>({id:String(a.id),adminUserId:String(a.admin_user_id),action:a.action_type,planKey:a.plan_key,previousValue:a.previous_value,newValue:a.new_value,reason:String(a.reason),occurredAt:iso(a.occurred_at as Date|string)!})),...availabilityAudit.rows.map(a=>({id:String(a.id),adminUserId:String(a.admin_user_id),action:"availability_updated",planKey:a.plan_key,previousValue:{isActive:a.previous_is_active},newValue:{isActive:a.is_active},reason:String(a.reason),occurredAt:iso(a.occurred_at as Date|string)!})),...visibilityAudit.rows.map(a=>({id:String(a.id),adminUserId:String(a.admin_user_id),action:"visibility_updated",planKey:a.plan_key,previousValue:{isPublic:a.previous_is_public},newValue:{isPublic:a.is_public},reason:String(a.reason),occurredAt:iso(a.occurred_at as Date|string)!}))].sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)).slice(0,100)};}finally{c.release();}}

export async function configureRecurringPlanPrices(planKey:Exclude<PlanKey,"legacy_free"|"test_plan">,input:{yearlyAmount:number;monthlyAmount:number;priceActive:boolean;reason:string},actorId:string,getPool:GetPool){
 if(!Number.isFinite(input.yearlyAmount)||input.yearlyAmount<=0||!Number.isInteger(input.yearlyAmount*100)||!Number.isFinite(input.monthlyAmount)||input.monthlyAmount<=0||!Number.isInteger(input.monthlyAmount*100))throw new ApiError(422,"PLAN_PRICE_INVALID","Enter positive monthly and annual ETB prices with at most two decimal places.");
 return withTransaction(async tx=>{
  await tx.query("SELECT plan_key FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE",[planKey]);
  const old=await tx.query<Record<string,unknown>>("SELECT id,plan_key,currency,billing_period,amount,is_active,yearly_price_mode,monthly_premium FROM public.customer_plan_prices WHERE plan_key=$1 AND currency='ETB' AND billing_period IN ('monthly','annual') AND is_active FOR UPDATE",[planKey]);
  for(const row of old.rows){await tx.query("UPDATE public.customer_plan_prices SET is_active=false,updated_by_user_id=$2,updated_at=clock_timestamp() WHERE id=$1",[row.id,actorId]);await tx.query("INSERT INTO public.customer_plan_pricing_audit_events(admin_user_id,action_type,plan_key,price_id,previous_value,new_value,reason) VALUES($1,'updated',$2,$3,$4::jsonb,$5::jsonb,$6)",[actorId,planKey,row.id,JSON.stringify(row),JSON.stringify({...row,is_active:false}),input.reason.trim()]);}
  const amounts=[{period:"monthly",amount:input.monthlyAmount},{period:"annual",amount:input.yearlyAmount}];
  const saved=[];
  for(const item of amounts){const inserted=await tx.query<Record<string,unknown>>("INSERT INTO public.customer_plan_prices(plan_key,currency,billing_period,amount,is_active,yearly_price_mode,monthly_premium,created_by_user_id,updated_by_user_id) VALUES($1,'ETB',$2,$3,$4,'manual',NULL,$5,$5) RETURNING id,plan_key,currency,billing_period,amount,is_active,yearly_price_mode,monthly_premium,created_at,updated_at",[planKey,item.period,item.amount,input.priceActive,actorId]);const row=inserted.rows[0]!;await appendPriceVersion(tx,{id:String(row.id),plan_key:planKey,currency:"ETB",billing_period:item.period,amount:row.amount as number|string,is_active:Boolean(row.is_active),monthly_premium:null});const value={id:String(row.id),planKey,currency:String(row.currency).trim(),billingPeriod:String(row.billing_period),amount:Number(row.amount),isActive:Boolean(row.is_active),yearlyPriceMode:item.period==="annual"?"manual" as const:null,monthlyPremium:null,createdAt:iso(row.created_at as Date|string)!,updatedAt:iso(row.updated_at as Date|string)!};saved.push(value);await tx.query("INSERT INTO public.customer_plan_pricing_audit_events(admin_user_id,action_type,plan_key,price_id,previous_value,new_value,reason) VALUES($1,'created',$2,$3,NULL,$4::jsonb,$5)",[actorId,planKey,row.id,JSON.stringify(value),input.reason.trim()]);}
  return{planKey,prices:saved};
 },getPool);
}
/** Replaces a commercial plan's active price without rewriting any historical price rows. */
export async function configureAdminPlan(planKey:Exclude<PlanKey,"legacy_free"|"test_plan">,input:{amount:number;currency:"ETB";billingPeriod:"annual"|"manual";priceActive:boolean;planActive:boolean;isPublic:boolean;reason:string},actorId:string,getPool:GetPool){
  if(planKey!=="premium")throw new ApiError(422,"FIXED_PREMIUM_PRICING_REQUIRED","Configure Essential and Professional through recurring pricing so yearly price and calculated monthly price stay in sync.");
 return withTransaction(async tx=>{
  const plan=await tx.query<{display_name:string;is_active:boolean;is_public:boolean}>("SELECT display_name,is_active,is_public FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE",[planKey]);
  const current=plan.rows[0];if(!current)throw new ApiError(404,"PLAN_NOT_FOUND","The commercial plan was not found.");
  if(input.billingPeriod==="manual")throw new ApiError(422,"PLAN_MANUAL_BILLING_UNSUPPORTED","New manual billing prices are no longer supported. Configure recurring monthly and annual prices instead.");
  if(input.currency!=="ETB"||input.billingPeriod!=="annual"||!Number.isFinite(input.amount)||input.amount<=0||!Number.isInteger(input.amount*100))throw new ApiError(422,"PLAN_PRICE_TERMS_INVALID","This plan requires a valid positive ETB annual price.");
  if(input.planActive&&!input.priceActive)throw new ApiError(422,"PLAN_PRICE_REQUIRED","A plan must have an active valid price before it can be active.");
  const oldPrices=await tx.query<Record<string,unknown>>("SELECT id,plan_key,currency,billing_period,amount,is_active,created_at,updated_at FROM public.customer_plan_prices WHERE plan_key=$1 AND is_active FOR UPDATE",[planKey]);
  for(const old of oldPrices.rows){
    await tx.query("UPDATE public.customer_plan_prices SET is_active=false,updated_by_user_id=$2,updated_at=clock_timestamp() WHERE id=$1",[old.id,actorId]);
    await tx.query("INSERT INTO public.customer_plan_pricing_audit_events(admin_user_id,action_type,plan_key,price_id,previous_value,new_value,reason) VALUES($1,'updated',$2,$3,$4::jsonb,$5::jsonb,$6)",[actorId,planKey,old.id,JSON.stringify(old),JSON.stringify({...old,is_active:false,updated_by_user_id:actorId}),input.reason.trim()]);
  }
  const saved=await tx.query<Record<string,unknown>>("INSERT INTO public.customer_plan_prices(plan_key,currency,billing_period,amount,is_active,created_by_user_id,updated_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$6) RETURNING id,plan_key,currency,billing_period,amount,is_active,created_at,updated_at",[planKey,input.currency,input.billingPeriod,input.amount,input.priceActive,actorId]);
  const row=saved.rows[0]!;
  await appendPriceVersion(tx,{id:String(row.id),plan_key:planKey,currency:String(row.currency),billing_period:String(row.billing_period),amount:row.amount as number|string,is_active:Boolean(row.is_active)});
  const price={id:String(row.id),planKey,currency:String(row.currency).trim(),billingPeriod:String(row.billing_period),amount:Number(row.amount),isActive:Boolean(row.is_active),createdAt:iso(row.created_at as Date|string)!,updatedAt:iso(row.updated_at as Date|string)!};
  await tx.query("INSERT INTO public.customer_plan_pricing_audit_events(admin_user_id,action_type,plan_key,price_id,previous_value,new_value,reason) VALUES($1,'created',$2,$3,NULL,$4::jsonb,$5)",[actorId,planKey,price.id,JSON.stringify(price),input.reason.trim()]);
  if(current.is_active!==input.planActive){await tx.query("UPDATE public.customer_plans SET is_active=$2 WHERE plan_key=$1",[planKey,input.planActive]);await tx.query("INSERT INTO public.customer_plan_availability_audit_events(admin_user_id,plan_key,previous_is_active,is_active,reason) VALUES($1,$2,$3,$4,$5)",[actorId,planKey,current.is_active,input.planActive,input.reason.trim()]);}
  if(current.is_public!==input.isPublic){await tx.query("UPDATE public.customer_plans SET is_public=$2 WHERE plan_key=$1",[planKey,input.isPublic]);await tx.query("INSERT INTO public.customer_plan_visibility_audit_events(admin_user_id,plan_key,previous_is_public,is_public,reason) VALUES($1,$2,$3,$4,$5)",[actorId,planKey,current.is_public,input.isPublic,input.reason.trim()]);}
  return{planKey,displayName:current.display_name,isActive:input.planActive,isPublic:input.isPublic,price};
 },getPool);
}

export async function saveAdminPlanPrice(input:{planKey:PlanKey;currency:string;billingPeriod:string;amount:number;isActive:boolean;reason:string},actorId:string,id:string|undefined,getPool:GetPool){return withTransaction(async tx=>{const before=id?await tx.query<Record<string,unknown>>(`SELECT id,plan_key,currency,billing_period,amount,is_active,created_at,updated_at FROM public.customer_plan_prices WHERE id=$1 FOR UPDATE`,[id]):{rows:[]};if(id&&!before.rows[0])throw new ApiError(404,"PLAN_PRICE_NOT_FOUND","The price configuration was not found.");const planKey=(before.rows[0]?.plan_key??input.planKey) as PlanKey;if(planKey==="test_plan")throw new ApiError(422,"TEST_PLAN_PRICE_LOCKED","Test Plan is free and cannot have a payment price.");if(planKey==="free"||planKey==="basic")throw new ApiError(422,"FIXED_PREMIUM_PRICING_REQUIRED","Configure Essential and Professional through recurring pricing so monthly prices use the fixed premium calculation.");if(planKey==="legacy_free"||!Number.isFinite(input.amount)||input.amount<=0||!Number.isInteger(input.amount*100))throw new ApiError(422,"PLAN_PRICE_INVALID","Commercial plan prices must be positive and have at most two decimal places.");if(input.currency!=="ETB"||!(input.billingPeriod==="monthly"||input.billingPeriod==="annual"))throw new ApiError(422,"PLAN_PRICE_TERMS_INVALID","Commercial plans require ETB monthly or annual pricing. Manual billing is not supported for new prices.");if(!/^[A-Z]{3}$/u.test(input.currency)||!/^[a-z][a-z0-9_-]{1,31}$/u.test(input.billingPeriod))throw new ApiError(422,"PLAN_PRICE_TERMS_INVALID","Currency or billing period is invalid.");const saved=id?await tx.query<Record<string,unknown>>(`UPDATE public.customer_plan_prices SET currency=$2,billing_period=$3,amount=$4,is_active=$5,updated_by_user_id=$6,updated_at=clock_timestamp() WHERE id=$1 RETURNING id,plan_key,currency,billing_period,amount,is_active,created_at,updated_at`,[id,input.currency,input.billingPeriod,input.amount,input.isActive,actorId]):await tx.query<Record<string,unknown>>(`INSERT INTO public.customer_plan_prices(plan_key,currency,billing_period,amount,is_active,created_by_user_id,updated_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$6) RETURNING id,plan_key,currency,billing_period,amount,is_active,created_at,updated_at`,[input.planKey,input.currency,input.billingPeriod,input.amount,input.isActive,actorId]);const row=saved.rows[0]!;await appendPriceVersion(tx,{id:String(row.id),plan_key:planKey,currency:String(row.currency),billing_period:String(row.billing_period),amount:row.amount as number|string,is_active:Boolean(row.is_active)});const value={id:String(row.id),planKey:row.plan_key as PlanKey,currency:String(row.currency).trim(),billingPeriod:String(row.billing_period),amount:Number(row.amount),isActive:row.is_active,createdAt:iso(row.created_at as Date|string)!,updatedAt:iso(row.updated_at as Date|string)!};await tx.query(`INSERT INTO public.customer_plan_pricing_audit_events(admin_user_id,action_type,plan_key,price_id,previous_value,new_value,reason) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,[actorId,id?"updated":"created",value.planKey,value.id,before.rows[0]?JSON.stringify(before.rows[0]):null,JSON.stringify(value),input.reason]);return value;},getPool);}
