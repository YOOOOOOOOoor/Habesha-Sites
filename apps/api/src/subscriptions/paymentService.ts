import { randomUUID } from "node:crypto";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { formatCustomerUtcDate } from "../customers/notificationContent.js";
import { createCustomerNotificationOnce } from "../customers/createCustomerNotification.js";
import type { MediaStorage } from "../media/mediaStorage.js";
import { inspectImage } from "../media/imageValidation.js";
import { PaymentPricingSnapshotSchema, type PaymentMethodSchema } from "@habesha/contracts";
import type { z } from "zod";
import { recordCanonicalSubscriptionPeriod } from "./subscriptionPeriodService.js";
import { calculateBillingPeriodEnd } from "./billingPeriod.js";
import { calculatePercentageDiscount } from "./pricingPromotionService.js";
import { hasPendingScheduledDowngrade } from "./subscriptionControlState.js";
import { getAdminBusinessPlusGrantStatus, isAdminBusinessPlusGrantInPaidWindow } from "./adminBusinessPlusGrant.js";
import { isCheckoutPeriodEnabled, quoteCustomerPrice, readAccountCategory, readCategoryPrices, selectEffectiveAmount } from "./accountCategoryService.js";
import { activateWebsiteSubscription } from "./websiteBillingService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
export const MAX_PAYMENT_RECEIPT_BYTES = 5 * 1024 * 1024;
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;
const iso = (value: Date | string) => new Date(value).toISOString();

export function calculateSubscriptionActivationTimeline(lifecycle:{subscription_state:string;subscription_started_at:Date|string|null;subscription_expires_at:Date|string|null},requestType:"plan_change"|"renewal",planKey:string,verifiedAt:Date,billingPeriod="annual") {
  const expiry=lifecycle.subscription_expires_at===null?null:new Date(lifecycle.subscription_expires_at);
  const renewalWithinGrace=requestType==="renewal"&&(lifecycle.subscription_state==="active"||lifecycle.subscription_state==="grace")&&expiry!==null&&expiry.getTime()+168*60*60*1000>verifiedAt.getTime();
  const immediateUpgrade=requestType==="plan_change"&&lifecycle.subscription_state==="active"&&expiry!==null&&expiry>verifiedAt;
  const periodStartedAt=renewalWithinGrace?expiry!:verifiedAt;
  const subscriptionStartedAt=(renewalWithinGrace||immediateUpgrade)&&lifecycle.subscription_started_at!==null?new Date(lifecycle.subscription_started_at):verifiedAt;
  const expiresAt=immediateUpgrade?expiry!:calculateBillingPeriodEnd(periodStartedAt,billingPeriod);
  return {periodStartedAt,subscriptionStartedAt,expiresAt,renewalWithinGrace,immediateUpgrade,eventType:immediateUpgrade?"upgraded":requestType==="renewal"?"renewed":"activated"};
}

function payment(row: Record<string, unknown>) {
  return {
    id: String(row.id), planChangeRequestId: String(row.plan_change_request_id), ...(row.website_id===undefined?{}:{websiteId:row.website_id===null?null:String(row.website_id)}), planKey: row.plan_key,
    priceId: String(row.price_id), billingPeriod: String(row.billing_period), amount: Number(row.amount),
    currency: String(row.currency).trim(), method: row.method, transactionReference: row.transaction_reference,
    receiptId: String(row.receipt_id), status: row.status, submittedAt: iso(row.submitted_at as Date | string),
    reviewedBy: row.reviewed_by_user_id === null ? null : String(row.reviewed_by_user_id),
    reviewedAt: row.reviewed_at === null ? null : iso(row.reviewed_at as Date | string),
    rejectionReason: row.rejection_reason === null ? null : String(row.rejection_reason),
    ...(row.request_type === undefined ? {} : { requestType: row.request_type }),
    ...(row.pricing_snapshot === undefined ? {} : { pricingSnapshot: row.pricing_snapshot === null ? null : PaymentPricingSnapshotSchema.safeParse(row.pricing_snapshot).success ? row.pricing_snapshot : null }),
    ...(row.account_category_key === undefined ? {} : { accountCategoryKey: row.account_category_key === null ? null : String(row.account_category_key) }),
    ...(row.subscription_period_started_at == null ? {} : { subscriptionPeriod: {
      startedAt: iso(row.subscription_period_started_at as Date | string),
      endsAt: row.subscription_period_ends_at == null ? null : iso(row.subscription_period_ends_at as Date | string),
      planKey: row.subscription_period_plan_key,
      billingPeriod: row.subscription_period_billing_period == null ? null : String(row.subscription_period_billing_period),
    } }),
  };
}

export async function listAvailablePaymentAccounts(getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>(
      "SELECT method, account_holder, account_number, phone_number, instructions, is_active, updated_at FROM public.payment_accounts WHERE is_active ORDER BY method",
    );
    return { accounts: result.rows.map((row) => ({ method: row.method, accountHolder: row.account_holder, accountNumber: row.account_number, phoneNumber: row.phone_number, instructions: row.instructions, isActive: row.is_active, updatedAt: iso(row.updated_at as Date | string) })) };
  } finally { client.release(); }
}

/** Prices a customer can pay. With a customerId, amounts are the server's price for that account's category. */
export async function listCustomerPaymentPrices(getPool: GetPool, customerId?: string) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>(
      `SELECT price.id,price.plan_key,price.currency,price.billing_period,price.amount,plan.monthly_checkout_enabled,plan.annual_checkout_enabled,promo.id promotion_id,promo.name promotion_name,promo.percentage promotion_percentage,promo.starts_at promotion_starts_at,promo.ends_at promotion_ends_at
       FROM public.customer_plan_prices price
       JOIN public.customer_plans plan USING(plan_key)
       JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable
       LEFT JOIN LATERAL (SELECT id,name,percentage,starts_at,ends_at FROM public.customer_plan_promotions WHERE plan_key=price.plan_key AND is_active AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp() AND (billing_period='both' OR billing_period=price.billing_period) AND price.billing_period IN ('monthly','annual') ORDER BY starts_at DESC LIMIT 1) promo ON true
       WHERE price.is_active AND plan.is_active AND plan.is_public AND price.amount > 0 AND price.currency='ETB'
         AND price.billing_period IN ('monthly','annual')
       ORDER BY price.plan_key,price.currency,price.billing_period,price.id`,
    );
    const account = customerId ? await readAccountCategory(client, customerId) : null;
    const accountCategoryKey = account?.categoryKey ?? null;
    const categoryPrices = accountCategoryKey ? await readCategoryPrices(client, accountCategoryKey) : new Map<string, { id: string; amount: number | null }>();
    return { prices: result.rows.map((row) => {const defaultAmount=Number(row.amount);const effective=selectEffectiveAmount(defaultAmount,categoryPrices.get(`${String(row.plan_key)}:${String(row.billing_period)}`)?.amount);const amount=effective.amount;const quoteFields=customerId?{defaultAmount,accountCategoryKey,priceSource:effective.priceSource,checkoutAvailable:isCheckoutPeriodEnabled(row,String(row.billing_period))}:{};const percentage=row.promotion_percentage==null?null:Number(row.promotion_percentage);const discount=percentage===null?{discountAmount:0,finalAmount:amount}:calculatePercentageDiscount(amount,percentage);return{id:String(row.id),planKey:row.plan_key,currency:String(row.currency).trim(),billingPeriod:String(row.billing_period),amount,...quoteFields,...(percentage===null?{}:{promotion:{id:String(row.promotion_id),name:String(row.promotion_name),percentage,discountAmount:discount.discountAmount,finalAmount:discount.finalAmount,startsAt:iso(row.promotion_starts_at as Date|string),endsAt:iso(row.promotion_ends_at as Date|string)}})};}) };
  } finally { client.release(); }
}

export async function listAdminPaymentAccounts(getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>("SELECT method, account_holder, account_number, phone_number, instructions, is_active, updated_at FROM public.payment_accounts ORDER BY method");
    return { accounts: result.rows.map((row) => ({ method: row.method, accountHolder: row.account_holder, accountNumber: row.account_number, phoneNumber: row.phone_number, instructions: row.instructions, isActive: row.is_active, updatedAt: iso(row.updated_at as Date | string) })) };
  } finally { client.release(); }
}

