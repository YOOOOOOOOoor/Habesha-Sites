import { z } from "zod";
import { WebsiteRecordSchema } from "./websites.js";
import { WebsiteSlugSchema, normalizeWebsiteSlug } from "./websiteSlug.js";
import { PlanKeySchema } from "./entitlements.js";
import { CafeTemplateDesignIdSchema } from "./templateDesign.js";
import { GeneratedTemplateIdSchema } from "./generatedTemplate.js";
import { CatalogTemplateIdSchema, PersonalBuiltInTemplateIdSchema } from "./templateCatalog.js";
import { AccountCategoryKeySchema } from "./accountCategory.js";

const OptionalText = (max: number) => z.string().trim().max(max).refine((value) => !value.includes("\u0000"));

export const CustomerOnboardingDataSchema = z.object({
  slug: WebsiteSlugSchema.optional(),
  businessName: z.string().trim().min(1).max(200),
  businessType: z.enum(["cafe", "restaurant", "personal", "e-commerce"]),
  description: z.string().trim().min(1).max(5000),
  phone: z.string().trim().regex(/^\+?[0-9().\s-]{3,40}$/u).optional().or(z.literal("")),
  email: z.email().max(254).optional().or(z.literal("")),
  address: OptionalText(250).optional().or(z.literal("")),
}).strict();

/**
 * Saved setup answers while the wizard is being filled in. Autosave runs a moment after each keystroke, so a
 * field can be empty or half-typed ("hello@", "+251 9"): only the length is checked here. The full rules
 * (CustomerOnboardingDataSchema) apply when the website is created.
 */
const DraftText = (max: number) => z.string().max(max).refine((value) => !value.includes("\u0000"));
export const CustomerOnboardingDraftDataSchema = z.object({
  slug: WebsiteSlugSchema.optional(),
  businessName: DraftText(200),
  businessType: CustomerOnboardingDataSchema.shape.businessType,
  description: DraftText(5000),
  phone: DraftText(40),
  email: DraftText(254),
  address: DraftText(250),
}).partial().strict();

export const CustomerOnboardingProgressInputSchema = z.object({
  step: z.number().int().min(1).max(4),
  data: CustomerOnboardingDraftDataSchema,
}).strict();

export const CustomerOnboardingStateSchema = z.object({
  step: z.number().int().min(1).max(4),
  data: CustomerOnboardingDraftDataSchema,
  complete: z.boolean(),
  hasWebsite: z.boolean(),
  /** The customer registered themselves (not created by an administrator); only they get the focused first-website setup. */
  selfService: z.boolean().optional(),
}).strict();

/**
 * Image limits for a free (unpaid, self-registered) draft, across all of the account's websites.
 * Paid plans and trials keep the per-website limits (100 images, 50 MiB, 5 MiB each).
 */
export const FREE_DRAFT_MEDIA_LIMITS = { maxImages: 20, maxFileBytes: 3 * 1024 * 1024, maxTotalBytes: 25 * 1024 * 1024 } as const;
export const FREE_DRAFT_MEDIA_ERROR_CODES = ["FREE_IMAGE_TOO_LARGE", "FREE_IMAGE_LIMIT_REACHED", "FREE_STORAGE_LIMIT_REACHED"] as const;
export type FreeDraftMediaErrorCode = (typeof FREE_DRAFT_MEDIA_ERROR_CODES)[number];

/** Guided tours whose state is kept per customer on the server (shared across devices). */
export const CustomerGuideKeySchema = z.enum(["editor_tour", "wizard_guide"]);
/** "hidden": the customer closed the walkthrough for now and can bring it back. */
export const CustomerGuideOutcomeSchema = z.enum(["completed", "skipped", "hidden"]);
export const CustomerGuideStepSchema = z.string().regex(/^[a-z][a-z-]{0,39}$/u);
export const CustomerGuideProgressSchema = z.object({
  guideKey: CustomerGuideKeySchema,
  /** null until the customer finishes, skips or hides the guide. */
  outcome: CustomerGuideOutcomeSchema.nullable(),
  /** The step a resumable guide (the creation wizard's) is on. */
  step: CustomerGuideStepSchema.nullable().optional(),
  updatedAt: z.string().datetime({ offset: true }).nullable(),
}).strict();
/** The whole state is written each time: outcome null with a step means "in progress at this step". */
export const CustomerGuideProgressInputSchema = z.object({ outcome: CustomerGuideOutcomeSchema.nullable(), step: CustomerGuideStepSchema.nullable().optional() }).strict();
export type CustomerGuideOutcome = z.infer<typeof CustomerGuideOutcomeSchema>;
export type CustomerGuideKey = z.infer<typeof CustomerGuideKeySchema>;
export type CustomerGuideProgress = z.infer<typeof CustomerGuideProgressSchema>;

