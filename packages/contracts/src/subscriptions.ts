import { z } from "zod";
import { EffectiveCustomerEntitlementsSchema, PlanKeySchema, PublicPlanPriceSchema } from "./entitlements.js";
import { AccountCategoryKeySchema, PriceSourceSchema } from "./accountCategory.js";

export const AdminCustomerTrialGrantInputSchema = z.object({
  planKey: z.enum(["free", "basic", "premium"]),
  durationDays: z.number().int().min(1).max(365),
  reason: z.string().trim().max(500).optional(),
}).strict();
export type AdminCustomerTrialGrantInput = z.infer<typeof AdminCustomerTrialGrantInputSchema>;
export const AdminSubscriptionBillingPeriodInputSchema = z.object({ billingPeriod: z.enum(["monthly", "yearly"]) }).strict();
export const AdminSubscriptionDowngradeInputSchema = z.object({ planKey: z.enum(["free", "basic"]) }).strict();
export const AdminSubscriptionExpiryInputSchema = z.object({ expiresAt: z.iso.datetime(), reason: z.string().trim().min(1).max(1000) }).strict();
export const AdminCustomerAccountTransitionInputSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export type AdminCustomerAccountTransitionInput = z.infer<typeof AdminCustomerAccountTransitionInputSchema>;
export const AdminCustomerAccountTransitionResponseSchema = z.object({
  customerId: z.uuid(), isActive: z.boolean(), event: z.object({
    id: z.uuid(), eventType: z.enum(["suspended", "restored"]), reason: z.string(), actorId: z.uuid(), occurredAt: z.iso.datetime(),
  }).strict(),
}).strict();
export const AdminCustomerAccountAuditEventsSchema = z.object({ events: z.array(z.object({
  id: z.uuid(), customerId: z.uuid(), customerName: z.string(), eventType: z.enum(["suspended", "restored"]),
  reason: z.string(), actorId: z.uuid(), actorName: z.string().nullable(), occurredAt: z.iso.datetime(),
}).strict()), hasNext: z.boolean(), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();
export const CustomerTrialSummarySchema = z.object({
  state: z.enum(["none", "active", "expired"]), startedAt: z.iso.datetime().nullable(), expiresAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(), durationDays: z.number().positive().nullable(), planKey: PlanKeySchema.nullable(), configurationVersionId: z.uuid().nullable(),
}).strict();
export const AdminCustomerTrialGrantResponseSchema = z.object({
  customerId: z.uuid(), trialState: z.literal("active"), planKey: z.enum(["free", "basic", "premium"]),
  configurationVersionId: z.uuid(), durationDays: z.number().int().min(1).max(365), startedAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
}).strict();
export const TestPlanGrantSchema = z.object({ grantedAt: z.iso.datetime(), expiresAt: z.iso.datetime() }).strict();
export const CustomerTestPlanActivationResponseSchema = z.object({ customerId: z.uuid(), planKey: z.literal("test_plan"), status: z.literal("active"), grantedAt: z.iso.datetime(), expiresAt: z.iso.datetime() }).strict();

export const PlanPriceSchema = PublicPlanPriceSchema.extend({
  id: z.uuid(),
  isActive: z.boolean(),
  yearlyPriceMode: z.enum(["automatic", "manual"]).nullable().optional(),
  monthlyPremium: z.number().nonnegative().max(9_999_999_999.99).refine(value => Number.isInteger(value * 100), "Amounts may have at most two decimal places.").nullable().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
}).strict();
export type PlanPrice = z.infer<typeof PlanPriceSchema>;

/** Divide yearly cents by 12, round to cents, then add the fixed ETB premium. */
export function calculateFixedPremiumMonthlyPrice(yearlyAmount: number, monthlyPremium: number): number {
  const valid = (value: number) => Number.isFinite(value) && value >= 0 && Number.isInteger(value * 100);
  if (!valid(yearlyAmount) || yearlyAmount === 0 || !valid(monthlyPremium)) {
    throw new RangeError("Yearly price must be positive and monthly premium must be a non-negative amount with at most two decimals.");
  }
  const yearlyCents = Math.round(yearlyAmount * 100);
  const premiumCents = Math.round(monthlyPremium * 100);
  return (Math.round(yearlyCents / 12) + premiumCents) / 100;
}

export const PlanPriceInputSchema = z.object({
  planKey: PlanKeySchema,
  currency: z.string().trim().regex(/^[A-Z]{3}$/u),
  billingPeriod: z.enum(["monthly", "annual"]),
  amount: z.number().nonnegative().max(9_999_999_999.99).refine((value) => Number.isInteger(value * 100), "Amounts may have at most two decimal places."),
  isActive: z.boolean(),
  reason: z.string().trim().min(1).max(500),
}).strict();
export const PlanPriceUpdateSchema = PlanPriceInputSchema.omit({ planKey: true }).strict();
export const PlanConfigurationUpdateSchema = z.object({
  amount: z.number().nonnegative().max(9_999_999_999.99).refine((value) => Number.isInteger(value * 100), "Amounts may have at most two decimal places."),
  currency: z.literal("ETB"), billingPeriod: z.enum(["annual"]), priceActive: z.boolean(),
  planActive: z.boolean(), isPublic: z.boolean(), reason: z.string().trim().min(1).max(500),
}).strict();
export const RecurringPlanPricingUpdateSchema = z.object({
  yearlyAmount: z.number().positive().max(9_999_999_999.99).refine(value => Number.isInteger(value * 100), "Amounts may have at most two decimal places."),
  monthlyAmount: z.number().positive().max(9_999_999_999.99).refine(value => Number.isInteger(value * 100), "Amounts may have at most two decimal places."),
  priceActive: z.boolean(), reason: z.string().trim().min(1).max(500).default("Admin pricing update"),
}).strict();
export const PlanPricingAdminSchema = z.object({
  plans: z.array(z.object({ planKey: PlanKeySchema, displayName: z.string(), isActive: z.boolean(), isPublic: z.boolean(), assignmentCount: z.number().int().nonnegative() }).strict()).length(3),
  prices: z.array(PlanPriceSchema),
  audit: z.array(z.object({
    id: z.uuid(), adminUserId: z.uuid(), action: z.enum(["created", "updated", "availability_updated", "visibility_updated"]), planKey: PlanKeySchema,
    previousValue: z.record(z.string(), z.unknown()).nullable(), newValue: z.record(z.string(), z.unknown()),
    reason: z.string(), occurredAt: z.iso.datetime(),
  }).strict()),
}).strict();
export type PlanPricingAdmin = z.infer<typeof PlanPricingAdminSchema>;
export const PlanAvailabilityUpdateSchema = z.object({ isActive: z.boolean(), reason: z.string().trim().min(1).max(500) }).strict();

export const PlanChangeRequestStatusSchema = z.enum(["awaiting_payment", "approved", "rejected", "cancelled", "closed"]);
export type PlanChangeRequestStatus = z.infer<typeof PlanChangeRequestStatusSchema>;
export const PlanChangeRequestSchema = z.object({
  id: z.uuid(), currentPlanKey: PlanKeySchema, requestedPlanKey: PlanKeySchema,
  requestType: z.enum(["plan_change", "renewal"]).default("plan_change"),
  status: PlanChangeRequestStatusSchema, message: z.string().nullable(), createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(), decisionReason: z.string().nullable(), decidedByName: z.string().nullable().optional(),
  cancelledAt: z.iso.datetime().nullable(), closedAt: z.iso.datetime().nullable(), closeReason: z.string().nullable(),
}).strict();
export type PlanChangeRequest = z.infer<typeof PlanChangeRequestSchema>;
export const PlanChangeRequestCreateSchema = z.object({ requestedPlanKey: PlanKeySchema, requestType: z.enum(["plan_change", "renewal"]).default("plan_change"), message: z.string().trim().max(1000).optional() }).strict();
export const PlanChangeRequestQuerySchema = z.object({
  status: PlanChangeRequestStatusSchema.optional(), requestedPlanKey: PlanKeySchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(25), offset: z.coerce.number().int().min(0).max(100000).default(0),
}).strict();
export const CustomerPlanChangeRequestsSchema = z.object({ requests: z.array(PlanChangeRequestSchema) }).strict();
export const AdminPlanChangeRequestSchema = PlanChangeRequestSchema.extend({ customerId: z.uuid(), customerName: z.string(), customerEmail: z.email() }).strict();
export const AdminPlanChangeRequestsSchema = z.object({ requests: z.array(AdminPlanChangeRequestSchema), total: z.number().int().nonnegative(), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();

export const PaymentMethodSchema = z.enum(["cbe", "telebirr"]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;
export const PaymentAccountSchema = z.object({ method: PaymentMethodSchema, accountHolder: z.string().min(1).max(160), accountNumber: z.string().max(80).nullable(), phoneNumber: z.string().max(40).nullable(), instructions: z.string().min(1).max(2000), isActive: z.boolean(), updatedAt: z.iso.datetime().nullable() }).strict();
export const PaymentAccountUpdateSchema = PaymentAccountSchema.omit({ updatedAt: true }).extend({ reason: z.string().trim().min(1).max(500) }).strict();
export const PaymentAccountsSchema = z.object({ accounts: z.array(PaymentAccountSchema) }).strict();
/** amount is the customer's price for their account category; defaultAmount is the plan price it falls back to. */
export const CustomerPaymentPriceSchema = PublicPlanPriceSchema.extend({ id: z.uuid(), defaultAmount: z.number().nonnegative().optional(), accountCategoryKey: AccountCategoryKeySchema.nullable().optional(), priceSource: PriceSourceSchema.optional(), checkoutAvailable: z.boolean().optional() }).strict();
export const CustomerPaymentPricesSchema = z.object({ prices: z.array(CustomerPaymentPriceSchema) }).strict();
export const PaymentReceiptUploadSchema = z.object({ receiptId: z.uuid(), mediaType: z.enum(["image/jpeg", "image/png"]), sizeBytes: z.number().int().positive().max(5 * 1024 * 1024) }).strict();
export const PaymentRequestStatusSchema = z.enum(["pending", "approved", "rejected"]);
export const PaymentPricingSnapshotSchema = z.object({ priceVersionId:z.uuid(), originalAmount:z.number().nonnegative(), discountAmount:z.number().nonnegative(), finalAmount:z.number().positive(), promotion:z.object({ id:z.uuid(), name:z.string(), percentage:z.number().positive().max(100), startsAt:z.iso.datetime(), endsAt:z.iso.datetime() }).strict().nullable(), accountCategoryKey:AccountCategoryKeySchema.nullable().optional(), websiteCategoryKey:AccountCategoryKeySchema.nullable().optional(), websiteId:z.uuid().optional(), categoryPriceId:z.uuid().nullable().optional(), defaultAmount:z.number().nonnegative().optional(), priceSource:PriceSourceSchema.optional() }).strict();
export const PaymentRequestSchema = z.object({ id: z.uuid(), planChangeRequestId: z.uuid(), websiteId:z.uuid().nullable().optional(), planKey: PlanKeySchema, priceId: z.uuid(), billingPeriod: z.string(), amount: z.number().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/u), method: PaymentMethodSchema, transactionReference: z.string(), receiptId: z.uuid(), status: PaymentRequestStatusSchema, submittedAt: z.iso.datetime(), reviewedBy: z.uuid().nullable(), reviewedAt: z.iso.datetime().nullable(), rejectionReason: z.string().nullable(), pricingSnapshot:PaymentPricingSnapshotSchema.nullable().optional(), accountCategoryKey: AccountCategoryKeySchema.nullable().optional(), subscriptionPeriod: z.object({ startedAt: z.iso.datetime(), endsAt: z.iso.datetime().nullable(), planKey: PlanKeySchema, billingPeriod: z.string().nullable() }).strict().nullable().optional() }).strict();
export type PaymentRequest = z.infer<typeof PaymentRequestSchema>;
export const CustomerPaymentRequestsSchema = z.object({ requests: z.array(PaymentRequestSchema) }).strict();
export const PaymentTransactionReferenceSchema = z.string().trim().min(4).max(120).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/u);
export const PaymentRequestCreateSchema = z.object({ planChangeRequestId: z.uuid(), priceId: z.uuid(), method: PaymentMethodSchema, transactionReference: PaymentTransactionReferenceSchema, receiptId: z.uuid() }).strict();
export type PaymentRequestCreate = z.infer<typeof PaymentRequestCreateSchema>;

export const PlanPromotionCreateSchema = z.object({ name: z.string().trim().min(1).max(120), planKey: z.enum(["free", "basic", "premium"]), billingPeriod: z.enum(["monthly", "annual", "both"]), percentage: z.number().positive().max(100).refine(value => Number.isInteger(value * 100), "Percentage may have at most two decimal places."), startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), reason: z.string().trim().min(1).max(500) }).strict().refine(value => Date.parse(value.endsAt) > Date.parse(value.startsAt), { path: ["endsAt"], message: "End time must be after start time." });
export const PlanPromotionSchema = PlanPromotionCreateSchema.extend({ id: z.uuid(), isActive: z.boolean(), status: z.enum(["scheduled", "active", "expired", "deactivated"]), createdAt: z.iso.datetime(), deactivatedAt: z.iso.datetime().nullable() }).strict();
export const PlanPromotionCollectionSchema = z.object({ promotions: z.array(PlanPromotionSchema), audit: z.array(z.object({ id:z.uuid(), promotionId:z.uuid(), action:z.enum(["created","updated","deactivated"]), reason:z.string(), occurredAt:z.iso.datetime() }).strict()) }).strict();
export const PlanPromotionDeactivationSchema = z.object({ reason:z.string().trim().min(1).max(500) }).strict();
export const AdminPaymentRequestQuerySchema = z.object({ status: PaymentRequestStatusSchema.optional(), planKey: PlanKeySchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(25), offset: z.coerce.number().int().min(0).max(100000).default(0) }).strict();
const AdminPaymentRequestWithCustomerSchema = PaymentRequestSchema.extend({ customerId: z.uuid(), customerName: z.string(), customerEmail: z.email(), websiteName:z.string().nullable().optional(), requestType: z.enum(["plan_change", "renewal"]) }).strict();
export const AdminPaymentRequestsSchema = z.object({ requests: z.array(AdminPaymentRequestWithCustomerSchema), total: z.number().int().nonnegative(), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();
export const AdminPaymentRequestSchema = AdminPaymentRequestWithCustomerSchema;
export const PaymentReviewSchema = z.discriminatedUnion("decision", [z.object({ decision: z.literal("approve"), reason: z.string().trim().min(1).max(500).optional() }).strict(), z.object({ decision: z.literal("reject"), reason: z.string().trim().min(1).max(500) }).strict()]);
export const PublicationApprovalSettingSchema = z.object({ approvalRequired: z.boolean(), updatedAt: z.iso.datetime() }).strict();
export const PublicationApprovalSettingUpdateSchema = z.object({ approvalRequired: z.boolean(), reason: z.string().trim().min(1).max(500) }).strict();

export const PlanUsageSchema = z.object({
  websites: z.number().int().nonnegative(),
  perWebsite: z.array(z.object({ websiteId: z.uuid(), slug: z.string(), menuItems: z.number().int().nonnegative(), menuCategories: z.number().int().nonnegative(), galleryImages: z.number().int().nonnegative(), teamMembers: z.object({ members: z.number().int().nonnegative(), pendingInvitations: z.number().int().nonnegative(), used: z.number().int().nonnegative(), limit: z.number().int().nonnegative().nullable() }).strict() }).strict()),
}).strict();
export const CustomerSubscriptionSummarySchema = z.object({
  currentPlan: z.object({ planKey: PlanKeySchema, planName: z.string(), planType: z.enum(["free", "paid_tier"]), assignedAt: z.iso.datetime() }).strict(),
  trial: CustomerTrialSummarySchema,
  subscription: z.object({
    status: z.enum(["awaiting_payment", "active", "grace", "expired", "cancelled", "manually_deactivated"]),
    billingModel: z.enum(["none", "monthly", "annual", "manual"]),
    billingPeriod: z.enum(["monthly", "yearly", "manual"]).nullable(),
    startedAt: z.iso.datetime().nullable(),
    expiresAt: z.iso.datetime().nullable(),
    cancellationScheduled: z.boolean().optional(),
    cancellationEffectiveAt: z.iso.datetime().nullable(),
    scheduledDowngradePlanKey: PlanKeySchema.nullable().optional(),
    scheduledDowngradeAt: z.iso.datetime().nullable().optional(),
    scheduledDowngradeAppliedAt: z.iso.datetime().nullable().optional(),
    renewalBillingPeriod: z.enum(["monthly", "yearly", "manual"]).nullable(),
  }).strict().nullable(),
  testPlanGrant: TestPlanGrantSchema.nullable().optional(),
  entitlements: EffectiveCustomerEntitlementsSchema,
  usage: PlanUsageSchema,
}).strict();
export type CustomerSubscriptionSummary = z.infer<typeof CustomerSubscriptionSummarySchema>;
export const WebsitePlanChangeRequestInputSchema = z.object({ planKey:z.enum(["free","basic","premium"]),billingPeriod:z.enum(["monthly","annual"]),requestType:z.enum(["plan_change","renewal"]).default("plan_change"),message:z.string().trim().max(1000).optional() }).strict();
export const WebsitePaymentRequestInputSchema = z.object({ planChangeRequestId:z.uuid(),priceId:z.uuid(),method:PaymentMethodSchema,transactionReference:PaymentTransactionReferenceSchema,receiptId:z.uuid() }).strict();
export const WebsiteSubscriptionSummarySchema = z.object({ website:z.object({id:z.uuid(),name:z.string(),categoryKey:AccountCategoryKeySchema}).strict(),subscription:z.object({planKey:PlanKeySchema,planName:z.string(),status:z.string(),billingPeriod:z.string().nullable(),startedAt:z.iso.datetime().nullable(),expiresAt:z.iso.datetime().nullable(),legacy:z.boolean()}).strict().nullable(),legacyCoverage:z.object({endsAt:z.iso.datetime().nullable(),status:z.string()}).strict().nullable(),entitlements:EffectiveCustomerEntitlementsSchema,requests:z.array(z.record(z.string(),z.unknown())),payments:z.array(z.record(z.string(),z.unknown())) }).strict();
export const WebsitePlanPricesSchema = z.object({ website:z.object({id:z.uuid(),name:z.string(),categoryKey:AccountCategoryKeySchema}).strict(),prices:z.array(z.object({id:z.uuid(),planKey:PlanKeySchema,planName:z.string(),billingPeriod:z.enum(["monthly","annual"]),currency:z.string(),amount:z.number().nonnegative(),defaultAmount:z.number().nonnegative(),categoryKey:AccountCategoryKeySchema,priceSource:PriceSourceSchema,categoryPriceId:z.uuid().nullable(),checkoutAvailable:z.boolean(),promotion:PublicPlanPriceSchema.shape.promotion}).strict()) }).strict();

export const AdminCustomerPlanAssignmentSchema = z.object({
  customerId: z.uuid(), customerName: z.string(), customerEmail: z.email(), planKey: PlanKeySchema,
  planName: z.string(), assignedAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  subscriptionStatus: z.enum(["awaiting_payment", "trial", "active", "grace", "expired", "cancelled", "manually_deactivated"]).nullable(),
  subscriptionStartedAt: z.iso.datetime().nullable(), subscriptionExpiresAt: z.iso.datetime().nullable(),
}).strict();
export const AdminCustomerPlanAssignmentsSchema = z.object({
  customers: z.array(AdminCustomerPlanAssignmentSchema), total: z.number().int().nonnegative(), limit: z.number().int().positive(), offset: z.number().int().nonnegative(),
}).strict();
export const AdminCustomerPlanQuerySchema = z.object({
  q: z.string().trim().max(200).optional(), planKey: PlanKeySchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(25), offset: z.coerce.number().int().min(0).max(100000).default(0),
}).strict();
export const CustomerPlanHistorySchema = z.object({ events: z.array(z.object({
  id: z.uuid(), customerId: z.uuid(), previousPlanKey: PlanKeySchema, newPlanKey: PlanKeySchema, actorName: z.string().nullable().optional(),
  reason: z.string(), requestId: z.uuid().nullable(), occurredAt: z.iso.datetime(),
}).strict()) }).strict();
export const CustomerSubscriptionHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
}).strict();
export const CustomerSubscriptionHistoryEventTypeSchema = z.enum([
  "activated", "renewed", "upgraded", "grace_started", "expired", "business_plus_activated", "business_plus_deactivated", "business_plus_reactivated",
  "test_plan_granted",
  "cancellation_scheduled", "cancellation_reactivated", "downgrade_scheduled", "downgrade_cancelled", "downgraded", "billing_period_switch_scheduled", "billing_period_switched",
  "plan_changed", "period_recorded", "trial_granted", "trial_regranted", "trial_expired", "trial_converted",
]);
export const CustomerSubscriptionPeriodHistorySnapshotSchema = z.object({
  id: z.uuid(), planKey: PlanKeySchema, planName: z.string().nullable(), billingPeriod: z.string().nullable(),
  startedAt: z.iso.datetime(), endsAt: z.iso.datetime().nullable(), purchasedAt: z.iso.datetime().nullable(),
  sourceKind: z.enum(["payment", "cash", "manual", "legacy_inferred"]),
  priceSnapshot: z.object({ amount: z.number().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/u), billingPeriod: z.string().nullable() }).strict().nullable(),
}).strict();
export const CustomerTrialHistorySnapshotSchema = z.object({
  action: z.enum(["granted", "regranted", "expired", "converted"]),
  startedAt: z.iso.datetime().nullable(), expiresAt: z.iso.datetime().nullable(), endedAt: z.iso.datetime().nullable(),
  durationSeconds: z.number().int().positive().nullable(), planKey: PlanKeySchema.nullable(), planName: z.string().nullable(), configurationVersionId: z.uuid().nullable(),
}).strict();
export const CustomerSubscriptionHistoryEventSchema = z.object({
  id: z.uuid(), source: z.enum(["subscription_event", "plan_assignment", "subscription_period", "trial_audit"]),
  eventType: CustomerSubscriptionHistoryEventTypeSchema, status: z.enum(["completed", "scheduled", "cancelled"]),
  occurredAt: z.iso.datetime(), effectiveAt: z.iso.datetime().nullable(), description: z.string().min(1), detail: z.string().nullable(),
  planKey: PlanKeySchema.nullable(), planName: z.string().nullable(), billingPeriod: z.string().nullable(),
  previousPlanKey: PlanKeySchema.nullable(), newPlanKey: PlanKeySchema.nullable(),
  subscriptionPeriod: CustomerSubscriptionPeriodHistorySnapshotSchema.nullable(),
  trial: CustomerTrialHistorySnapshotSchema.nullable(),
}).strict();
export const CustomerSubscriptionHistoryResponseSchema = z.object({
  events: z.array(CustomerSubscriptionHistoryEventSchema), hasNext: z.boolean(), limit: z.number().int().positive(), offset: z.number().int().nonnegative(),
}).strict();
export type CustomerSubscriptionHistoryResponse = z.infer<typeof CustomerSubscriptionHistoryResponseSchema>;