export async function savePaymentAccount(input: { method: PaymentMethod; accountHolder: string; accountNumber: string | null; phoneNumber: string | null; instructions: string; isActive: boolean; reason: string }, actorId: string, getPool: GetPool) {
  if (input.method === "cbe" && !input.accountNumber?.trim()) throw new ApiError(422, "PAYMENT_ACCOUNT_DESTINATION_REQUIRED", "A CBE account number is required before saving payment instructions.");
  if (input.method === "telebirr" && !input.phoneNumber?.trim()) throw new ApiError(422, "PAYMENT_ACCOUNT_DESTINATION_REQUIRED", "A Telebirr phone number is required before saving payment instructions.");
  return withTransaction(async (tx) => {
    const old = await tx.query<Record<string, unknown>>("SELECT account_holder, account_number, phone_number, instructions, is_active FROM public.payment_accounts WHERE method=$1 FOR UPDATE", [input.method]);
    const saved = await tx.query<Record<string, unknown>>(
      `INSERT INTO public.payment_accounts(method,account_holder,account_number,phone_number,instructions,is_active,updated_by_user_id,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp())
       ON CONFLICT(method) DO UPDATE SET account_holder=EXCLUDED.account_holder,account_number=EXCLUDED.account_number,phone_number=EXCLUDED.phone_number,instructions=EXCLUDED.instructions,is_active=EXCLUDED.is_active,updated_by_user_id=EXCLUDED.updated_by_user_id,updated_at=clock_timestamp()
       RETURNING method,account_holder,account_number,phone_number,instructions,is_active,updated_at`,
      [input.method,input.accountHolder.trim(),input.accountNumber?.trim() || null,input.phoneNumber?.trim() || null,input.instructions.trim(),input.isActive,actorId],
    );
    await tx.query("INSERT INTO public.payment_account_audit_events(method,admin_user_id,previous_value,new_value,reason) VALUES($1,$2,$3::jsonb,$4::jsonb,$5)", [input.method,actorId,old.rows[0] ? JSON.stringify(old.rows[0]) : null,JSON.stringify(saved.rows[0]),input.reason.trim()]);
    const row = saved.rows[0]!;
    return { method: row.method, accountHolder: row.account_holder, accountNumber: row.account_number, phoneNumber: row.phone_number, instructions: row.instructions, isActive: row.is_active, updatedAt: iso(row.updated_at as Date | string) };
  }, getPool);
}

export async function uploadPaymentReceipt(customerId: string, bytes: Buffer, storage: MediaStorage, getPool: GetPool) {
  if (bytes.length < 1 || bytes.length > MAX_PAYMENT_RECEIPT_BYTES) throw new ApiError(413, "RECEIPT_SIZE_UNSUPPORTED", "Receipt images must be no larger than 5 MiB.");
  const image = inspectImage(bytes);
  const id = randomUUID();
  const storageKey = `${id}.${image.extension}`;
  await storage.write(storageKey, bytes);
  try {
    await withTransaction(async (tx) => {
      await tx.query("INSERT INTO public.payment_receipts(id,customer_id,storage_key,media_type,size_bytes) VALUES($1,$2,$3,$4,$5)", [id,customerId,storageKey,image.mediaType,bytes.length]);
    }, getPool);
  } catch (error) {
    await storage.remove(storageKey).catch(() => undefined);
    throw error;
  }
  return { receiptId: id, mediaType: image.mediaType, sizeBytes: bytes.length };
}

export async function deleteUnsubmittedPaymentReceipt(receiptId: string, customerId: string, storage: MediaStorage, getPool: GetPool) {
  return withTransaction(async (tx) => {
    const receipt = await tx.query<{ storage_key: string }>("SELECT storage_key FROM public.payment_receipts WHERE id=$1 AND customer_id=$2 FOR UPDATE", [receiptId, customerId]);
    if (!receipt.rows[0]) throw new ApiError(404, "PAYMENT_RECEIPT_NOT_FOUND", "The receipt was not found.");
    const referenced = await tx.query("SELECT 1 FROM public.customer_payment_requests WHERE receipt_id=$1", [receiptId]);
    if (referenced.rows[0]) throw new ApiError(409, "PAYMENT_RECEIPT_ALREADY_SUBMITTED", "A receipt attached to a submitted payment cannot be removed.");
    await storage.remove(receipt.rows[0].storage_key);
    const deleted = await tx.query<{ id: string }>(`DELETE FROM public.payment_receipts receipt WHERE receipt.id=$1 AND receipt.customer_id=$2
      AND NOT EXISTS (SELECT 1 FROM public.customer_payment_requests payment WHERE payment.receipt_id=receipt.id) RETURNING receipt.id`, [receiptId, customerId]);
    if (!deleted.rows[0]) throw new ApiError(409, "PAYMENT_RECEIPT_ALREADY_SUBMITTED", "A receipt attached to a submitted payment cannot be removed.");
    return { receiptId, deleted: true };
  }, getPool);
}

export const ABANDONED_PAYMENT_RECEIPT_AGE_DAYS = 7;
export const ABANDONED_PAYMENT_RECEIPT_BATCH_SIZE = 100;

/** Delete only old, unreferenced uploads. Row locks serialize cleanup against payment submission. */
export async function cleanupAbandonedPaymentReceipts(storage: MediaStorage, getPool: GetPool, batchSize = ABANDONED_PAYMENT_RECEIPT_BATCH_SIZE) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) throw new Error("Receipt cleanup batch size must be between 1 and 1000.");
  return withTransaction(async (tx) => {
    const candidates = await tx.query<{ id: string; customer_id: string; storage_key: string }>(`SELECT receipt.id,receipt.customer_id,receipt.storage_key FROM public.payment_receipts receipt
      WHERE receipt.created_at < clock_timestamp() - ($1::int * interval '1 day')
        AND NOT EXISTS (SELECT 1 FROM public.customer_payment_requests payment WHERE payment.receipt_id=receipt.id)
      ORDER BY receipt.created_at,receipt.id LIMIT $2 FOR UPDATE OF receipt SKIP LOCKED`, [ABANDONED_PAYMENT_RECEIPT_AGE_DAYS, batchSize]);
    let removed = 0;
    for (const receipt of candidates.rows) {
      await storage.remove(receipt.storage_key);
      const deleted = await tx.query<{ id: string }>(`DELETE FROM public.payment_receipts receipt WHERE receipt.id=$1 AND receipt.customer_id=$2
        AND receipt.created_at < clock_timestamp() - ($3::int * interval '1 day')
        AND NOT EXISTS (SELECT 1 FROM public.customer_payment_requests payment WHERE payment.receipt_id=receipt.id) RETURNING receipt.id`, [receipt.id, receipt.customer_id, ABANDONED_PAYMENT_RECEIPT_AGE_DAYS]);
      removed += deleted.rows.length;
    }
    return removed;
  }, getPool);
}

export async function readPaymentReceipt(receiptId: string, viewerId: string, isAdmin: boolean, storage: MediaStorage, getPool: GetPool) {
  const client = await getPool().connect();
  let discard: Error | undefined;
  let row: { storage_key: string; media_type: string } | undefined;
  try {
    const result = await client.query<{ storage_key: string; media_type: string }>(
      `SELECT receipt.storage_key, receipt.media_type FROM public.payment_receipts receipt
       WHERE receipt.id=$1 AND ($3::boolean OR receipt.customer_id=$2)`,
      [receiptId,viewerId,isAdmin],
    );
    row = result.rows[0];
  } catch (error) { discard = error instanceof Error ? error : new Error("Payment receipt lookup failed.", { cause: error }); throw error; }
  finally { client.release(discard); }
  if (!row) throw new ApiError(404, "PAYMENT_RECEIPT_NOT_FOUND", "The receipt was not found.");
  return { bytes: await storage.read(row.storage_key), mediaType: row.media_type };
}

const paymentColumns = `id,plan_change_request_id,website_id,plan_key,price_id,billing_period,amount,currency,method,transaction_reference,receipt_id,status,submitted_at,reviewed_by_user_id,reviewed_at,rejection_reason,pricing_snapshot,account_category_key`;
const paymentReviewColumns = `${paymentColumns},customer_id`;

