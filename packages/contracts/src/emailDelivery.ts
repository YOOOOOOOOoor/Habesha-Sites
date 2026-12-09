import { z } from "zod";
import { CustomerNotificationTypeSchema } from "./team.js";

export const AdminEmailDeliveryStatusSchema = z.enum(["pending", "processing", "accepted", "failed", "permanently_failed", "suppressed", "uncertain"]);
export const AdminEmailDeliveryListQuerySchema = z.object({
  status: AdminEmailDeliveryStatusSchema.optional(),
  q: z.string().trim().max(100).optional(),
  notificationType: CustomerNotificationTypeSchema.optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict().refine(value => !value.from || !value.to || value.from <= value.to, { message: "The start date must be before the end date.", path: ["to"] });

export const AdminEmailDeliverySummarySchema = z.object({
  id: z.uuid(), notificationId: z.uuid(), resendOfDeliveryId: z.uuid().nullable(),
  customer: z.object({ id: z.uuid(), displayName: z.string(), email: z.string() }),
  notificationType: CustomerNotificationTypeSchema,
  status: AdminEmailDeliveryStatusSchema,
  createdAt: z.iso.datetime(), lastAttemptAt: z.iso.datetime().nullable(), attemptCount: z.number().int().nonnegative(),
  providerMessageId: z.string().nullable(), errorCode: z.string().nullable(), safeError: z.string().nullable(),
});
export const AdminEmailDeliveryListResponseSchema = z.object({ deliveries: z.array(AdminEmailDeliverySummarySchema), total: z.number().int().nonnegative(), limit: z.number().int(), offset: z.number().int() });

export const AdminEmailDeliveryAttemptSchema = z.object({
  id: z.uuid(), attemptNumber: z.number().int().positive(), status: z.enum(["claimed", "sending", "accepted", "retryable_failure", "permanent_failure", "uncertain", "abandoned"]),
  claimedAt: z.iso.datetime(), sendStartedAt: z.iso.datetime().nullable(), finishedAt: z.iso.datetime().nullable(),
  providerMessageId: z.string().nullable(), errorCode: z.string().nullable(), safeError: z.string().nullable(),
});
export const AdminEmailDeliveryReconciliationActionSchema = z.object({
  id: z.uuid(), adminDisplayName: z.string(), action: z.enum(["confirmed_accepted", "confirmed_not_accepted", "left_uncertain", "resend_requested"]),
  previousStatus: z.literal("uncertain"), resultingStatus: z.enum(["accepted", "failed", "uncertain"]),
  reason: z.string(), evidenceReference: z.string().nullable(), duplicateRiskAcknowledged: z.boolean(), resendDeliveryId: z.uuid().nullable(), occurredAt: z.iso.datetime(),
});
export const AdminEmailDeliveryDetailSchema = AdminEmailDeliverySummarySchema.extend({
  attempts: z.array(AdminEmailDeliveryAttemptSchema),
  reconciliationActions: z.array(AdminEmailDeliveryReconciliationActionSchema),
  relatedResends: z.array(AdminEmailDeliverySummarySchema),
});
export const AdminEmailDeliveryReconciliationInputSchema = z.object({
  decision: z.enum(["confirmed_accepted", "confirmed_not_accepted", "left_uncertain"]),
  reason: z.string().trim().min(1).max(500).refine(value => !/(?:password|secret|token|authorization)\s*[:=]\s*\S+/iu.test(value), "Do not include credentials or tokens."),
  evidenceReference: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9._:/#-]*$/u).optional(),
}).strict().superRefine((value, context) => {
  const needsEvidence = value.decision !== "left_uncertain";
  if (needsEvidence && !value.evidenceReference) context.addIssue({ code: "custom", path: ["evidenceReference"], message: "External evidence is required for a confirmed outcome." });
  if (!needsEvidence && value.evidenceReference) context.addIssue({ code: "custom", path: ["evidenceReference"], message: "Evidence reference is only used for confirmed outcomes." });
});
export const AdminEmailDeliveryResendInputSchema = z.object({
  reason: z.string().trim().min(1).max(500).refine(value => !/(?:password|secret|token|authorization)\s*[:=]\s*\S+/iu.test(value), "Do not include credentials or tokens."),
  acknowledgeDuplicateRisk: z.literal(true),
}).strict();
export const AdminEmailDeliveryActionResponseSchema = z.object({ deliveryId: z.uuid(), status: AdminEmailDeliveryStatusSchema, resendDeliveryId: z.uuid().nullable(), actionId: z.uuid() });
