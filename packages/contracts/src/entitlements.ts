import { z } from "zod";

export const PlanKeySchema = z.enum(["legacy_free", "free", "basic", "premium", "test_plan"]);
export type PlanKey = z.infer<typeof PlanKeySchema>;

/** Registered keys are application-owned. Database/admin input cannot add keys dynamically. */
export const PLAN_ENTITLEMENT_FEATURES = [
  { key: "custom_pages", label: "Custom pages", description: "Create additional public pages.", valueType: "boolean", operational: true },
  { key: "advanced_design", label: "Advanced design", description: "Use advanced visual design settings.", valueType: "boolean", operational: true },
  { key: "remove_branding", label: "Remove platform branding", description: "Hide Habesha Sites branding on the public website.", valueType: "boolean", operational: true },
  { key: "visitor_analytics", label: "Visitor analytics", description: "View visitor analytics for a website.", valueType: "boolean", operational: true },
  { key: "customer_reviews", label: "Customer reviews", description: "Collect and manage customer reviews.", valueType: "boolean", operational: true },
  { key: "priority_support", label: "Priority support", description: "Prioritize support conversations in the administrator queue.", valueType: "boolean", operational: true },
  { key: "website_limit", label: "Website limit", description: "Maximum number of owned websites.", valueType: "limit", operational: true },
  { key: "menu_item_limit", label: "Menu item limit", description: "Maximum number of menu items.", valueType: "limit", operational: true },
  { key: "menu_category_limit", label: "Menu category limit", description: "Maximum number of menu categories.", valueType: "limit", operational: true },
  { key: "gallery_image_limit", label: "Gallery image limit", description: "Maximum number of gallery images.", valueType: "limit", operational: true },
  { key: "team_member_limit", label: "Team member limit", description: "Maximum number of team members.", valueType: "limit", operational: true },
] as const;

export type PlanEntitlementFeatureKey = typeof PLAN_ENTITLEMENT_FEATURES[number]["key"];
const registeredFeatureKeys = PLAN_ENTITLEMENT_FEATURES.map(({ key }) => key) as [PlanEntitlementFeatureKey, ...PlanEntitlementFeatureKey[]];
export const PlanEntitlementFeatureKeySchema = z.enum(registeredFeatureKeys);
export type PlanEntitlementValue = boolean | number | null;
export const PlanEntitlementValueSchema = z.union([z.boolean(), z.number().int().nonnegative().safe(), z.null()]);

export function isRegisteredEntitlementValue(key: string, value: unknown): value is PlanEntitlementValue {
  const feature = PLAN_ENTITLEMENT_FEATURES.find((entry) => entry.key === key);
  if (!feature) return false;
  return feature.valueType === "boolean" ? typeof value === "boolean"
    : value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

export const PlanEntitlementValueRecordSchema = z.array(z.object({
  key: PlanEntitlementFeatureKeySchema,
  value: PlanEntitlementValueSchema,
}).strict()).superRefine((entries, context) => {
  const keys = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (!isRegisteredEntitlementValue(entry.key, entry.value)) context.addIssue({ code: "custom", path: [index, "value"], message: "The value does not match the registered feature type." });
    if (keys.has(entry.key)) context.addIssue({ code: "custom", path: [index, "key"], message: "Entitlement keys must be unique." });
    keys.add(entry.key);
  }
  if (keys.size !== PLAN_ENTITLEMENT_FEATURES.length) context.addIssue({ code: "custom", message: "Every registered entitlement must be configured." });
});