export const CustomerSlugQuerySchema = z.object({ slug: z.string().trim().min(1).max(120).transform(normalizeWebsiteSlug).pipe(WebsiteSlugSchema) }).strict();
export const CustomerSlugAvailabilitySchema = z.object({ slug: WebsiteSlugSchema, available: z.boolean() }).strict();

export const CustomerWebsiteCreationInputSchema = z.object({
  data: CustomerOnboardingDataSchema.omit({ slug: true }),
  slug: z.string().trim().min(1).max(120).transform(normalizeWebsiteSlug).pipe(WebsiteSlugSchema),
  templateId: CafeTemplateDesignIdSchema.optional(),
  generatedTemplateId: GeneratedTemplateIdSchema.optional(),
  catalogTemplateId: CatalogTemplateIdSchema.optional(),
  /** The account category the customer confirmed for their first website. Must match the template's category. */
  accountCategory: AccountCategoryKeySchema.optional(),
}).strict().superRefine((input, context) => {
  if (input.templateId && input.generatedTemplateId) context.addIssue({ code: "custom", path: ["generatedTemplateId"], message: "Choose either a built-in or generated template." });
  if (input.catalogTemplateId && input.templateId && input.catalogTemplateId !== input.templateId) context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Catalog and legacy template identities must match." });
  if (input.catalogTemplateId && input.generatedTemplateId && input.catalogTemplateId !== input.generatedTemplateId) context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Catalog and generated template identities must match." });
  if (input.data.businessType === "personal" && !PersonalBuiltInTemplateIdSchema.safeParse(input.catalogTemplateId ?? input.templateId).success) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Choose a Personal template for a Personal website." });
  }
});

export const CustomerWebsiteSchema = WebsiteRecordSchema.extend({
  membershipRole: z.enum(["owner", "editor", "viewer"]),
  catalogTemplateId: CatalogTemplateIdSchema.nullable().optional(),
  hasOrders: z.boolean().optional(),
  published: z.boolean(),
  publishedAt: z.iso.datetime().nullable(),
  access: z.object({
    account: z.object({
      status: z.enum(["paid_active", "paid_grace", "paid_expired", "trial_active", "trial_expired", "manually_deactivated", "account_suspended", "no_active_coverage", "owner_unavailable"]),
      subscriptionExpiresAt: z.iso.datetime().nullable(),
      graceEndsAt: z.iso.datetime().nullable(),
      trialExpiresAt: z.iso.datetime().nullable(),
    }).strict(),
    website: z.object({
      status: z.enum(["publicly_accessible", "unpublished", "administrator_suspended", "account_expiry_suspension", "website_expired", "account_restricted", "owner_unavailable"]),
      expiresAt: z.iso.datetime().nullable(),
    }).strict(),
    editing: z.object({
      available: z.boolean(),
      reason: z.enum(["available", "account_suspended", "paid_grace", "membership_read_only", "subscription_inactive", "trial_expired", "owner_unavailable"]),
    }).strict(),
    publishing: z.object({
      available: z.boolean(),
      reason: z.enum(["available", "account_suspended", "paid_grace", "membership_not_owner", "subscription_inactive", "trial_expired", "owner_unavailable"]),
    }).strict(),
  }).strict(),
}).strict();

export const CustomerDashboardSchema = z.object({
  customer: z.object({ displayName: z.string(), email: z.string().email(), subscriptionState: z.string().nullable().optional() }).strict(),
  plan: z.object({ key: PlanKeySchema, name: z.string(), websiteLimit: z.number().int().positive().nullable() }).strict(),
  websiteUsage: z.object({ used: z.number().int().nonnegative(), limit: z.number().int().positive().nullable(), canCreate: z.boolean() }).strict(),
  onboardingComplete: z.boolean(),
  websites: z.array(CustomerWebsiteSchema),
}).strict();

export type CustomerOnboardingData = z.infer<typeof CustomerOnboardingDataSchema>;
export type CustomerOnboardingProgressInput = z.infer<typeof CustomerOnboardingProgressInputSchema>;
export type CustomerWebsiteCreationInput = z.infer<typeof CustomerWebsiteCreationInputSchema>;
export type CustomerDashboard = z.infer<typeof CustomerDashboardSchema>;