async function activateVerifiedSubscription(tx: DatabaseQueryExecutor, input: {
  customerId: string; planKey: string; requestType: "plan_change" | "renewal"; adminId: string;
  planChangeRequestId: string; paymentRequestId?: string; cashPaymentId?: string; purchasedAt?: Date | string | null; billingPeriod?: string; reason?: string;
}) {
  const grantStatus=await getAdminBusinessPlusGrantStatus(tx,input.customerId);
  if(isAdminBusinessPlusGrantInPaidWindow(grantStatus))throw new ApiError(409,"ADMIN_BUSINESS_PLUS_GRANT_RENEWAL_BLOCKED","An administrator-granted Business Plus expiry is fixed. Paid activation cannot replace it while the grant is Active or in Grace.");
  const effectiveRequestType=grantStatus?.currentPeriodIsAdminGrant&&input.planKey==="premium"&&input.requestType==="renewal"?"plan_change":input.requestType;
  const locked = await tx.query<{ subscription_state: string; subscription_started_at: Date | string | null; subscription_expires_at: Date | string | null }>(
    "SELECT subscription_state,subscription_started_at,subscription_expires_at FROM public.customer_lifecycles WHERE customer_id=$1 FOR UPDATE", [input.customerId]);
  const lifecycle = locked.rows[0];
  if (!lifecycle) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer lifecycle was not found.");
  const verified = await tx.query<{ verified_at: Date | string }>("SELECT clock_timestamp() AS verified_at", []);
  const verifiedAt = new Date(verified.rows[0]!.verified_at);
  const convertedTrial=await tx.query<{trial_started_at:Date|string;trial_expires_at:Date|string;trial_duration_seconds:number;trial_plan_key:string|null;trial_configuration_version_id:string|null;trial_ended_at:Date|string;action:string}>(
    `UPDATE public.customer_lifecycles SET trial_state='expired',
       trial_ended_at=CASE WHEN trial_expires_at<=$2 THEN trial_expires_at ELSE $2 END,updated_at=clock_timestamp()
     WHERE customer_id=$1 AND trial_state='active'
     RETURNING trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_ended_at,
       CASE WHEN trial_expires_at<=$2 THEN 'expired' ELSE 'converted' END AS action`,[input.customerId,verifiedAt]);
  const endedTrial=convertedTrial.rows[0];
  if(endedTrial)await tx.query(
    `INSERT INTO public.customer_trial_audit_events(customer_id,admin_user_id,action,trial_started_at,trial_expires_at,trial_duration_seconds,trial_plan_key,trial_configuration_version_id,trial_ended_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[input.customerId,input.adminId,endedTrial.action,endedTrial.trial_started_at,endedTrial.trial_expires_at,endedTrial.trial_duration_seconds,endedTrial.trial_plan_key,endedTrial.trial_configuration_version_id,endedTrial.trial_ended_at]);
  const timeline=calculateSubscriptionActivationTimeline(lifecycle,effectiveRequestType,input.planKey,verifiedAt,input.billingPeriod??"annual");
  const {periodStartedAt,subscriptionStartedAt,expiresAt,immediateUpgrade}=timeline;
  await tx.query("UPDATE public.customer_lifecycles SET subscription_state='active',subscription_started_at=$2,subscription_expires_at=$3,updated_at=clock_timestamp() WHERE customer_id=$1",
    [input.customerId, subscriptionStartedAt, expiresAt]);
  const eventType = timeline.eventType;
  const event = await tx.query<{id:string}>(`INSERT INTO public.customer_subscription_events(customer_id,plan_key,event_type,started_at,expires_at,actor_admin_user_id,payment_request_id,cash_payment_id,plan_change_request_id,reason)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [input.customerId,input.planKey,eventType,periodStartedAt,expiresAt,input.adminId,input.paymentRequestId??null,input.cashPaymentId??null,input.planChangeRequestId,input.reason?.trim().slice(0,500)||null]);
  const eventId = event.rows[0]?.id;
  if (!eventId) throw new Error("Subscription event insert did not return its identifier.");
  const purchasedAt=input.paymentRequestId ? verifiedAt : input.cashPaymentId ? input.purchasedAt ?? null : null;
  await recordCanonicalSubscriptionPeriod(tx,{customerId:input.customerId,planKey:input.planKey,eventId,startedAt:periodStartedAt,endsAt:expiresAt,paymentRequestId:input.paymentRequestId,cashPaymentId:input.cashPaymentId,purchasedAt});
  const notificationType = effectiveRequestType === "renewal" ? "subscription_renewed" : "subscription_activated";
  const periodName=input.billingPeriod==="monthly"?"monthly":"yearly";
  const title = immediateUpgrade ? "Subscription upgraded" : effectiveRequestType === "renewal" ? "Subscription renewed" : "Subscription activated";
  const periodEnd = expiresAt ? formatCustomerUtcDate(expiresAt) : null;
  const message = immediateUpgrade ? `Your verified payment upgraded your subscription. ${periodEnd ? `Your paid period still ends on ${periodEnd}.` : "Your paid period end date is unchanged."}` : effectiveRequestType === "renewal" ? `Your verified payment renewed your ${periodName} subscription${periodEnd ? ` through ${periodEnd}` : ""}.` : `Your verified payment activated your ${periodName} subscription${periodEnd ? ` through ${periodEnd}` : ""}.`;
  await createCustomerNotificationOnce(tx,{userId:input.customerId,type:notificationType,title,message,targetPath:"/customer/subscription",sourceEventType:`subscription.notification.${notificationType}`,sourceEventId:eventId});
  return { verifiedAt: verifiedAt.toISOString(), startedAt: subscriptionStartedAt.toISOString(), periodStartedAt: periodStartedAt.toISOString(), expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(), eventType };
}

export async function createPaymentRequest(input: { planChangeRequestId: string; priceId: string; method: PaymentMethod; transactionReference: string; receiptId: string }, customerId: string, getPool: GetPool) {
  try {
    return await withTransaction(async (tx) => {
      const controls=await tx.query<{cancel_at_period_end:boolean;scheduled_downgrade_plan_key:string|null;scheduled_downgrade_applied_at:Date|string|null;renewal_billing_period:string|null;current_billing_period:string|null}>("SELECT subscription.customer_id,subscription.cancel_at_period_end,subscription.scheduled_downgrade_plan_key,subscription.scheduled_downgrade_applied_at,subscription.renewal_billing_period,current_period.billing_period AS current_billing_period FROM public.customer_lifecycles lifecycle JOIN public.customer_subscriptions subscription USING(customer_id) LEFT JOIN public.customer_subscription_periods current_period ON current_period.id=subscription.current_period_id AND current_period.subscription_id=subscription.id WHERE lifecycle.customer_id=$1 FOR UPDATE OF lifecycle,subscription",[customerId]);
      if(isAdminBusinessPlusGrantInPaidWindow(await getAdminBusinessPlusGrantStatus(tx,customerId)))throw new ApiError(409,"ADMIN_BUSINESS_PLUS_GRANT_RENEWAL_BLOCKED","An administrator-granted Business Plus expiry is fixed. Payment cannot be submitted while the grant is Active or in Grace.");
      const intent = await tx.query<{ requested_plan_key: string; status: string; request_type:string; website_id:string|null }>("SELECT requested_plan_key,status,request_type,website_id FROM public.customer_plan_change_requests WHERE id=$1 AND customer_id=$2 FOR UPDATE", [input.planChangeRequestId,customerId]);
      if (!intent.rows[0]) throw new ApiError(404, "PLAN_CHANGE_REQUEST_NOT_FOUND", "The plan-change request was not found.");
      if(intent.rows[0].website_id)throw new ApiError(409,"WEBSITE_PAYMENT_ROUTE_REQUIRED","Submit this payment through the selected website's billing page.");
      if(intent.rows[0].website_id===null)throw new ApiError(409,"WEBSITE_REQUIRED_FOR_BILLING","New payment requests must be associated with a selected website.");
      if (intent.rows[0].status !== "awaiting_payment") throw new ApiError(409, "PLAN_CHANGE_NOT_READY_FOR_PAYMENT", "This plan-change request is not awaiting payment.");
      if(intent.rows[0].request_type==="renewal"&&controls.rows[0]?.cancel_at_period_end)throw new ApiError(409,"SUBSCRIPTION_CANCELLATION_PENDING","Reactivate the subscription before submitting renewal payment.");
      if(intent.rows[0].request_type==="renewal"&&hasPendingScheduledDowngrade(controls.rows[0]?.scheduled_downgrade_plan_key,controls.rows[0]?.scheduled_downgrade_applied_at))throw new ApiError(409,"SUBSCRIPTION_DOWNGRADE_PENDING","Cancel the scheduled downgrade before submitting renewal payment.");
      const price = await tx.query<Record<string, unknown>>(
        `SELECT price.id,price.plan_key,price.billing_period,price.amount,price.currency,price.current_price_version_id,plan.monthly_checkout_enabled,plan.annual_checkout_enabled,promo.id promotion_id,promo.name promotion_name,promo.percentage promotion_percentage,promo.starts_at promotion_starts_at,promo.ends_at promotion_ends_at
         FROM public.customer_plan_prices price JOIN public.customer_plans plan USING(plan_key)
         JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable
         LEFT JOIN LATERAL (SELECT id,name,percentage,starts_at,ends_at FROM public.customer_plan_promotions WHERE plan_key=price.plan_key AND is_active AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp() AND (billing_period='both' OR billing_period=price.billing_period) AND price.billing_period IN ('monthly','annual') ORDER BY starts_at DESC LIMIT 1) promo ON true
         WHERE price.id=$1 AND price.is_active AND plan.is_active AND plan.is_public AND price.billing_period IN ('monthly','annual') FOR SHARE OF price,plan,version`, [input.priceId]);
      const selected = price.rows[0];
      const selectedPeriod=String(selected?.billing_period??"");
      if (!selected || selected.plan_key !== intent.rows[0].requested_plan_key || Number(selected.amount) <= 0 || !(selectedPeriod==="monthly"||selectedPeriod==="annual")) throw new ApiError(422, "PAYMENT_PRICE_INVALID", "Choose an active configured monthly or yearly price.");
      if(intent.rows[0].request_type==="renewal"){
        const renewalPeriod=controls.rows[0]?.renewal_billing_period??controls.rows[0]?.current_billing_period;
        const normalizePeriod=(value:string)=>value==="yearly"?"annual":value;
        if(renewalPeriod&&normalizePeriod(selectedPeriod)!==normalizePeriod(String(renewalPeriod)))throw new ApiError(409,"RENEWAL_BILLING_PERIOD_MISMATCH","Choose the billing period currently set for your next renewal.");
      }
      // A new purchase needs checkout open for its billing period; renewals of an existing period stay allowed.
      if(intent.rows[0].request_type!=="renewal"&&!isCheckoutPeriodEnabled(selected,selectedPeriod))throw new ApiError(409,"CHECKOUT_PERIOD_UNAVAILABLE",`${selectedPeriod==="monthly"?"Monthly":"Yearly"} checkout is not available for this plan right now. Choose another billing period.`);
      // The amount always comes from the server: plan x account category x billing period. The client only picks the price row.
      const quote=await quoteCustomerPrice(tx,{customerId,planKey:String(selected.plan_key),billingPeriod:selectedPeriod,defaultAmount:Number(selected.amount)});
      const originalAmount=quote.amount;const percentage=selected.promotion_percentage==null?null:Number(selected.promotion_percentage);const discount=percentage===null?{discountAmount:0,finalAmount:originalAmount}:calculatePercentageDiscount(originalAmount,Number(percentage));
      if(discount.finalAmount<=0)throw new ApiError(422,"PROMOTION_FINAL_PRICE_INVALID","The promotion results in a zero payable amount and cannot be used for manual payment.");
      const pricingSnapshot={priceVersionId:String(selected.current_price_version_id),originalAmount,discountAmount:discount.discountAmount,finalAmount:discount.finalAmount,promotion:percentage===null?null:{id:String(selected.promotion_id),name:String(selected.promotion_name),percentage,startsAt:iso(selected.promotion_starts_at as Date|string),endsAt:iso(selected.promotion_ends_at as Date|string)},accountCategoryKey:quote.accountCategoryKey,categoryPriceId:quote.categoryPriceId,defaultAmount:quote.defaultAmount,priceSource:quote.priceSource};
      const account = await tx.query("SELECT 1 FROM public.payment_accounts WHERE method=$1 AND is_active", [input.method]);
      if (!account.rows[0]) throw new ApiError(422, "PAYMENT_METHOD_UNAVAILABLE", "That payment method is not currently available.");
      const receipt = await tx.query<{ id: string }>("SELECT id FROM public.payment_receipts WHERE id=$1 AND customer_id=$2 FOR UPDATE", [input.receiptId,customerId]);
      if (!receipt.rows[0]) throw new ApiError(422, "PAYMENT_RECEIPT_INVALID", "Upload a receipt that belongs to your account.");
      const inserted = await tx.query<Record<string, unknown>>(
        `INSERT INTO public.customer_payment_requests(customer_id,plan_change_request_id,plan_key,price_id,price_version_id,billing_period,amount,currency,method,transaction_reference,receipt_id,pricing_snapshot,account_category_key,category_price_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14) RETURNING ${paymentColumns}`,
        [customerId,input.planChangeRequestId,selected.plan_key,selected.id,selected.current_price_version_id,selected.billing_period,discount.finalAmount,selected.currency,input.method,input.transactionReference.trim(),input.receiptId,JSON.stringify(pricingSnapshot),quote.accountCategoryKey,quote.categoryPriceId],
      );
      await createCustomerNotificationOnce(tx,{userId:customerId,type:"payment_submitted",title:"Payment submitted",message:"Your payment details were submitted for review. Your plan remains unchanged until the payment is verified.",targetPath:"/customer/subscription",sourceEventType:"payment.submitted",sourceEventId:String(inserted.rows[0]!.id)});
      return payment(inserted.rows[0]!);
    }, getPool);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code: string }).code === "23505") throw new ApiError(409, "PAYMENT_REQUEST_CONFLICT", "A pending payment request or transaction reference already exists.");
    throw error;
  }
}