export const PlanEntitlementPlanSchema = z.object({
  planKey: PlanKeySchema,
  displayName: z.string().trim().min(1).max(80),
  isActive: z.boolean(),
  features: PlanEntitlementValueRecordSchema,
}).strict();
export const PlanEntitlementPlansResponseSchema = z.object({ plans: z.array(PlanEntitlementPlanSchema).length(3) }).strict();
export const PlanEntitlementAdminResponseSchema = z.object({
  features: z.array(z.object({
    key: PlanEntitlementFeatureKeySchema,
    label: z.string().trim().min(1),
    description: z.string().trim().min(1),
    valueType: z.enum(["boolean", "limit"]),
    operational: z.boolean(),
  }).strict()).length(PLAN_ENTITLEMENT_FEATURES.length),
  plans: z.array(PlanEntitlementPlanSchema).length(3),
}).strict();
function hasAtMostTwoDecimalPlaces(value: number): boolean {
  const [coefficient = "", exponent = "0"] = value.toString().toLowerCase().split("e");
  const fractionalDigits = coefficient.split(".")[1]?.length ?? 0;
  return fractionalDigits - Number(exponent) <= 2;
}
export const PublicPlanPriceSchema = z.object({
  planKey: PlanKeySchema,
  currency: z.string().regex(/^[A-Z]{3}$/u),
  billingPeriod: z.string().trim().regex(/^[a-z][a-z0-9_-]{1,31}$/u),
  amount: z.number().finite().nonnegative().max(9_999_999_999.99)
    .refine((value) => Number.isSafeInteger(Math.round(value * 100)), "Amount must be a safe value in cents.")
    .refine(hasAtMostTwoDecimalPlaces, "Amounts may have at most two decimal places."),
  promotion: z.object({ id: z.uuid(), name: z.string(), percentage: z.number().positive().max(100), discountAmount: z.number().nonnegative(), finalAmount: z.number().nonnegative(), startsAt: z.iso.datetime(), endsAt: z.iso.datetime() }).strict().nullable().optional(),
}).strict();
export const PublicPlanCatalogPriceSchema = PublicPlanPriceSchema.extend({
  promotion: z.object({ id: z.uuid(), name: z.string(), planKey: PlanKeySchema, billingPeriod: z.string(), status: z.literal("active"), percentage: z.number().positive().max(100), baseAmount: z.number().nonnegative(), discountAmount: z.number().nonnegative(), finalAmount: z.number().nonnegative(), startsAt: z.iso.datetime(), endsAt: z.iso.datetime() }).strict().nullable().optional(),
  upcomingPromotions: z.array(z.object({ id: z.uuid(), name: z.string(), planKey: PlanKeySchema, billingPeriod: z.string(), status: z.literal("scheduled"), percentage: z.number().positive().max(100), baseAmount: z.number().nonnegative(), startsAt: z.iso.datetime(), endsAt: z.iso.datetime() }).strict()).optional(),
}).strict();
/** Public projection: deliberately excludes activation, actor, audit, override, and user data. */
export const PublicPlanInformationSchema = z.object({
  pricing: z.array(PublicPlanCatalogPriceSchema).nullable(),
  features: z.array(z.object({
    key: PlanEntitlementFeatureKeySchema,
    label: z.string().trim().min(1),
    description: z.string().trim().min(1),
    valueType: z.enum(["boolean", "limit"]),
    operational: z.boolean(),
  }).strict()).length(PLAN_ENTITLEMENT_FEATURES.length),
  plans: z.array(z.object({
    planKey: PlanKeySchema,
    displayName: z.string().trim().min(1).max(80),
    isActive: z.boolean(),
    features: PlanEntitlementValueRecordSchema,
  }).strict()).max(3),
}).strict();
export type PublicPlanInformation = z.infer<typeof PublicPlanInformationSchema>;
export const PlanEntitlementUpdateSchema = z.object({ value: PlanEntitlementValueSchema, reason: z.string().trim().max(500).optional() }).strict();
export const PlanEntitlementBatchUpdateSchema = z.object({
  changes: z.array(z.object({ featureKey: PlanEntitlementFeatureKeySchema, value: PlanEntitlementValueSchema }).strict()).min(1).max(PLAN_ENTITLEMENT_FEATURES.length)
    .refine((changes) => new Set(changes.map((change) => change.featureKey)).size === changes.length, "Each feature can only be changed once per save.")
    .superRefine((changes, context) => changes.forEach((change, index) => {
      if (!isRegisteredEntitlementValue(change.featureKey, change.value)) context.addIssue({ code: "custom", path: [index, "value"], message: "The value does not match this registered feature." });
    })),
  reason: z.string().trim().max(500).optional(),
}).strict();

