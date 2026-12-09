import type { CustomerNotification } from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { renderBillingNotificationEmail } from "./notificationEmailTemplates.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const EMAIL_TYPES: CustomerNotification["type"][] = [
  "payment_submitted", "payment_approved", "payment_rejected", "subscription_activated", "subscription_renewed",
  "subscription_expired", "subscription_grace_started", "subscription_cancellation_scheduled", "subscription_reactivated",
  "subscription_downgrade_scheduled", "subscription_downgrade_cancelled", "subscription_downgrade_applied",
  "trial_granted", "trial_expired", "business_plus_activated", "business_plus_reactivated", "business_plus_deactivated",
  "subscription_billing_period_changed",
  "subscription_expiring_7_days", "subscription_expiring_1_day",
];
export const EMAIL_DELIVERY_MAX_ATTEMPTS = 5;
export const EMAIL_DELIVERY_LEASE_MS = 60_000;
export const EMAIL_DELIVERY_BATCH_SIZE = 25;

async function currentAttempt(tx: DatabaseQueryExecutor, deliveryId: string, expectedAttempt: number): Promise<void> {
  const result = await tx.query<{ attempt_count: number; status: string }>(`SELECT delivery.attempt_count,attempt.status
    FROM public.customer_notification_email_deliveries delivery
    JOIN public.customer_notification_email_delivery_attempts attempt
      ON attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count
    WHERE delivery.id=$1 FOR UPDATE OF delivery,attempt`, [deliveryId]);
  const current = result.rows[0];
  if (!current || Number(current.attempt_count) !== expectedAttempt || current.status !== "sending") {
    throw new Error("Email delivery claim is stale or no longer sending.");
  }
}

export type NotificationEmailJob = {
  id: string; notificationId: string; recipientEmail: string; customerName: string; attemptCount: number;
  notification: Pick<CustomerNotification, "type" | "title" | "message" | "targetPath">;
};
export type EmailProviderMessage = { to: string; subject: string; text: string; html: string };
export interface NotificationEmailProvider {
  send(message: EmailProviderMessage): Promise<{ providerMessageId?: string }>;
}
export interface NotificationEmailDeliveryStore {
  enqueueEligible(limit: number): Promise<number>;
  claim(limit: number, maxAttempts: number, leaseMs: number): Promise<NotificationEmailJob[]>;
  markSending(id: string, attemptNumber: number, leaseMs: number): Promise<void>;
  markAccepted(id: string, attemptNumber: number, providerMessageId?: string): Promise<void>;
  scheduleRetry(id: string, attemptNumber: number, code: string, safeMessage: string, retryAt: Date): Promise<void>;
  markFailed(id: string, attemptNumber: number, status: "failed" | "permanently_failed", code: string, safeMessage: string, attemptOutcome: "retryable_failure" | "permanent_failure"): Promise<void>;
  markUncertain(id: string, attemptNumber: number, code: string, safeMessage: string): Promise<void>;
}

