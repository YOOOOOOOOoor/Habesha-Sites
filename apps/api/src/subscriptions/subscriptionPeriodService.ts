import { randomUUID } from "node:crypto";
import type { DatabaseQueryExecutor } from "../database/pool.js";

/** Writes the canonical account subscription projection and its immutable paid/manual period.
 * Call inside the same transaction that creates the legacy subscription event. */
export async function recordCanonicalSubscriptionPeriod(tx: DatabaseQueryExecutor, input: {
  customerId: string; planKey: string; eventId: string; startedAt: Date | string; endsAt: Date | string | null;
  paymentRequestId?: string; cashPaymentId?: string; purchasedAt?: Date | string | null;
}) {
  const subscription = await tx.query<{ id: string; current_period_id: string | null }>(
    `INSERT INTO public.customer_subscriptions(customer_id,plan_key,status,provenance)
     VALUES($1,$2,'active','canonical_activation')
     ON CONFLICT(customer_id) WHERE website_id IS NULL DO UPDATE SET plan_key=EXCLUDED.plan_key,status='active',updated_at=clock_timestamp()
     RETURNING id,current_period_id`, [input.customerId,input.planKey]);
  const account = subscription.rows[0]!;
  const config = await tx.query<{ id: string; display_name: string; feature_snapshot: unknown }>(
    `SELECT version.id,version.display_name,version.feature_snapshot
     FROM public.customer_plans plan JOIN public.customer_plan_configuration_versions version
       ON version.id=plan.current_configuration_version_id
     WHERE plan.plan_key=$1 FOR SHARE OF plan,version`, [input.planKey]);
  if (!config.rows[0]) throw new Error(`No published plan configuration version exists for ${input.planKey}.`);
  const price = input.paymentRequestId
    ? await tx.query<{ billing_period: string | null; price_version_id: string | null }>("SELECT billing_period,price_version_id FROM public.customer_payment_requests WHERE id=$1",[input.paymentRequestId])
    : input.cashPaymentId
      ? await tx.query<{ billing_period: string | null; price_version_id: string }>(
          `SELECT version.billing_period,version.id AS price_version_id
           FROM public.admin_cash_payments cash
           JOIN public.customer_plan_price_versions version
             ON version.source_cash_payment_id=cash.id
            AND version.source_price_id=cash.price_id
            AND version.plan_key=cash.plan_key
            AND btrim(version.currency)=btrim(cash.currency)
            AND version.amount=cash.amount
           WHERE cash.id=$1 AND cash.customer_id=$2 AND cash.plan_key=$3`,[input.cashPaymentId,input.customerId,input.planKey])
      : { rows: [] as Array<{ billing_period: string | null; price_version_id: string | null }> };
  if ((input.paymentRequestId || input.cashPaymentId) && !price.rows[0]) throw new Error("No matching immutable price snapshot exists for the subscription payment.");
  const sequence = await tx.query<{ next_sequence: number }>(
    "SELECT coalesce(max(sequence_number),0)+1 AS next_sequence FROM public.customer_subscription_periods WHERE subscription_id=$1",[account.id]);
  const periodId = randomUUID();
  await tx.query(
    `INSERT INTO public.customer_subscription_periods
      (id,subscription_id,customer_id,sequence_number,plan_key,plan_display_name,billing_period,configuration_version_id,price_version_id,started_at,ends_at,purchased_at,source_kind,provenance,benefit_provenance,benefit_snapshot,payment_request_id,cash_payment_id,source_event_id)
     VALUES($1,$2,$3,$4,$5,$6,$7::text,$8,$9::uuid,$10,$11,$12::timestamptz,$13,'canonical_activation','verified_version',$14::jsonb,$15::uuid,$16::uuid,$17)`,
    [periodId,account.id,input.customerId,sequence.rows[0]!.next_sequence,input.planKey,config.rows[0].display_name,
      price.rows[0]?.billing_period ?? null,config.rows[0].id,price.rows[0]?.price_version_id ?? null,input.startedAt,input.endsAt,
      input.purchasedAt ?? null,input.paymentRequestId ? "payment" : input.cashPaymentId ? "cash" : "manual",JSON.stringify(config.rows[0].feature_snapshot),input.paymentRequestId ?? null,input.cashPaymentId ?? null,input.eventId]);
  const renewalBillingPeriod = price.rows[0]?.billing_period ?? (input.planKey === "premium" ? "manual" : null);
  // Test Plan has no renewal billing period, so node-postgres sends $3 as NULL.
  // Type it explicitly for PostgreSQL before COALESCE resolves the expression.
  await tx.query("UPDATE public.customer_subscriptions SET current_period_id=$2,renewal_billing_period=COALESCE($3::text,renewal_billing_period),updated_at=clock_timestamp() WHERE id=$1",[account.id,periodId,renewalBillingPeriod]);
  await tx.query("INSERT INTO public.customer_subscription_event_period_links(event_id,period_id,customer_id,plan_key) VALUES($1,$2,$3,$4)",[input.eventId,periodId,input.customerId,input.planKey]);
  return { subscriptionId: account.id, periodId };
}