export async function listCustomerPayments(customerId: string, getPool: GetPool) {
  const client = await getPool().connect();
  try { const result = await client.query<Record<string, unknown>>(`SELECT request.${paymentColumns.split(",").join(",request.")},period.started_at AS subscription_period_started_at,period.ends_at AS subscription_period_ends_at,period.plan_key AS subscription_period_plan_key,period.billing_period AS subscription_period_billing_period
    FROM public.customer_payment_requests request LEFT JOIN public.customer_subscription_periods period ON period.payment_request_id=request.id
    WHERE request.customer_id=$1 ORDER BY request.submitted_at DESC,request.id DESC`, [customerId]); return { requests: result.rows.map(payment) }; }
  finally { client.release(); }
}

export async function listAdminPayments(filters: { status?: string; planKey?: string; limit: number; offset: number }, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const where = `WHERE ($1::text IS NULL OR request.status=$1) AND ($2::text IS NULL OR request.plan_key=$2)`;
    const values = [filters.status ?? null,filters.planKey ?? null];
    const rows = await client.query<Record<string, unknown>>(`SELECT request.${paymentColumns.split(",").join(",request.")},website.slug AS website_name, customer.display_name AS customer_name, customer.email AS customer_email, request.customer_id, change.request_type FROM public.customer_payment_requests request JOIN public.users customer ON customer.id=request.customer_id LEFT JOIN public.websites website ON website.id=request.website_id JOIN public.customer_plan_change_requests change ON change.id=request.plan_change_request_id ${where} ORDER BY request.submitted_at DESC,request.id DESC LIMIT $3 OFFSET $4`, [...values,filters.limit,filters.offset]);
    const total = await client.query<{ total: string }>(`SELECT count(*)::text AS total FROM public.customer_payment_requests request ${where}`, values);
    return { requests: rows.rows.map((row) => ({ ...payment(row), customerId: String(row.customer_id), customerName: String(row.customer_name), customerEmail: String(row.customer_email), websiteName:row.website_name===null||row.website_name===undefined?null:String(row.website_name) })), total: Number(total.rows[0]?.total ?? 0), limit: filters.limit, offset: filters.offset };
  } finally { client.release(); }
}

export async function getAdminPaymentRequest(id: string, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const result = await client.query<Record<string, unknown>>(`SELECT request.${paymentColumns.split(",").join(",request.")},website.slug AS website_name, request.customer_id, customer.display_name AS customer_name, customer.email AS customer_email, change.request_type FROM public.customer_payment_requests request JOIN public.users customer ON customer.id=request.customer_id LEFT JOIN public.websites website ON website.id=request.website_id JOIN public.customer_plan_change_requests change ON change.id=request.plan_change_request_id WHERE request.id=$1`, [id]);
    const row = result.rows[0];
    if (!row) throw new ApiError(404, "PAYMENT_REQUEST_NOT_FOUND", "The payment request was not found.");
    return { ...payment(row), customerId: String(row.customer_id), customerName: String(row.customer_name), customerEmail: String(row.customer_email), websiteName:row.website_name===null||row.website_name===undefined?null:String(row.website_name) };
  } finally { client.release(); }
}

