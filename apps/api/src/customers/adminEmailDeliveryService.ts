import {
  AdminEmailDeliveryListQuerySchema,
  type AdminEmailDeliveryStatusSchema,
  type CustomerNotificationTypeSchema,
} from "@habesha/contracts";
import type { z } from "zod";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type DeliveryStatus = z.infer<typeof AdminEmailDeliveryStatusSchema>;
type NotificationType = z.infer<typeof CustomerNotificationTypeSchema>;
type ListQuery = z.infer<typeof AdminEmailDeliveryListQuerySchema>;

const safeErrorMessages: Record<string, string> = {
  EMAIL_NOT_VERIFIED: "The email address was not verified when this delivery was queued.",
  EMAIL_ADDRESS_INVALID: "The saved email address was not valid.",
  SMTP_OUTCOME_UNKNOWN: "SMTP acceptance could not be confirmed. No automatic retry was made.",
  WORKER_STOPPED_BEFORE_SEND: "The worker stopped before SMTP was invoked; retry was safe.",
  ECONNREFUSED: "The SMTP connection was refused before message acceptance.",
  ENOTFOUND: "The SMTP host could not be resolved before message acceptance.",
  ETIMEDOUT: "The SMTP connection timed out; inspect the attempt outcome before retrying.",
  EAUTH: "The SMTP provider rejected authentication. Provider details are hidden.",
  EENVELOPE: "The SMTP provider rejected the envelope. Provider details are hidden.",
  EINVALIDRECIPIENT: "The SMTP provider rejected the recipient. Provider details are hidden.",
  EMESSAGE: "The SMTP provider rejected the message. Provider details are hidden.",
};

function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function safeDiagnostic(code: unknown): { code: string | null; message: string | null } {
  if (typeof code !== "string" || !Object.hasOwn(safeErrorMessages, code)) return { code: null, message: code ? "Provider diagnostic details are hidden." : null };
  return { code, message: safeErrorMessages[code]! };
}

function mapSummary(row: Record<string, unknown>) {
  const diagnostic = safeDiagnostic(row.last_error_code);
  return {
    id: String(row.id), notificationId: String(row.notification_id),
    resendOfDeliveryId: row.resend_of_delivery_id === null ? null : String(row.resend_of_delivery_id),
    customer: { id: String(row.user_id), displayName: String(row.display_name), email: String(row.email) },
    notificationType: row.notification_type as NotificationType,
    status: row.status as DeliveryStatus,
    createdAt: new Date(row.created_at as Date | string).toISOString(),
    lastAttemptAt: iso(row.last_attempt_at as Date | string | null),
    attemptCount: Number(row.attempt_count),
    providerMessageId: row.provider_message_id === null ? null : String(row.provider_message_id),
    errorCode: diagnostic.code, safeError: diagnostic.message,
  };
}

const summarySelect = `SELECT delivery.id,delivery.notification_id,delivery.resend_of_delivery_id,delivery.user_id,
    customer.display_name,customer.email,notification.notification_type,delivery.status,delivery.created_at,
    delivery.attempt_count,delivery.provider_message_id,delivery.last_error_code,
    (SELECT max(COALESCE(attempt.finished_at,attempt.send_started_at,attempt.claimed_at))
      FROM public.customer_notification_email_delivery_attempts attempt WHERE attempt.delivery_id=delivery.id) AS last_attempt_at
  FROM public.customer_notification_email_deliveries delivery
  JOIN public.users customer ON customer.id=delivery.user_id
  JOIN public.customer_notifications notification ON notification.id=delivery.notification_id`;

export async function listAdminEmailDeliveries(input: ListQuery, getPool: GetPool) {
  const query = AdminEmailDeliveryListQuerySchema.parse(input);
  const filters = [
    query.status ?? null,
    query.q ? `%${query.q.replace(/[\\%_]/gu, "\\$&")}%` : null,
    query.notificationType ?? null,
    query.from ?? null,
    query.to ?? null,
  ];
  const where = `WHERE ($1::text IS NULL OR delivery.status=$1)
    AND ($2::text IS NULL OR customer.display_name ILIKE $2 ESCAPE '\\' OR customer.email ILIKE $2 ESCAPE '\\')
    AND ($3::text IS NULL OR notification.notification_type=$3)
    AND ($4::timestamptz IS NULL OR delivery.created_at >= $4)
    AND ($5::timestamptz IS NULL OR delivery.created_at <= $5)`;
  const client = await getPool().connect();
  try {
    const total = await client.query<{ total: number | string }>(`SELECT count(*)::int AS total FROM public.customer_notification_email_deliveries delivery JOIN public.users customer ON customer.id=delivery.user_id JOIN public.customer_notifications notification ON notification.id=delivery.notification_id ${where}`, filters);
    const rows = await client.query<Record<string, unknown>>(`${summarySelect} ${where} ORDER BY delivery.created_at DESC,delivery.id DESC LIMIT $6 OFFSET $7`, [...filters, query.limit, query.offset]);
    return { deliveries: rows.rows.map(mapSummary), total: Number(total.rows[0]?.total ?? 0), limit: query.limit, offset: query.offset };
  } finally { client.release(); }
}