export const EffectiveCustomerEntitlementsSchema = z.object({
  planKey: PlanKeySchema,
  planName: z.string().trim().min(1),
  features: z.array(z.object({
    key: PlanEntitlementFeatureKeySchema,
    value: PlanEntitlementValueSchema,
    source: z.enum(["plan", "override", "customer_override"]),
    operational: z.boolean(),
  }).strict()).length(PLAN_ENTITLEMENT_FEATURES.length),
  resolvedAt: z.iso.datetime(),
}).strict();

export const WebsiteEditorAccessSchema = z.object({
  role: z.enum(["admin", "owner", "editor", "viewer"]),
  entitlements: EffectiveCustomerEntitlementsSchema.nullable(),
  /** The website belongs to a free (unpaid, self-registered) draft account, which has smaller image limits. */
  freeDraft: z.boolean().optional(),
}).strict();
export type WebsiteEditorAccess = z.infer<typeof WebsiteEditorAccessSchema>;

export const EntitlementOverrideStatusSchema = z.enum(["scheduled", "active", "expired", "cancelled"]);
export const EntitlementOverrideSchema = z.object({
  id: z.uuid(), planKey: PlanKeySchema, featureKey: PlanEntitlementFeatureKeySchema,
  value: PlanEntitlementValueSchema, startsAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  createdByUserId: z.uuid(), createdAt: z.iso.datetime(), updatedByUserId: z.uuid().nullable(),
  createdByName: z.string().nullable().optional(), createdByEmail: z.email().nullable().optional(),
  updatedByName: z.string().nullable().optional(), updatedByEmail: z.email().nullable().optional(),
  updatedAt: z.iso.datetime(), reason: z.string().nullable(), cancelledAt: z.iso.datetime().nullable(),
  cancelledByUserId: z.uuid().nullable(), cancellationReason: z.string().nullable(),
  status: EntitlementOverrideStatusSchema,
}).strict();
const EntitlementOverrideFields = {
  id: z.uuid(), featureKey: PlanEntitlementFeatureKeySchema,
  value: PlanEntitlementValueSchema, startsAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  createdByUserId: z.uuid(), createdAt: z.iso.datetime(), updatedByUserId: z.uuid().nullable(),
  createdByName: z.string().nullable().optional(), createdByEmail: z.email().nullable().optional(),
  updatedByName: z.string().nullable().optional(), updatedByEmail: z.email().nullable().optional(),
  updatedAt: z.iso.datetime(), reason: z.string().nullable(), cancelledAt: z.iso.datetime().nullable(),
  cancelledByUserId: z.uuid().nullable(), cancellationReason: z.string().nullable(),
  status: EntitlementOverrideStatusSchema,
} as const;
export const CustomerEntitlementOverrideSchema = z.object({
  ...EntitlementOverrideFields, customerUserId: z.uuid(),
  customerDisplayName: z.string().nullable().optional(), customerEmail: z.email().nullable().optional(),
}).strict();
export const EntitlementOverrideCreateSchema = z.object({
  planKey: PlanKeySchema, featureKey: PlanEntitlementFeatureKeySchema, value: PlanEntitlementValueSchema,
  startsAt: z.iso.datetime(), expiresAt: z.iso.datetime(), reason: z.string().trim().min(1).max(500),
}).strict().refine((input) => Date.parse(input.expiresAt) > Date.parse(input.startsAt), { path: ["expiresAt"], message: "Expiration must be after the start time." });
export const EntitlementOverrideUpdateSchema = z.object({
  value: PlanEntitlementValueSchema, startsAt: z.iso.datetime(), expiresAt: z.iso.datetime(), reason: z.string().trim().min(1).max(500),
}).strict().refine((input) => Date.parse(input.expiresAt) > Date.parse(input.startsAt), { path: ["expiresAt"], message: "Expiration must be after the start time." });
export const EntitlementOverrideCancelSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const CustomerEntitlementOverrideCancelSchema = EntitlementOverrideCancelSchema;
export const CustomerEntitlementOverrideCreateSchema = z.object({
  customerUserId: z.uuid(), featureKey: PlanEntitlementFeatureKeySchema, value: PlanEntitlementValueSchema,
  startsAt: z.iso.datetime(), expiresAt: z.iso.datetime(), reason: z.string().trim().min(1).max(500),
}).strict().refine((input) => Date.parse(input.expiresAt) > Date.parse(input.startsAt), { path: ["expiresAt"], message: "Expiration must be after the start time." });
export const CustomerEntitlementOverrideUpdateSchema = EntitlementOverrideUpdateSchema;
export const CustomerEntitlementOverrideListQuerySchema = z.object({
  customerUserId: z.uuid().optional(), status: EntitlementOverrideStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(10000).default(0),
}).strict();
export const EntitlementOverrideListQuerySchema = z.object({ status: EntitlementOverrideStatusSchema.optional(), planKey: PlanKeySchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(10000).default(0) }).strict();
export const EntitlementOverrideCollectionSchema = z.object({ overrides: z.array(EntitlementOverrideSchema), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();
export const CustomerEntitlementOverrideCollectionSchema = z.object({ overrides: z.array(CustomerEntitlementOverrideSchema), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();
export type EntitlementOverrideCollection = z.infer<typeof EntitlementOverrideCollectionSchema>;
export const EntitlementAuditListQuerySchema = z.object({ planKey: PlanKeySchema.optional(), featureKey: PlanEntitlementFeatureKeySchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(10000).default(0) }).strict();
export const EntitlementAuditEventSchema = z.object({
  id: z.uuid(), actorUserId: z.uuid().nullable(), action: z.enum(["plan_entitlement.updated", "override.created", "override.updated", "override.cancelled", "override.expired"]),
  actorName: z.string().nullable().optional(), actorEmail: z.email().nullable().optional(),
  planKey: PlanKeySchema, featureKey: PlanEntitlementFeatureKeySchema, overrideId: z.uuid().nullable(),
  previousValue: PlanEntitlementValueSchema.nullable(), nextValue: PlanEntitlementValueSchema.nullable(),
  metadata: z.record(z.string(), z.unknown()), occurredAt: z.iso.datetime(),
}).strict();
export const EntitlementAuditCollectionSchema = z.object({ events: z.array(EntitlementAuditEventSchema), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();
export const CustomerEntitlementAuditEventSchema = z.object({
  id: z.uuid(), actorUserId: z.uuid().nullable(), action: z.enum(["override.created", "override.updated", "override.cancelled", "override.expired"]),
  actorName: z.string().nullable().optional(), actorEmail: z.email().nullable().optional(),
  customerUserId: z.uuid(), featureKey: PlanEntitlementFeatureKeySchema, overrideId: z.uuid().nullable(),
  previousValue: PlanEntitlementValueSchema.nullable(), nextValue: PlanEntitlementValueSchema.nullable(),
  metadata: z.record(z.string(), z.unknown()), occurredAt: z.iso.datetime(),
}).strict();
export const CustomerEntitlementAuditCollectionSchema = z.object({ events: z.array(CustomerEntitlementAuditEventSchema), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();
export type EntitlementAuditCollection = z.infer<typeof EntitlementAuditCollectionSchema>;

export type EntitlementOverride = z.infer<typeof EntitlementOverrideSchema>;
export type CustomerEntitlementOverride = z.infer<typeof CustomerEntitlementOverrideSchema>;
export type EntitlementAuditEvent = z.infer<typeof EntitlementAuditEventSchema>;
export type CustomerEntitlementAuditEvent = z.infer<typeof CustomerEntitlementAuditEventSchema>;