export async function reviewPaymentRequest(id: string, adminId: string, decision: "approve" | "reject", reason: string | undefined, getPool: GetPool) {
  const rejectionReason = reason?.trim();
  if (decision === "reject" && !rejectionReason) throw new ApiError(422, "PAYMENT_REJECTION_REASON_REQUIRED", "A rejection reason is required.");
  return withTransaction(async (tx) => {
    // Serialize reviews and request closures using the same lock order as
    // payment submission: plan-change request first, then payment row.
    const candidate = await tx.query<Record<string, unknown>>(`SELECT ${paymentReviewColumns} FROM public.customer_payment_requests WHERE id=$1`, [id]);
    if (!candidate.rows[0]) throw new ApiError(404, "PAYMENT_REQUEST_NOT_FOUND", "The payment request was not found.");
    const siteScoped=typeof candidate.rows[0].website_id==="string";
    const subscriptionState=decision==="approve"&&!siteScoped?await tx.query<{status:string}>("SELECT subscription.status FROM public.customer_lifecycles lifecycle JOIN public.customer_subscriptions subscription ON subscription.customer_id=lifecycle.customer_id AND subscription.website_id IS NULL WHERE lifecycle.customer_id=$1 FOR UPDATE OF lifecycle,subscription",[candidate.rows[0].customer_id]):null;
    if(decision==="approve"&&!siteScoped){
      if(isAdminBusinessPlusGrantInPaidWindow(await getAdminBusinessPlusGrantStatus(tx,String(candidate.rows[0].customer_id))))throw new ApiError(409,"ADMIN_BUSINESS_PLUS_GRANT_RENEWAL_BLOCKED","An administrator-granted Business Plus expiry is fixed. Payment approval cannot replace it while the grant is Active or in Grace.");
    }
    const intent = await tx.query<{ customer_id: string; website_id:string|null; billing_period:string|null;status: string; current_plan_key: string; requested_plan_key: string; request_type: "plan_change" | "renewal" }>("SELECT customer_id,status,current_plan_key,requested_plan_key,request_type,website_id,billing_period FROM public.customer_plan_change_requests WHERE id=$1 FOR UPDATE", [candidate.rows[0].plan_change_request_id]);
    const result = await tx.query<Record<string, unknown>>(`SELECT ${paymentReviewColumns} FROM public.customer_payment_requests WHERE id=$1 FOR UPDATE`, [id]);
    const request = result.rows[0];
    if (!request) throw new ApiError(404, "PAYMENT_REQUEST_NOT_FOUND", "The payment request was not found.");
    if (request.status !== "pending") throw new ApiError(409, "PAYMENT_REQUEST_ALREADY_REVIEWED", "This payment request has already been reviewed.");
    const change = intent.rows[0];
    const now = new Date();
    if (decision === "reject") {
      // Rejection is safe for every pending payment and must remain available
      // even when the linked plan request is stale or inconsistent. Only move
      // the intent when it still matches this payment and awaits payment.
      await tx.query("UPDATE public.customer_payment_requests SET status='rejected',reviewed_by_user_id=$2,reviewed_at=clock_timestamp(),rejection_reason=$3,updated_at=clock_timestamp() WHERE id=$1", [id,adminId,rejectionReason]);
      if (change?.status === "awaiting_payment" && change.customer_id === request.customer_id && change.requested_plan_key === request.plan_key) {
        await tx.query("UPDATE public.customer_plan_change_requests SET status='rejected',decided_by_user_id=$2,decided_at=clock_timestamp(),decision_reason=$3 WHERE id=$1 AND status='awaiting_payment' AND customer_id=$4 AND requested_plan_key=$5", [request.plan_change_request_id,adminId,rejectionReason!,request.customer_id,request.plan_key]);
      }
      await tx.query("INSERT INTO public.payment_audit_events(payment_request_id,admin_user_id,action,reason) VALUES($1,$2,'rejected',$3)", [id,adminId,rejectionReason]);
      await createCustomerNotificationOnce(tx,{userId:String(request.customer_id),type:"payment_rejected",title:"Payment needs attention",message:"Your payment submission was not approved. Review the payment request for next steps.",targetPath:"/customer/subscription",sourceEventType:"payment.rejected",sourceEventId:id});
      return { ...payment({ ...request,status:"rejected",reviewed_by_user_id:adminId,reviewed_at:now,rejection_reason:rejectionReason }), previousPlanKey: change?.current_plan_key ?? null };
    }
    if (!change) throw new ApiError(409, "PAYMENT_PLAN_CHANGE_NOT_FOUND", "The associated plan-change request no longer exists.");
    if (change.status !== "awaiting_payment") throw new ApiError(409, "PAYMENT_PLAN_CHANGE_NOT_AWAITING_PAYMENT", "The associated plan-change request is no longer awaiting payment.");
    if (change.customer_id !== request.customer_id) throw new ApiError(409, "PAYMENT_PLAN_CUSTOMER_MISMATCH", "The associated plan-change request belongs to a different customer.");
    if (change.requested_plan_key !== request.plan_key) throw new ApiError(409, "PAYMENT_PLAN_MISMATCH", "The associated plan-change request does not match the payment plan.");
    if (!(Number(request.amount) > 0) || !/^[A-Z]{3}$/u.test(String(request.currency).trim()) || !/^[a-z][a-z0-9_-]{1,31}$/u.test(String(request.billing_period))) throw new ApiError(409, "PAYMENT_SNAPSHOT_INVALID", "The saved payment terms could not be validated.");
    if(typeof request.website_id==="string"){
      if(change.website_id!==request.website_id)throw new ApiError(409,"PAYMENT_WEBSITE_MISMATCH","The payment and plan request do not match the same website.");
      if(change.billing_period!==request.billing_period)throw new ApiError(409,"PAYMENT_BILLING_PERIOD_MISMATCH","The payment billing period does not match the website request.");
      const owner=await tx.query("SELECT 1 FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role='owner' FOR KEY SHARE",[request.website_id,request.customer_id]);if(!owner.rows[0])throw new ApiError(409,"PAYMENT_WEBSITE_OWNERSHIP_CHANGED","The customer no longer owns the website attached to this payment.");
      const current=await tx.query<{plan_key:string;status:string;ends_at:Date|string|null}>(`SELECT subscription.plan_key,subscription.status,period.ends_at FROM public.customer_subscriptions subscription LEFT JOIN public.customer_subscription_periods period ON period.id=subscription.current_period_id AND period.subscription_id=subscription.id WHERE subscription.website_id=$1 AND subscription.customer_id=$2 FOR UPDATE OF subscription`,[request.website_id,request.customer_id]);
        const effective=current.rows[0]&&['active','grace'].includes(current.rows[0].status)&&(current.rows[0].ends_at===null||new Date(current.rows[0].ends_at)>now)?current.rows[0].plan_key:'legacy_free';if(effective!==change.current_plan_key)throw new ApiError(409,"PAYMENT_WEBSITE_PLAN_CHANGED","This website's plan changed after the payment request was created.");
      if(change.request_type==='renewal'&&(change.current_plan_key!==request.plan_key||!['free','basic','premium'].includes(String(request.plan_key))))throw new ApiError(409,"PAYMENT_RENEWAL_INVALID","The website renewal request is inconsistent.");
      const target=await tx.query("SELECT 1 FROM public.customer_plans WHERE plan_key=$1 AND is_active AND is_public FOR SHARE",[request.plan_key]);if(!target.rows[0])throw new ApiError(409,"PAYMENT_PLAN_UNAVAILABLE","This plan is no longer available for activation.");
      const price=await tx.query("SELECT 1 FROM public.customer_plan_prices WHERE id=$1 AND plan_key=$2 FOR SHARE",[request.price_id,request.plan_key]);if(!price.rows[0])throw new ApiError(409,"PAYMENT_PRICE_INVALID","The saved price does not match its website plan.");
      const endsAt=calculateBillingPeriodEnd(now,String(request.billing_period));await activateWebsiteSubscription(tx,{customerId:String(request.customer_id),websiteId:String(request.website_id),planKey:String(request.plan_key),billingPeriod:String(request.billing_period),requestType:change.request_type,startedAt:now,endsAt,requestId:String(request.plan_change_request_id),paymentRequestId:id,adminId});
      await tx.query("UPDATE public.customer_plan_change_requests SET status='approved',decided_by_user_id=$2,decided_at=clock_timestamp(),decision_reason=$3 WHERE id=$1",[request.plan_change_request_id,adminId,reason?.trim()||"Payment verified and website subscription updated."]);
      await tx.query("UPDATE public.customer_payment_requests SET status='approved',reviewed_by_user_id=$2,reviewed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1",[id,adminId]);
      await tx.query("INSERT INTO public.payment_audit_events(payment_request_id,admin_user_id,action,reason) VALUES($1,$2,'approved',$3)",[id,adminId,reason?.trim()||null]);
      await createCustomerNotificationOnce(tx,{userId:String(request.customer_id),type:"payment_approved",title:"Website payment confirmed",message:"Your payment was verified and the subscription for the selected website was updated.",targetPath:"/customer/subscription",sourceEventType:"payment.approved",sourceEventId:id});
      return {...payment({...request,status:"approved",reviewed_by_user_id:adminId,reviewed_at:now,rejection_reason:null}),websiteId:String(request.website_id),previousPlanKey:change.current_plan_key,subscriptionExpiresAt:endsAt.toISOString()};
    }
    const assignment = await tx.query<{ plan_key: string }>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1 FOR UPDATE", [request.customer_id]);
    const effectiveAssignedPlan=subscriptionState?.rows[0]?.status==="manually_deactivated"?"legacy_free":assignment.rows[0]?.plan_key;
    if (!assignment.rows[0] || effectiveAssignedPlan !== change.current_plan_key) throw new ApiError(409, "PAYMENT_PLAN_ASSIGNMENT_CHANGED", "The customer's effective plan changed after the payment request was created.");
    const requestBillingPeriod=String(request.billing_period);
    if(request.plan_key==="premium"&&requestBillingPeriod==="manual")throw new ApiError(409,"LEGACY_MANUAL_PAYMENT_REQUIRES_ADMIN","This historical Business Plus manual-billing payment cannot be approved through recurring subscription processing. It requires administrator handling.");
    const validPeriod=requestBillingPeriod==="monthly"||requestBillingPeriod==="annual";
    if (!validPeriod) throw new ApiError(409,"PAYMENT_BILLING_MODEL_INVALID","The saved payment billing model does not match a supported configured period.");
    if (change.request_type === "renewal" && (change.current_plan_key !== request.plan_key || !["free","basic","premium"].includes(request.plan_key) || !["monthly","annual"].includes(requestBillingPeriod))) throw new ApiError(409,"PAYMENT_RENEWAL_INVALID","The renewal request does not match a supported monthly or yearly plan.");
    if (change.request_type === "renewal") {
      const controls = await tx.query<{cancel_at_period_end:boolean;scheduled_downgrade_plan_key:string|null;scheduled_downgrade_applied_at:Date|string|null}>(
        "SELECT cancel_at_period_end,scheduled_downgrade_plan_key,scheduled_downgrade_applied_at FROM public.customer_subscriptions WHERE customer_id=$1 FOR UPDATE",[request.customer_id]);
      if (controls.rows[0]?.cancel_at_period_end) throw new ApiError(409,"SUBSCRIPTION_CANCELLATION_PENDING","Reactivate the subscription before approving its renewal.");
      if (hasPendingScheduledDowngrade(controls.rows[0]?.scheduled_downgrade_plan_key,controls.rows[0]?.scheduled_downgrade_applied_at)) throw new ApiError(409,"SUBSCRIPTION_DOWNGRADE_PENDING","Cancel the scheduled downgrade before approving renewal.");
    }
    const targetPlan = await tx.query("SELECT 1 FROM public.customer_plans WHERE plan_key=$1 AND is_active AND is_public FOR SHARE", [request.plan_key]);
    if (!targetPlan.rows[0]) throw new ApiError(409, "PAYMENT_PLAN_UNAVAILABLE", "This plan is no longer available for activation. Re-enable it or reject the payment.");
    const price = await tx.query("SELECT 1 FROM public.customer_plan_prices WHERE id=$1 AND plan_key=$2 FOR SHARE", [request.price_id,request.plan_key]);
    if (!price.rows[0]) throw new ApiError(409, "PAYMENT_PRICE_INVALID", "The saved payment price no longer matches its plan.");
    if (change.request_type !== "renewal") await tx.query("INSERT INTO public.customer_plan_assignments(user_id,plan_key,assigned_at,updated_at) VALUES($1,$2,clock_timestamp(),clock_timestamp()) ON CONFLICT(user_id) DO UPDATE SET plan_key=EXCLUDED.plan_key,assigned_at=EXCLUDED.assigned_at,updated_at=clock_timestamp()", [request.customer_id,request.plan_key]);
    const activation = await activateVerifiedSubscription(tx,{customerId:request.customer_id,planKey:request.plan_key,requestType:change.request_type,adminId,planChangeRequestId:String(request.plan_change_request_id),paymentRequestId:id,billingPeriod:String(request.billing_period),reason});
    await tx.query("INSERT INTO public.customer_plan_assignment_events(customer_id,previous_plan_key,new_plan_key,actor_admin_user_id,reason,request_id) VALUES($1,$2,$3,$4,$5,$6)", [request.customer_id,assignment.rows[0].plan_key,request.plan_key,adminId,`Payment ${id} approved${reason ? `: ${reason.trim()}` : ""}`.slice(0,500),request.plan_change_request_id]);
    await tx.query("UPDATE public.customer_plan_change_requests SET status='approved',decided_by_user_id=$2,decided_at=clock_timestamp(),decision_reason=$3 WHERE id=$1", [request.plan_change_request_id,adminId,reason?.trim() || "Payment verified and approved."]);
    await tx.query("UPDATE public.customer_payment_requests SET status='approved',reviewed_by_user_id=$2,reviewed_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1", [id,adminId]);
    await tx.query("INSERT INTO public.payment_audit_events(payment_request_id,admin_user_id,action,reason) VALUES($1,$2,'approved',$3)", [id,adminId,reason?.trim() || null]);
    await createCustomerNotificationOnce(tx,{userId:String(request.customer_id),type:"payment_approved",title:"Payment confirmed",message:"Your payment was verified and your plan has been updated.",targetPath:"/customer/subscription",sourceEventType:"payment.approved",sourceEventId:id});
    return { ...payment({ ...request,status:"approved",reviewed_by_user_id:adminId,reviewed_at:activation.verifiedAt,rejection_reason:null }), previousPlanKey: assignment.rows[0].plan_key,subscriptionExpiresAt:activation.expiresAt };
  }, getPool);
}

