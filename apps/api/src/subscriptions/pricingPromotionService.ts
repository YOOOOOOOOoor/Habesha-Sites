import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import type { PlanKey } from "@habesha/contracts";
import { calculateFixedPremiumMonthlyPrice } from "@habesha/contracts";
export { calculateFixedPremiumMonthlyPrice } from "@habesha/contracts";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

export function calculateAutomaticYearlyPrice(monthlyAmount: number) {
  if (!Number.isFinite(monthlyAmount) || monthlyAmount < 0 || !Number.isInteger(monthlyAmount * 100)) throw new RangeError("Monthly price must be a non-negative amount with at most two decimals.");
  return Math.round(monthlyAmount * 1200) / 100;
}


export function calculatePercentageDiscount(amount: number, percentage: number) {
  if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(percentage) || percentage <= 0 || percentage > 100) throw new RangeError("A non-negative price and percentage from 0 to 100 are required.");
  const cents = Math.round(amount * 100);
  const finalCents = Math.round(cents * (100 - percentage) / 100);
  return { discountAmount: (cents - finalCents) / 100, finalAmount: finalCents / 100 };
}

function promotion(row: Record<string, unknown>, now = Date.now()) {
  const startsAt = new Date(row.starts_at as Date | string).toISOString();
  const endsAt = new Date(row.ends_at as Date | string).toISOString();
  const active = Boolean(row.is_active);
  const status = !active ? "deactivated" : Date.parse(startsAt) > now ? "scheduled" : Date.parse(endsAt) <= now ? "expired" : "active";
  return { id: String(row.id), name: String(row.name), planKey: row.plan_key as PlanKey, billingPeriod: String(row.billing_period) as "monthly" | "annual" | "both", percentage: Number(row.percentage), startsAt, endsAt, reason: String(row.reason), isActive: active, status, createdAt: new Date(row.created_at as Date | string).toISOString(), deactivatedAt: row.deactivated_at ? new Date(row.deactivated_at as Date | string).toISOString() : null };
}

export async function listAdminPromotions(getPool: GetPool, now = Date.now()) {
  const client = await getPool().connect();
  try {
    const [rows, audit] = await Promise.all([
      client.query<Record<string, unknown>>("SELECT * FROM public.customer_plan_promotions ORDER BY starts_at DESC,created_at DESC"),
      client.query<Record<string, unknown>>("SELECT id,promotion_id,action,reason,occurred_at FROM public.customer_plan_promotion_audit_events ORDER BY occurred_at DESC LIMIT 100"),
    ]);
    return { promotions: rows.rows.map(row => promotion(row, now)), audit: audit.rows.map(row => ({ id: String(row.id), promotionId: String(row.promotion_id), action: row.action, reason: String(row.reason), occurredAt: new Date(row.occurred_at as Date | string).toISOString() })) };
  } finally { client.release(); }
}

export async function createPlanPromotion(input: { name: string; planKey: PlanKey; billingPeriod: "monthly" | "annual" | "both"; percentage: number; startsAt: string; endsAt: string; reason: string }, actorId: string, getPool: GetPool) {
  if (!(input.percentage > 0 && input.percentage <= 100) || !Number.isInteger(input.percentage * 100) || Date.parse(input.endsAt) <= Date.parse(input.startsAt)) throw new ApiError(422, "PROMOTION_TERMS_INVALID", "Enter a percentage from 0.01 to 100 and an end time after the start time.");
  return withTransaction(async tx => {
    await tx.query("SELECT plan_key FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE", [input.planKey]);
    const overlaps = await tx.query("SELECT 1 FROM public.customer_plan_promotions WHERE plan_key=$1 AND is_active AND starts_at<$3 AND ends_at>$2 AND (billing_period='both' OR $4='both' OR billing_period=$4) LIMIT 1", [input.planKey,input.startsAt,input.endsAt,input.billingPeriod]);
    if (overlaps.rows[0]) throw new ApiError(409, "PROMOTION_OVERLAP", "An active or scheduled promotion already overlaps this plan and billing period.");
    const saved = await tx.query<Record<string, unknown>>("INSERT INTO public.customer_plan_promotions(name,plan_key,billing_period,percentage,starts_at,ends_at,created_by_user_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *", [input.name.trim(),input.planKey,input.billingPeriod,input.percentage,input.startsAt,input.endsAt,actorId,input.reason.trim()]);
    const row = saved.rows[0]!;
    await tx.query("INSERT INTO public.customer_plan_promotion_audit_events(promotion_id,admin_user_id,action,new_value,reason) VALUES($1,$2,'created',$3::jsonb,$4)", [row.id,actorId,JSON.stringify({ name: row.name, planKey: row.plan_key, billingPeriod: row.billing_period, percentage: row.percentage, startsAt: row.starts_at, endsAt: row.ends_at }),input.reason.trim()]);
    return promotion(row);
  }, getPool);
}