export function createNotificationEmailDeliveryStore(getPool: GetPool): NotificationEmailDeliveryStore {
  return {
    async enqueueEligible(limit) {
      const client = await getPool().connect();
      try {
        const result = await client.query(`
          INSERT INTO public.customer_notification_email_deliveries
            (notification_id,user_id,recipient_email,status,attempt_count,next_attempt_at,last_error_code,last_error_message)
          SELECT notification.id,notification.user_id,
            CASE WHEN customer.email_verified_at IS NOT NULL AND lower(btrim(customer.email)) ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'
              THEN lower(btrim(customer.email)) ELSE NULL END,
            CASE WHEN customer.email_verified_at IS NOT NULL AND lower(btrim(customer.email)) ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'
              THEN 'pending' ELSE 'suppressed' END,
            0,
            CASE WHEN customer.email_verified_at IS NOT NULL AND lower(btrim(customer.email)) ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'
              THEN clock_timestamp() ELSE NULL END,
            CASE WHEN customer.email_verified_at IS NULL THEN 'EMAIL_NOT_VERIFIED'
              WHEN lower(btrim(customer.email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$' THEN 'EMAIL_ADDRESS_INVALID' ELSE NULL END,
            CASE WHEN customer.email_verified_at IS NULL THEN 'Address is not verified.'
              WHEN lower(btrim(customer.email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$' THEN 'Address is invalid.' ELSE NULL END
          FROM public.customer_notifications notification
          JOIN public.users customer ON customer.id=notification.user_id
          CROSS JOIN public.customer_notification_email_settings settings
          WHERE notification.created_at>=settings.enabled_from
            AND notification.notification_type=ANY($1::text[])
            AND NOT EXISTS (SELECT 1 FROM public.customer_notification_email_deliveries delivery WHERE delivery.notification_id=notification.id)
          ORDER BY notification.created_at,notification.id
          LIMIT $2 ON CONFLICT(notification_id) WHERE resend_of_delivery_id IS NULL DO NOTHING`, [EMAIL_TYPES, limit]);
        return result.rowCount ?? 0;
      } finally { client.release(); }
    },
    async claim(limit, maxAttempts, leaseMs) {
      return withTransaction(async (tx) => {
        await tx.query(`UPDATE public.customer_notification_email_delivery_attempts attempt
          SET status='uncertain',finished_at=clock_timestamp(),error_code='SMTP_OUTCOME_UNKNOWN',
              error_message='SMTP acceptance could not be confirmed after the worker lease expired.'
          FROM public.customer_notification_email_deliveries delivery
          WHERE attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count
            AND attempt.status='sending' AND delivery.status='processing'
            AND delivery.lease_expires_at<=clock_timestamp()`);
        await tx.query(`UPDATE public.customer_notification_email_deliveries delivery
          SET status='uncertain',lease_expires_at=NULL,next_attempt_at=NULL,
              last_error_code='SMTP_OUTCOME_UNKNOWN',
              last_error_message='SMTP acceptance could not be confirmed after the worker lease expired.',updated_at=clock_timestamp()
          WHERE delivery.status='processing' AND delivery.lease_expires_at<=clock_timestamp()
            AND NOT EXISTS (SELECT 1 FROM public.customer_notification_email_delivery_attempts attempt
              WHERE attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count AND attempt.status='claimed')`);
        await tx.query(`UPDATE public.customer_notification_email_delivery_attempts attempt
          SET status='abandoned',finished_at=clock_timestamp(),error_code='WORKER_STOPPED_BEFORE_SEND',
              error_message='The delivery worker stopped before invoking SMTP; retry is safe.'
          FROM public.customer_notification_email_deliveries delivery
          WHERE attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count
            AND attempt.status='claimed' AND delivery.status='processing'
            AND delivery.lease_expires_at<=clock_timestamp()`);
        await tx.query(`UPDATE public.customer_notification_email_deliveries delivery
          SET status='suppressed',recipient_email=NULL,next_attempt_at=NULL,lease_expires_at=NULL,
              last_error_code='EMAIL_NOT_VERIFIED',last_error_message='Address is no longer verified.',updated_at=clock_timestamp()
          WHERE (delivery.status='pending' OR (delivery.status='processing' AND delivery.lease_expires_at<=clock_timestamp()
              AND EXISTS (SELECT 1 FROM public.customer_notification_email_delivery_attempts attempt
                WHERE attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count AND attempt.status IN ('claimed','abandoned'))))
            AND NOT EXISTS (SELECT 1 FROM public.users customer WHERE customer.id=delivery.user_id
              AND customer.email_verified_at IS NOT NULL AND lower(btrim(customer.email))=delivery.recipient_email)`);
        await tx.query(`UPDATE public.customer_notification_email_deliveries delivery
          SET status=CASE WHEN delivery.attempt_count >= $1 THEN 'failed' ELSE 'pending' END,
              lease_expires_at=NULL,
              next_attempt_at=CASE WHEN delivery.attempt_count >= $1 THEN NULL
                ELSE clock_timestamp()+LEAST(3600000::numeric,30000::numeric*power(2,LEAST(delivery.attempt_count-1,7)))::bigint*interval '1 millisecond' END,
              last_error_code='WORKER_STOPPED_BEFORE_SEND',
              last_error_message=CASE WHEN delivery.attempt_count >= $1 THEN 'Retry limit reached after workers stopped before SMTP.'
                ELSE 'Worker stopped before invoking SMTP; retry scheduled.' END,
              updated_at=clock_timestamp()
          WHERE delivery.status='processing' AND delivery.lease_expires_at<=clock_timestamp()
            AND EXISTS (SELECT 1 FROM public.customer_notification_email_delivery_attempts attempt
              WHERE attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count AND attempt.status='abandoned')` , [maxAttempts]);
        const claimed = await tx.query<{ id: string }>(`WITH candidates AS (
            SELECT delivery.id FROM public.customer_notification_email_deliveries delivery
            JOIN public.users customer ON customer.id=delivery.user_id
            WHERE delivery.attempt_count<$2 AND customer.email_verified_at IS NOT NULL
              AND lower(btrim(customer.email))=delivery.recipient_email
              AND (delivery.status='pending' AND delivery.next_attempt_at<=clock_timestamp()
                OR delivery.status='processing' AND delivery.lease_expires_at<=clock_timestamp())
            ORDER BY delivery.created_at,delivery.id LIMIT $1 FOR UPDATE OF delivery SKIP LOCKED
          )
          UPDATE public.customer_notification_email_deliveries delivery
          SET status='processing',attempt_count=delivery.attempt_count+1,lease_expires_at=clock_timestamp()+($3::int*interval '1 millisecond'),next_attempt_at=NULL,updated_at=clock_timestamp()
          FROM candidates WHERE delivery.id=candidates.id RETURNING delivery.id`, [limit, maxAttempts, leaseMs]);
        if (!claimed.rows.length) return [];
        const ids = claimed.rows.map((row) => row.id);
        await tx.query(`INSERT INTO public.customer_notification_email_delivery_attempts(delivery_id,attempt_number,status)
          SELECT delivery.id,delivery.attempt_count,'claimed' FROM public.customer_notification_email_deliveries delivery
          WHERE delivery.id=ANY($1::uuid[])`, [ids]);
        const jobs = await tx.query<Record<string, unknown>>(`SELECT delivery.id,delivery.notification_id,delivery.recipient_email,delivery.attempt_count,
            customer.display_name,notification.notification_type,notification.title,notification.message,notification.target_path
          FROM public.customer_notification_email_deliveries delivery
          JOIN public.customer_notifications notification ON notification.id=delivery.notification_id
          JOIN public.users customer ON customer.id=delivery.user_id
          WHERE delivery.id=ANY($1::uuid[]) ORDER BY delivery.created_at,delivery.id`, [ids]);
        return jobs.rows.map((row) => ({
          id: String(row.id), notificationId: String(row.notification_id), recipientEmail: String(row.recipient_email),
          customerName: String(row.display_name), attemptCount: Number(row.attempt_count),
          notification: { type: row.notification_type as CustomerNotification["type"], title: String(row.title), message: String(row.message), targetPath: row.target_path === null ? null : String(row.target_path) },
        }));
      }, getPool);
    },
    async markSending(id, attemptNumber, leaseMs) {
      await withTransaction(async (tx) => {
        const result = await tx.query(`UPDATE public.customer_notification_email_deliveries delivery
          SET lease_expires_at=clock_timestamp()+($3::int*interval '1 millisecond'),updated_at=clock_timestamp()
          FROM public.customer_notification_email_delivery_attempts attempt
          WHERE delivery.id=$1 AND attempt.delivery_id=delivery.id AND attempt.attempt_number=delivery.attempt_count
            AND delivery.attempt_count=$2 AND attempt.status='claimed' AND delivery.status='processing' AND delivery.lease_expires_at>clock_timestamp()
          RETURNING delivery.id`, [id,attemptNumber,leaseMs]);
        if (!result.rowCount) throw new Error("Email delivery claim was no longer active before SMTP send.");
        const sending = await tx.query(`UPDATE public.customer_notification_email_delivery_attempts attempt
          SET status='sending',send_started_at=clock_timestamp()
          WHERE attempt.delivery_id=$1 AND attempt.attempt_number=$2 AND attempt.status='claimed' RETURNING attempt.id`, [id,attemptNumber]);
        if (!sending.rowCount) throw new Error("Email delivery attempt changed before SMTP send.");
      }, getPool);
    },
    async markAccepted(id, attemptNumber, providerMessageId) {
      await withTransaction(async (tx) => {
        await currentAttempt(tx,id,attemptNumber);
        const result = await tx.query(`UPDATE public.customer_notification_email_deliveries
        SET status='accepted',accepted_at=clock_timestamp(),provider_message_id=$3,lease_expires_at=NULL,last_error_code=NULL,last_error_message=NULL,updated_at=clock_timestamp()
        WHERE id=$1 AND attempt_count=$2 AND status='processing'`, [id,attemptNumber,providerMessageId ?? null]);
        if (!result.rowCount) throw new Error("Accepted email delivery claim was no longer active.");
        const attemptUpdate = await tx.query(`UPDATE public.customer_notification_email_delivery_attempts SET status='accepted',finished_at=clock_timestamp(),provider_message_id=$3
          WHERE delivery_id=$1 AND attempt_number=$2 AND status='sending'`, [id,attemptNumber,providerMessageId ?? null]);
        if (!attemptUpdate.rowCount) throw new Error("SMTP acceptance could not be attached to its delivery attempt.");
      }, getPool);
    },
    async scheduleRetry(id, attemptNumber, code, safeMessage, retryAt) {
      await withTransaction(async (tx) => {
        await currentAttempt(tx,id,attemptNumber);
        const result = await tx.query(`UPDATE public.customer_notification_email_deliveries
        SET status='pending',next_attempt_at=$3,lease_expires_at=NULL,last_error_code=$4,last_error_message=$5,updated_at=clock_timestamp()
        WHERE id=$1 AND attempt_count=$2 AND status='processing'`, [id,attemptNumber,retryAt,code.slice(0, 80),safeMessage.slice(0, 300)]);
        if (!result.rowCount) throw new Error("Retryable email delivery claim was no longer active.");
        await tx.query(`UPDATE public.customer_notification_email_delivery_attempts SET status='retryable_failure',finished_at=clock_timestamp(),error_code=$3,error_message=$4
          WHERE delivery_id=$1 AND attempt_number=$2 AND status='sending'`, [id,attemptNumber,code.slice(0,80),safeMessage.slice(0,300)]);
      }, getPool);
    },
    async markFailed(id, attemptNumber, status, code, safeMessage, attemptOutcome) {
      await withTransaction(async (tx) => {
        await currentAttempt(tx,id,attemptNumber);
        const result = await tx.query(`UPDATE public.customer_notification_email_deliveries
        SET status=$3,next_attempt_at=NULL,lease_expires_at=NULL,last_error_code=$4,last_error_message=$5,updated_at=clock_timestamp()
        WHERE id=$1 AND attempt_count=$2 AND status='processing'`, [id,attemptNumber,status,code.slice(0,80),safeMessage.slice(0,300)]);
        if (!result.rowCount) throw new Error("Failed email delivery claim was no longer active.");
        await tx.query(`UPDATE public.customer_notification_email_delivery_attempts SET status=$3,finished_at=clock_timestamp(),error_code=$4,error_message=$5
          WHERE delivery_id=$1 AND attempt_number=$2 AND status='sending'`, [id,attemptNumber,attemptOutcome,code.slice(0,80),safeMessage.slice(0,300)]);
      }, getPool);
    },
    async markUncertain(id, attemptNumber, code, safeMessage) {
      await withTransaction(async (tx) => {
        await currentAttempt(tx,id,attemptNumber);
        const result = await tx.query(`UPDATE public.customer_notification_email_deliveries
          SET status='uncertain',lease_expires_at=NULL,next_attempt_at=NULL,last_error_code=$3,last_error_message=$4,updated_at=clock_timestamp()
          WHERE id=$1 AND attempt_count=$2 AND status='processing'`, [id,attemptNumber,code.slice(0,80),safeMessage.slice(0,300)]);
        if (!result.rowCount) throw new Error("Uncertain email delivery claim was no longer active.");
        await tx.query(`UPDATE public.customer_notification_email_delivery_attempts SET status='uncertain',finished_at=clock_timestamp(),error_code=$3,error_message=$4
          WHERE delivery_id=$1 AND attempt_number=$2 AND status='sending'`, [id,attemptNumber,code.slice(0,80),safeMessage.slice(0,300)]);
      }, getPool);
    },
  };
}