type ExistingCashPaymentOperation = {
  request_id: string;
  customer_id: string;
  requested_plan_key: string;
  request_message: string | null;
  request_status: string;
  request_decision_reason: string | null;
  cash_payment_id: string | null;
  cash_customer_id: string | null;
  cash_plan_key: string | null;
  price_id: string | null;
  amount: string | null;
  currency: string | null;
  accepted_by_user_id: string | null;
  paid_at: string | null;
  cash_note: string | null;
  reference: string | null;
  subscription_period_id: string | null;
  subscription_expires_at: Date | string | null;
};

async function findCashPaymentOperation(tx: DatabaseQueryExecutor, idempotencyKey: string) {
  return tx.query<ExistingCashPaymentOperation>(`SELECT request.id AS request_id,request.customer_id,request.requested_plan_key,
      request.message AS request_message,request.status AS request_status,request.decision_reason AS request_decision_reason,cash.id AS cash_payment_id,
      cash.customer_id AS cash_customer_id,cash.plan_key AS cash_plan_key,cash.price_id,cash.amount,cash.currency,
      cash.accepted_by_user_id,to_char(cash.paid_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS paid_at,cash.note AS cash_note,cash.reference,period.id AS subscription_period_id,
      period.ends_at AS subscription_expires_at
    FROM public.customer_plan_change_requests request
    LEFT JOIN public.admin_cash_payments cash ON cash.plan_change_request_id=request.id
    LEFT JOIN public.customer_subscription_periods period ON period.cash_payment_id=cash.id
    WHERE request.id=$1 FOR UPDATE OF request`,[idempotencyKey]);
}