export async function getAdminEmailDelivery(deliveryId: string, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const rowResult = await client.query<Record<string, unknown>>(`${summarySelect} WHERE delivery.id=$1`, [deliveryId]);
    const row = rowResult.rows[0];
    if (!row) throw new ApiError(404, "EMAIL_DELIVERY_NOT_FOUND", "The email delivery was not found.");
    const summary = mapSummary(row);
    const originalId = row.resend_of_delivery_id === null ? deliveryId : String(row.resend_of_delivery_id);
    const [attemptRows, actionRows, resendRows] = await Promise.all([
      client.query<Record<string, unknown>>(`SELECT id,attempt_number,status,claimed_at,send_started_at,finished_at,provider_message_id,error_code FROM public.customer_notification_email_delivery_attempts WHERE delivery_id=$1 ORDER BY attempt_number DESC,id DESC`, [deliveryId]),
      client.query<Record<string, unknown>>(`SELECT action.id,admin.display_name admin_display_name,action.action,action.previous_status,action.resulting_status,action.reason,action.evidence_reference,action.duplicate_risk_acknowledged,action.resend_delivery_id,action.occurred_at FROM public.customer_notification_email_reconciliation_actions action JOIN public.users admin ON admin.id=action.admin_user_id WHERE action.delivery_id=$1 ORDER BY action.occurred_at DESC,action.id DESC`, [originalId]),
      client.query<Record<string, unknown>>(`${summarySelect} WHERE delivery.resend_of_delivery_id=$1 ORDER BY delivery.created_at DESC,delivery.id DESC`, [originalId]),
    ]);
    return {
      ...summary,
      attempts: attemptRows.rows.map(attempt => {
        const diagnostic = safeDiagnostic(attempt.error_code);
        return { id: String(attempt.id), attemptNumber: Number(attempt.attempt_number), status: String(attempt.status), claimedAt: new Date(attempt.claimed_at as Date | string).toISOString(), sendStartedAt: iso(attempt.send_started_at as Date | string | null), finishedAt: iso(attempt.finished_at as Date | string | null), providerMessageId: attempt.provider_message_id === null ? null : String(attempt.provider_message_id), errorCode: diagnostic.code, safeError: diagnostic.message };
      }),
      reconciliationActions: actionRows.rows.map(action => ({ id: String(action.id), adminDisplayName: String(action.admin_display_name), action: String(action.action), previousStatus: "uncertain" as const, resultingStatus: String(action.resulting_status) as "accepted" | "failed" | "uncertain", reason: String(action.reason), evidenceReference: action.evidence_reference === null ? null : String(action.evidence_reference), duplicateRiskAcknowledged: Boolean(action.duplicate_risk_acknowledged), resendDeliveryId: action.resend_delivery_id === null ? null : String(action.resend_delivery_id), occurredAt: new Date(action.occurred_at as Date | string).toISOString() })),
      relatedResends: resendRows.rows.map(mapSummary),
    };
  } finally { client.release(); }
}