type ProviderFailure = { outcome: "retryable_failure" | "permanent_failure" | "uncertain"; code: string; safeMessage: string };
export function classifyEmailProviderFailure(error: unknown): ProviderFailure {
  const failure = error && typeof error === "object" ? error as { code?: unknown; responseCode?: unknown; command?: unknown } : {};
  const code = typeof failure.code === "string" ? failure.code.slice(0, 80) : "EMAIL_PROVIDER_ERROR";
  const responseCode = typeof failure.responseCode === "number" ? failure.responseCode : 0;
  if (responseCode >= 500 && responseCode < 600 || ["EENVELOPE", "EAUTH", "EINVALIDRECIPIENT", "EMESSAGE"].includes(code)) {
    return { outcome: "permanent_failure", code, safeMessage: "SMTP permanently rejected the message or recipient." };
  }
  if (responseCode >= 400 && responseCode < 500) {
    return { outcome: "retryable_failure", code, safeMessage: "SMTP explicitly rejected the message temporarily." };
  }
  if (["ECONNREFUSED", "ENOTFOUND"].includes(code)) {
    return { outcome: "retryable_failure", code, safeMessage: "SMTP connection failed before message acceptance could occur." };
  }
  const command = typeof failure.command === "string" ? failure.command.toUpperCase() : "";
  if (["CONN", "EHLO", "STARTTLS", "AUTH", "MAIL FROM", "RCPT TO"].includes(command)) {
    return { outcome: "retryable_failure", code, safeMessage: "SMTP failed before message acceptance could occur." };
  }
  return { outcome: "uncertain", code, safeMessage: "SMTP acceptance could not be confirmed; automatic retry is paused." };
}