export function normalizeCashPaymentDate(value: string | null | undefined): string | null {
  if (value == null) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|([+-])(\d{2}):(\d{2}))$/u.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? "";
  const offsetSign = match[9] === "-" ? -1 : 1;
  const offsetHour = Number(match[10] ?? 0);
  const offsetMinute = Number(match[11] ?? 0);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > (daysInMonth ?? 0)
    || hour > 23 || minute > 59 || second > 59 || fraction.length > 6
    || offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) return null;

  // PostgreSQL timestamptz preserves microseconds. Represent the instant as
  // integer epoch microseconds so neither offset conversion nor equality loses precision.
  const adjustedYear = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const shiftedMonth = month + (month > 2 ? -3 : 9);
  const dayOfYear = Math.floor((153 * shiftedMonth + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  const epochDay = BigInt(era * 146097 + dayOfEra - 719468);
  const localSeconds = epochDay * 86_400n + BigInt(hour * 3600 + minute * 60 + second);
  const utcSeconds = localSeconds - BigInt(offsetSign * (offsetHour * 3600 + offsetMinute * 60));
  const microseconds = BigInt((fraction + "000000").slice(0, 6));
  return (utcSeconds * 1_000_000n + microseconds).toString();
}

function cashPaymentDecisionReason(paidAtSupplied: boolean) {
  return `Cash payment accepted by administrator; payment date ${paidAtSupplied ? "provided" : "defaulted"}.`;
}

function replayCashPayment(operation: ExistingCashPaymentOperation | undefined, input: {
  idempotencyKey: string; customerId: string; planKey: string; priceId: string; amount: number; currency: string;
  paidAt?: string; reference?: string; note?: string;
}) {
  const paidAtSupplied = input.paidAt != null;
  const paidAtMatches = operation?.request_decision_reason === cashPaymentDecisionReason(paidAtSupplied)
    && (!paidAtSupplied || normalizeCashPaymentDate(operation.paid_at) === normalizeCashPaymentDate(input.paidAt));
  const matches = operation?.request_status === "approved" && operation.cash_payment_id !== null
    && operation.subscription_period_id !== null && operation.customer_id === input.customerId
    && operation.requested_plan_key === input.planKey && operation.request_message === (input.note?.trim() || null)
    && operation.cash_customer_id === input.customerId && operation.cash_plan_key === input.planKey
    && operation.price_id === input.priceId && Number(operation.amount) === input.amount
    && operation.currency?.trim() === input.currency.trim()
    && operation.cash_note === (input.note?.trim() || null) && operation.reference === (input.reference?.trim() || null)
    && paidAtMatches;
  if (!matches) throw new ApiError(409,"CASH_PAYMENT_IDEMPOTENCY_CONFLICT","This idempotency key was already used for a different or incomplete cash-payment operation.");
  return {
    paymentId: operation.cash_payment_id!, customerId: operation.cash_customer_id!, planKey: operation.cash_plan_key!,
    method: "cash" as const, amount: Number(operation.amount), currency: operation.currency!.trim(),
      paidAt: operation.paid_at!,
    subscriptionExpiresAt: operation.subscription_expires_at === null ? null : new Date(operation.subscription_expires_at as Date | string).toISOString(),
  };
}

/** Records an explicit administrator-accepted cash payment and activates its plan atomically.
 * The request's UUID is also the persisted idempotency key (customer_plan_change_requests.id). */
export async function recordAdminCashPayment(input:{idempotencyKey:string;customerId:string;planKey:string;priceId:string;amount:number;currency:string;paidAt?:string|null;reference?:string;note?:string},adminId:string,getPool:GetPool){
  const replayInput={...input,paidAt:input.paidAt??undefined};
  return withTransaction(async tx=>{
    const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]);
    if(!admin.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[`admin-cash-payment:${input.idempotencyKey}`]);
    const previous=await findCashPaymentOperation(tx,input.idempotencyKey);
    if(previous.rows[0])return replayCashPayment(previous.rows[0],replayInput);
    await tx.query("SELECT subscription.customer_id FROM public.customer_lifecycles lifecycle JOIN public.customer_subscriptions subscription USING(customer_id) WHERE lifecycle.customer_id=$1 FOR UPDATE OF lifecycle,subscription",[input.customerId]);
    const adminGrant=await getAdminBusinessPlusGrantStatus(tx,input.customerId);
    if(isAdminBusinessPlusGrantInPaidWindow(adminGrant))throw new ApiError(409,"ADMIN_BUSINESS_PLUS_GRANT_RENEWAL_BLOCKED","An administrator-granted Business Plus expiry is fixed. Cash payment cannot replace it while the grant is Active or in Grace.");
    const assignment=await tx.query<{plan_key:string}>("SELECT plan_key FROM public.customer_plan_assignments WHERE user_id=$1 FOR UPDATE",[input.customerId]);
    const current=assignment.rows[0]?.plan_key;
    if(!current)throw new ApiError(404,"CUSTOMER_PLAN_NOT_FOUND","The customer's current plan could not be found.");
    const newPaidTermAfterGrant=Boolean(adminGrant?.currentPeriodIsAdminGrant&&input.planKey==="premium");
    const renewal=current===input.planKey&&!newPaidTermAfterGrant;
    if(renewal&&!(current==="free"||current==="basic"||current==="premium"))throw new ApiError(409,"PLAN_NOT_RENEWABLE","Only a paid subscription can be renewed through cash payment.");
    if(renewal){const controls=await tx.query<{cancel_at_period_end:boolean;scheduled_downgrade_plan_key:string|null;scheduled_downgrade_applied_at:Date|string|null}>("SELECT cancel_at_period_end,scheduled_downgrade_plan_key,scheduled_downgrade_applied_at FROM public.customer_subscriptions WHERE customer_id=$1",[input.customerId]);if(controls.rows[0]?.cancel_at_period_end)throw new ApiError(409,"SUBSCRIPTION_CANCELLATION_PENDING","Reactivate the subscription before recording renewal payment.");if(hasPendingScheduledDowngrade(controls.rows[0]?.scheduled_downgrade_plan_key,controls.rows[0]?.scheduled_downgrade_applied_at))throw new ApiError(409,"SUBSCRIPTION_DOWNGRADE_PENDING","Cancel the scheduled downgrade before recording renewal payment.");}
    const price=await tx.query<{plan_key:string;amount:string;currency:string;billing_period:string}>("SELECT price.plan_key,price.amount,price.currency,price.billing_period FROM public.customer_plan_prices price JOIN public.customer_plans plan USING(plan_key) JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.plan_key=price.plan_key AND version.purchasable WHERE price.id=$1 AND price.is_active AND plan.is_active FOR SHARE OF price,plan,version",[input.priceId]);
    const selected=price.rows[0];
    const cashQuote=selected?await quoteCustomerPrice(tx,{customerId:input.customerId,planKey:selected.plan_key,billingPeriod:selected.billing_period,defaultAmount:Number(selected.amount)}):null;
    if(!selected||!cashQuote||selected.plan_key!==input.planKey||cashQuote.amount!==input.amount||selected.currency.trim()!==input.currency.trim()||!(selected.billing_period==="monthly"||selected.billing_period==="annual"))throw new ApiError(422,"CASH_PAYMENT_TERMS_INVALID","The amount, currency, billing model, and plan must match an active configured monthly or annual price.");
    const lifecycle=await tx.query("SELECT customer_id FROM public.customer_lifecycles WHERE customer_id=$1 FOR UPDATE",[input.customerId]);
    if(!lifecycle.rowCount)throw new ApiError(404,"CUSTOMER_NOT_FOUND","The customer lifecycle was not found.");
    const requestId=input.idempotencyKey;
    const request=await tx.query<{id:string}>(`INSERT INTO public.customer_plan_change_requests(id,customer_id,current_plan_key,requested_plan_key,request_type,status,message,decided_by_user_id,decided_at,decision_reason)
      VALUES($1,$2,$3,$4,$5,'approved',$6,$7,transaction_timestamp(),$8)
      ON CONFLICT(id) DO NOTHING RETURNING id`,[requestId,input.customerId,current,input.planKey,renewal?"renewal":"plan_change",input.note?.trim()||null,adminId,cashPaymentDecisionReason(input.paidAt != null)]);
    if(!request.rows[0]){
      const conflicted=await findCashPaymentOperation(tx,input.idempotencyKey);
      return replayCashPayment(conflicted.rows[0],replayInput);
    }
    const payment=await tx.query<{id:string;customer_id:string;plan_key:string;price_id:string;amount:string;currency:string;paid_at:string}>(`INSERT INTO public.admin_cash_payments(customer_id,plan_change_request_id,plan_key,price_id,amount,currency,accepted_by_user_id,paid_at,note,reference,account_category_key)
      VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz,transaction_timestamp()),$9,$10,$11) RETURNING id,customer_id,plan_key,price_id,amount,currency,to_char(paid_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS paid_at`,[input.customerId,requestId,input.planKey,input.priceId,cashQuote.amount,selected.currency.trim(),adminId,input.paidAt??null,input.note?.trim()||null,input.reference?.trim()||null,cashQuote.accountCategoryKey]);
    const cash=payment.rows[0];
    if(!cash||cash.customer_id!==input.customerId||cash.plan_key!==input.planKey||cash.price_id!==input.priceId||Number(cash.amount)!==cashQuote.amount||cash.currency.trim()!==selected.currency.trim())throw new Error("The recorded cash payment does not match its validated customer, plan, price, amount, and currency.");
    // The cash table is immutable and has no version reference. Keep its original
    // terms untouched and bind a separate snapshot to it through source_cash_payment_id.
    const cashPriceVersion=await tx.query<{id:string}>(`INSERT INTO public.customer_plan_price_versions
      (source_price_id,source_cash_payment_id,plan_key,currency,billing_period,amount,purchasable,provenance,source_recorded_at)
      VALUES($1,$2,$3,$4,$5,$6,false,'legacy_payment_snapshot',$7) RETURNING id`,
    [cash.price_id,cash.id,cash.plan_key,cash.currency.trim(),selected.billing_period,cash.amount,cash.paid_at]);
    if(!cashPriceVersion.rows[0]?.id)throw new Error("Cash payment price snapshot insert did not return its identifier.");
    await tx.query("INSERT INTO public.admin_cash_payment_audit_events(payment_id,admin_user_id,action,reason) VALUES($1,$2,'recorded',$3)",[payment.rows[0]!.id,adminId,input.note?.trim()||null]);
    if(!renewal)await tx.query("UPDATE public.customer_plan_assignments SET plan_key=$2,assigned_at=clock_timestamp(),updated_at=clock_timestamp() WHERE user_id=$1",[input.customerId,input.planKey]);
    await tx.query("INSERT INTO public.customer_plan_assignment_events(customer_id,previous_plan_key,new_plan_key,actor_admin_user_id,reason,request_id) VALUES($1,$2,$3,$4,$5,$6)",[input.customerId,current,input.planKey,adminId,`Cash payment ${payment.rows[0]!.id} accepted${input.note?`: ${input.note.trim()}`:""}`.slice(0,500),requestId]);
    const activation=await activateVerifiedSubscription(tx,{customerId:input.customerId,planKey:input.planKey,requestType:renewal?"renewal":"plan_change",adminId,planChangeRequestId:requestId,cashPaymentId:cash.id,purchasedAt:cash.paid_at,billingPeriod:selected.billing_period,reason:input.note});
    await createCustomerNotificationOnce(tx,{userId:input.customerId,type:"payment_approved",title:"Payment confirmed",message:"Your cash payment was recorded and your plan has been updated.",targetPath:"/customer/subscription",sourceEventType:"payment.approved",sourceEventId:cash.id});
    return{paymentId:cash.id,customerId:input.customerId,planKey:input.planKey,method:"cash" as const,amount:input.amount,currency:input.currency.trim(),paidAt:cash.paid_at,subscriptionExpiresAt:activation.expiresAt};
  },getPool);
}