export async function reconcileAdminEmailDelivery(input: {
  deliveryId: string; adminUserId: string; decision: "confirmed_accepted" | "confirmed_not_accepted" | "left_uncertain"; reason: string; evidenceReference?: string;
}, getPool: GetPool) {
  return withTransaction(async tx => {
    const locked = await tx.query<{ id: string; status: string; resend_of_delivery_id: string | null }>("SELECT id,status,resend_of_delivery_id FROM public.customer_notification_email_deliveries WHERE id=$1 FOR UPDATE", [input.deliveryId]);
    const original = locked.rows[0];
    if (!original) throw new ApiError(404, "EMAIL_DELIVERY_NOT_FOUND", "The email delivery was not found.");
    if (original.resend_of_delivery_id !== null) throw new ApiError(409, "EMAIL_DELIVERY_RECONCILE_ORIGINAL", "Reconcile the original delivery record for this resend operation.");
    if (original.status !== "uncertain") throw new ApiError(409, "EMAIL_DELIVERY_NOT_UNCERTAIN", "Only uncertain deliveries can be reconciled.");
    const resultingStatus = input.decision === "confirmed_accepted" ? "accepted" : input.decision === "confirmed_not_accepted" ? "failed" : "uncertain";
    if (input.decision !== "left_uncertain") {
      const updated = await tx.query(`UPDATE public.customer_notification_email_deliveries SET status=$2,
        accepted_at=CASE WHEN $2='accepted' THEN COALESCE(accepted_at,clock_timestamp()) ELSE NULL END,
        next_attempt_at=NULL,lease_expires_at=NULL,
        last_error_code=CASE WHEN $2='failed' THEN 'ADMIN_CONFIRMED_NOT_ACCEPTED' ELSE NULL END,
        last_error_message=CASE WHEN $2='failed' THEN 'An administrator recorded external evidence that SMTP did not accept this message.' ELSE NULL END,
        updated_at=clock_timestamp() WHERE id=$1 AND status='uncertain' RETURNING id`, [input.deliveryId, resultingStatus]);
      if (!updated.rowCount) throw new ApiError(409, "EMAIL_DELIVERY_NOT_UNCERTAIN", "The delivery changed before reconciliation completed.");
    }
    const action = await tx.query<{ id: string }>(`INSERT INTO public.customer_notification_email_reconciliation_actions
      (delivery_id,admin_user_id,action,previous_status,resulting_status,reason,evidence_reference)
      VALUES($1,$2,$3,'uncertain',$4,$5,$6) RETURNING id`, [input.deliveryId, input.adminUserId, input.decision, resultingStatus, input.reason, input.evidenceReference ?? null]);
    return { deliveryId: input.deliveryId, status: resultingStatus as DeliveryStatus, resendDeliveryId: null, actionId: String(action.rows[0]!.id) };
  }, getPool);
}

export async function requestAdminEmailDeliveryResend(input: { deliveryId: string; adminUserId: string; reason: string; acknowledgeDuplicateRisk: boolean }, getPool: GetPool) {
  if (input.acknowledgeDuplicateRisk !== true) throw new ApiError(422,"EMAIL_RESEND_ACK_REQUIRED","Explicit duplicate-risk acknowledgement is required before a resend can be queued.");
  return withTransaction(async tx => {
    const locked = await tx.query<{ id: string; status: string; resend_of_delivery_id: string | null }>("SELECT id,status,resend_of_delivery_id FROM public.customer_notification_email_deliveries WHERE id=$1 FOR UPDATE", [input.deliveryId]);
    const original = locked.rows[0];
    if (!original) throw new ApiError(404, "EMAIL_DELIVERY_NOT_FOUND", "The email delivery was not found.");
    if (original.resend_of_delivery_id !== null) throw new ApiError(409, "EMAIL_DELIVERY_RESEND_ORIGINAL", "Request resends from the original delivery record.");
    if (original.status !== "uncertain") throw new ApiError(409, "EMAIL_DELIVERY_NOT_UNCERTAIN", "Only uncertain deliveries can be resent.");
    const pending = await tx.query(`SELECT 1 FROM public.customer_notification_email_deliveries WHERE resend_of_delivery_id=$1 AND status IN ('pending','processing') LIMIT 1`, [input.deliveryId]);
    if (pending.rowCount) throw new ApiError(409, "EMAIL_RESEND_ALREADY_ACTIVE", "A resend for this delivery is already pending or processing.");
    const resend = await tx.query<{ id: string }>(`INSERT INTO public.customer_notification_email_deliveries
      (notification_id,user_id,recipient_email,status,attempt_count,next_attempt_at,resend_of_delivery_id)
      SELECT original.notification_id,original.user_id,original.recipient_email,'pending',0,clock_timestamp(),original.id
      FROM public.customer_notification_email_deliveries original
      JOIN public.users customer ON customer.id=original.user_id
      WHERE original.id=$1 AND original.recipient_email IS NOT NULL
        AND customer.email_verified_at IS NOT NULL AND lower(btrim(customer.email))=original.recipient_email
      RETURNING id`, [input.deliveryId]);
    if (!resend.rows[0]) throw new ApiError(409, "EMAIL_RESEND_RECIPIENT_INELIGIBLE", "The original recipient is no longer verified for this address, so a resend cannot be queued.");
    const action = await tx.query<{ id: string }>(`INSERT INTO public.customer_notification_email_reconciliation_actions
      (delivery_id,resend_delivery_id,admin_user_id,action,previous_status,resulting_status,reason,duplicate_risk_acknowledged)
      VALUES($1,$2,$3,'resend_requested','uncertain','uncertain',$4,$5) RETURNING id`, [input.deliveryId, resend.rows[0].id, input.adminUserId, input.reason, true]);
    return { deliveryId: input.deliveryId, status: "uncertain" as const, resendDeliveryId: String(resend.rows[0].id), actionId: String(action.rows[0]!.id) };
  }, getPool);
}