export async function updatePlanPromotion(id:string,input:{name:string;planKey:PlanKey;billingPeriod:"monthly"|"annual"|"both";percentage:number;startsAt:string;endsAt:string;reason:string},actorId:string,getPool:GetPool){
  if(!(input.percentage>0&&input.percentage<=100)||!Number.isInteger(input.percentage*100)||Date.parse(input.endsAt)<=Date.parse(input.startsAt))throw new ApiError(422,"PROMOTION_TERMS_INVALID","Enter a percentage from 0.01 to 100 and an end time after the start time.");
  return withTransaction(async tx=>{
    const currentResult=await tx.query<Record<string,unknown>>("SELECT * FROM public.customer_plan_promotions WHERE id=$1 FOR UPDATE",[id]);const current=currentResult.rows[0];if(!current)throw new ApiError(404,"PROMOTION_NOT_FOUND","The promotion was not found.");if(!current.is_active)throw new ApiError(409,"PROMOTION_INACTIVE","Deactivated promotions cannot be edited; create a new promotion instead.");
    await tx.query("SELECT plan_key FROM public.customer_plans WHERE plan_key=$1 FOR UPDATE",[input.planKey]);
    const overlaps=await tx.query("SELECT 1 FROM public.customer_plan_promotions WHERE id<>$1 AND plan_key=$2 AND is_active AND starts_at<$4 AND ends_at>$3 AND (billing_period='both' OR $5='both' OR billing_period=$5) LIMIT 1",[id,input.planKey,input.startsAt,input.endsAt,input.billingPeriod]);if(overlaps.rows[0])throw new ApiError(409,"PROMOTION_OVERLAP","An active or scheduled promotion already overlaps this plan and billing period.");
    const saved=await tx.query<Record<string,unknown>>("UPDATE public.customer_plan_promotions SET name=$2,plan_key=$3,billing_period=$4,percentage=$5,starts_at=$6,ends_at=$7,reason=$8 WHERE id=$1 RETURNING *",[id,input.name.trim(),input.planKey,input.billingPeriod,input.percentage,input.startsAt,input.endsAt,input.reason.trim()]);
    await tx.query("INSERT INTO public.customer_plan_promotion_audit_events(promotion_id,admin_user_id,action,previous_value,new_value,reason) VALUES($1,$2,'updated',$3::jsonb,$4::jsonb,$5)",[id,actorId,JSON.stringify({name:current.name,planKey:current.plan_key,billingPeriod:current.billing_period,percentage:current.percentage,startsAt:current.starts_at,endsAt:current.ends_at}),JSON.stringify({name:input.name.trim(),planKey:input.planKey,billingPeriod:input.billingPeriod,percentage:input.percentage,startsAt:input.startsAt,endsAt:input.endsAt}),input.reason.trim()]);
    return promotion(saved.rows[0]!);
  },getPool);
}

export async function deactivatePlanPromotion(id: string, actorId: string, reason: string, getPool: GetPool) {
  if (!reason.trim()) throw new ApiError(422, "PROMOTION_REASON_REQUIRED", "A reason is required.");
  return withTransaction(async tx => {
    const current = await tx.query<Record<string, unknown>>("SELECT * FROM public.customer_plan_promotions WHERE id=$1 FOR UPDATE", [id]);
    const row = current.rows[0];
    if (!row) throw new ApiError(404, "PROMOTION_NOT_FOUND", "The promotion was not found.");
    if (!row.is_active) return promotion(row);
    const updated = await tx.query<Record<string, unknown>>("UPDATE public.customer_plan_promotions SET is_active=false,deactivated_by_user_id=$2,deactivated_at=clock_timestamp() WHERE id=$1 RETURNING *", [id,actorId]);
    await tx.query("INSERT INTO public.customer_plan_promotion_audit_events(promotion_id,admin_user_id,action,previous_value,new_value,reason) VALUES($1,$2,'deactivated',$3::jsonb,$4::jsonb,$5)", [id,actorId,JSON.stringify({ isActive: true }),JSON.stringify({ isActive: false }),reason.trim()]);
    return promotion(updated.rows[0]!);
  }, getPool);
}