/** Records administrator-accepted cash against an existing website billing request. */
export async function recordAdminWebsiteCashPayment(input:{idempotencyKey:string;websiteId:string;customerId:string;planKey:string;priceId:string;amount:number;currency:string;paidAt?:string|null;reference?:string;note?:string},adminId:string,getPool:GetPool){
  return withTransaction(async tx=>{
    const admin=await tx.query("SELECT id FROM public.users WHERE id=$1 AND platform_role='admin' AND is_active FOR SHARE",[adminId]);if(!admin.rowCount)throw new ApiError(403,"ADMIN_ACCOUNT_REQUIRED","An active platform administrator is required.");
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[`admin-website-cash:${input.idempotencyKey}`]);
    const existingCash=await tx.query<{id:string;amount:string;currency:string;paid_at:Date|string;plan_key:string;customer_id:string;website_id:string|null}>("SELECT id,amount,currency,paid_at,plan_key,customer_id,website_id FROM public.admin_cash_payments WHERE plan_change_request_id=$1 FOR UPDATE",[input.idempotencyKey]);
    if(existingCash.rows[0]){const row=existingCash.rows[0];if(row.customer_id!==input.customerId||row.website_id!==input.websiteId||row.plan_key!==input.planKey||Number(row.amount)!==input.amount||row.currency.trim()!==input.currency.trim())throw new ApiError(409,"CASH_PAYMENT_IDEMPOTENCY_CONFLICT","This website request already has a different cash payment.");return{paymentId:String(row.id),customerId:input.customerId,websiteId:input.websiteId,planKey:input.planKey,method:"cash" as const,amount:Number(row.amount),currency:row.currency.trim(),paidAt:new Date(row.paid_at).toISOString()};}
    const request=await tx.query<{customer_id:string;website_id:string|null;current_plan_key:string;requested_plan_key:string;request_type:string;billing_period:string|null;status:string}>("SELECT customer_id,website_id,current_plan_key,requested_plan_key,request_type,billing_period,status FROM public.customer_plan_change_requests WHERE id=$1 FOR UPDATE",[input.idempotencyKey]);const change=request.rows[0];if(!change||change.customer_id!==input.customerId||change.website_id!==input.websiteId)throw new ApiError(404,"WEBSITE_PLAN_CHANGE_NOT_FOUND","The website billing request was not found.");if(change.status!=="awaiting_payment")throw new ApiError(409,"WEBSITE_PLAN_CHANGE_NOT_AWAITING_PAYMENT","The website request is no longer awaiting payment.");if(change.requested_plan_key!==input.planKey||!change.billing_period)throw new ApiError(409,"CASH_PAYMENT_TERMS_INVALID","Cash terms must match the selected website request.");
    const site=await tx.query<{category_key:string}>(`SELECT CASE WHEN draft.catalog_template_id IN ('restaurant-heritage','restaurant-modern') THEN 'restaurant' WHEN draft.catalog_template_id IN ('personal-portfolio','personal-brand','personal-editorial') OR (draft.catalog_template_id IS NULL AND draft.template_key='personal') THEN 'personal' WHEN draft.catalog_template_id='ecommerce-brutalist' THEN 'e-commerce' WHEN draft.catalog_template_id LIKE 'generated-%' THEN COALESCE((SELECT generated.category_key FROM public.generated_cafe_templates generated WHERE generated.template_id=draft.catalog_template_id),'cafe-bakery') ELSE 'cafe-bakery' END AS category_key FROM public.websites website JOIN public.website_memberships owner ON owner.website_id=website.id AND owner.user_id=$2 AND owner.role='owner' JOIN public.website_drafts draft ON draft.website_id=website.id WHERE website.id=$1 FOR KEY SHARE OF website`,[input.websiteId,input.customerId]);if(!site.rows[0])throw new ApiError(404,"WEBSITE_NOT_FOUND","The website was not found.");
    const price=await tx.query<{plan_key:string;amount:string;currency:string;billing_period:string;current_price_version_id:string}>("SELECT price.plan_key,price.amount,price.currency,price.billing_period,price.current_price_version_id FROM public.customer_plan_prices price JOIN public.customer_plans plan USING(plan_key) JOIN public.customer_plan_price_versions version ON version.id=price.current_price_version_id AND version.purchasable WHERE price.id=$1 AND price.is_active AND plan.is_active AND plan.is_public FOR SHARE OF price,plan,version",[input.priceId]);const configured=price.rows[0];if(!configured||configured.plan_key!==input.planKey||configured.billing_period!==change.billing_period)throw new ApiError(422,"CASH_PAYMENT_TERMS_INVALID","Choose the active plan price and period attached to the website request.");
    const category=await tx.query<{amount:string|number|null}>("SELECT amount FROM public.customer_plan_category_prices WHERE category_key=$1 AND plan_key=$2 AND billing_period=$3 AND currency='ETB' FOR SHARE",[site.rows[0].category_key,input.planKey,change.billing_period]);const cashQuote=selectEffectiveAmount(Number(configured.amount),category.rows[0]?.amount);if(cashQuote.amount!==input.amount||configured.currency.trim()!==input.currency.trim())throw new ApiError(422,"CASH_PAYMENT_TERMS_INVALID","The amount and currency must match this website's configured price.");
    const effective=await tx.query<{plan_key:string;status:string}>("SELECT plan_key,status FROM public.customer_subscriptions WHERE website_id=$1 AND customer_id=$2 FOR UPDATE",[input.websiteId,input.customerId]);const current=effective.rows[0]?.status==="active"?effective.rows[0].plan_key:"legacy_free";if(current!==change.current_plan_key)throw new ApiError(409,"WEBSITE_PLAN_CHANGED","This website's plan changed after the request was created.");
    const paidAt=input.paidAt??null;const cash=await tx.query<{id:string;paid_at:Date|string}>(`INSERT INTO public.admin_cash_payments(customer_id,website_id,plan_change_request_id,plan_key,price_id,amount,currency,accepted_by_user_id,paid_at,note,reference)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::timestamptz,transaction_timestamp()),$10,$11) RETURNING id,paid_at`,[input.customerId,input.websiteId,input.idempotencyKey,input.planKey,input.priceId,cashQuote.amount,configured.currency.trim(),adminId,paidAt,input.note?.trim()||null,input.reference?.trim()||null]);const cashId=cash.rows[0]?.id;if(!cashId)throw new Error("Website cash payment insert did not return its identifier.");
    const snapshot=await tx.query("INSERT INTO public.customer_plan_price_versions(source_price_id,source_cash_payment_id,plan_key,currency,billing_period,amount,purchasable,provenance,source_recorded_at) VALUES($1,$2,$3,$4,$5,$6,false,'legacy_payment_snapshot',$7)",[input.priceId,cashId,input.planKey,configured.currency.trim(),configured.billing_period,cashQuote.amount,cash.rows[0]!.paid_at]);void snapshot;
    await tx.query("INSERT INTO public.admin_cash_payment_audit_events(payment_id,admin_user_id,action,reason) VALUES($1,$2,'recorded',$3)",[cashId,adminId,input.note?.trim()||null]);
    await activateWebsiteSubscription(tx,{customerId:input.customerId,websiteId:input.websiteId,planKey:input.planKey,billingPeriod:configured.billing_period,requestType:change.request_type as "plan_change"|"renewal",startedAt:cash.rows[0]!.paid_at,endsAt:calculateBillingPeriodEnd(cash.rows[0]!.paid_at,configured.billing_period),requestId:input.idempotencyKey,cashPaymentId:cashId,adminId});
    await tx.query("UPDATE public.customer_plan_change_requests SET status='approved',decided_by_user_id=$2,decided_at=clock_timestamp(),decision_reason=$3 WHERE id=$1",[input.idempotencyKey,adminId,input.note?.trim()||"Website cash payment accepted."]);
    await createCustomerNotificationOnce(tx,{userId:input.customerId,type:"payment_approved",title:"Website payment confirmed",message:"An administrator recorded payment for the selected website. Its subscription is now active.",targetPath:"/customer/subscription",sourceEventType:"payment.approved",sourceEventId:cashId});
    return{paymentId:cashId,customerId:input.customerId,websiteId:input.websiteId,planKey:input.planKey,method:"cash" as const,amount:input.amount,currency:input.currency.trim(),paidAt:new Date(cash.rows[0]!.paid_at).toISOString()};
  },getPool);
}