export function emailRetryDelayMs(attempt: number): number {
  return Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, attempt - 1));
}

export async function processNotificationEmailBatch(input: {
  store: NotificationEmailDeliveryStore; provider: NotificationEmailProvider; limit?: number; maxAttempts?: number;
  leaseMs?: number; appOrigin: string; now?: () => number;
}) {
  const limit = input.limit ?? EMAIL_DELIVERY_BATCH_SIZE;
  const maxAttempts = input.maxAttempts ?? EMAIL_DELIVERY_MAX_ATTEMPTS;
  const now = input.now ?? Date.now;
  await input.store.enqueueEligible(limit);
  const jobs = await input.store.claim(limit, maxAttempts, input.leaseMs ?? EMAIL_DELIVERY_LEASE_MS);
  let accepted = 0; let retrying = 0; let failed = 0; let uncertain = 0;
  for (const job of jobs) {
    const rendered = renderBillingNotificationEmail({ notification: job.notification, customerName: job.customerName, appOrigin: input.appOrigin });
    await input.store.markSending(job.id,job.attemptCount,input.leaseMs ?? EMAIL_DELIVERY_LEASE_MS);
    let result: { providerMessageId?: string };
    try {
      result = await input.provider.send({ to: job.recipientEmail, ...rendered });
    } catch (error) {
      const failure = classifyEmailProviderFailure(error);
      if (failure.outcome === "permanent_failure") {
        await input.store.markFailed(job.id,job.attemptCount, "permanently_failed", failure.code, failure.safeMessage, "permanent_failure");
        failed += 1;
      } else if (failure.outcome === "uncertain") {
        await input.store.markUncertain(job.id,job.attemptCount,failure.code,failure.safeMessage);
        uncertain += 1;
      } else if (job.attemptCount >= maxAttempts) {
        await input.store.markFailed(job.id,job.attemptCount, "failed", failure.code, "Retry limit reached after temporary SMTP rejections.", "retryable_failure");
        failed += 1;
      } else {
        await input.store.scheduleRetry(job.id,job.attemptCount, failure.code, failure.safeMessage, new Date(now() + emailRetryDelayMs(job.attemptCount)));
        retrying += 1;
      }
      continue;
    }
    await input.store.markAccepted(job.id,job.attemptCount, result.providerMessageId);
    accepted += 1;
  }
  return { claimed: jobs.length, accepted, retrying, failed, uncertain };
}
