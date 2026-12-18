import { z } from "zod";
import { WebsiteSlugSchema } from "./publicWebsite.js";
import { AccountCategoryKeySchema } from "./accountCategory.js";
import { CafeWebsiteAnyContentSchema } from "./cafeTemplate.js";
import { ProductSchema, ProductCategorySchema, ProductInputSchema } from "./cafeTemplate.js";
import { CafeTemplateDesignIdSchema } from "./templateDesign.js";
import { GeneratedTemplateIdSchema, GeneratedTemplateDesignConfigSchema } from "./generatedTemplate.js";
import { CatalogTemplateIdSchema, PersonalBuiltInTemplateIdSchema, SelectableBuiltInTemplateIdSchema, WebsiteContentAnySchema, WebsiteEditorAnyContentSchema } from "./templateCatalog.js";

const OptionalHttpUrlSchema = z.url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "http:" || protocol === "https:";
}, "URL must use HTTP or HTTPS.").optional().or(z.literal(""));

function withoutNullCharacter(value: string): boolean {
  return !value.includes("\u0000");
}

export const WebsiteDraftContentSchema = z.object({
  slug: WebsiteSlugSchema,
  businessName: z.string().trim().min(1).max(200).refine(withoutNullCharacter, "Text cannot contain a null character."),
  description: z.string().trim().min(1).max(5000).refine(withoutNullCharacter, "Text cannot contain a null character."),
  seo: z.object({
    title: z.string().trim().min(1).max(300).refine(withoutNullCharacter, "Text cannot contain a null character."),
    description: z.string().trim().min(1).max(1000).refine(withoutNullCharacter, "Text cannot contain a null character."),
    canonicalUrl: OptionalHttpUrlSchema,
    openGraphImageUrl: OptionalHttpUrlSchema,
  }).strict(),
}).strict();

export const CreateWebsiteInputSchema = z.object({
  slug: WebsiteSlugSchema,
  businessName: z.string().trim().min(1).max(200).refine(withoutNullCharacter, "Text cannot contain a null character."),
  description: z.string().trim().min(1).max(5000).refine(withoutNullCharacter, "Text cannot contain a null character."),
  expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
  templateId: CafeTemplateDesignIdSchema.optional(),
  generatedTemplateId: GeneratedTemplateIdSchema.optional(),
  catalogTemplateId: CatalogTemplateIdSchema.optional(),
  /** The account category the customer confirmed. Must match the template's category. */
  accountCategory: AccountCategoryKeySchema.optional(),
}).strict().superRefine((input, context) => {
  if (input.templateId && input.generatedTemplateId) {
    context.addIssue({ code: "custom", path: ["generatedTemplateId"], message: "Choose either a built-in or generated template." });
  }
  if (input.catalogTemplateId && input.templateId && input.catalogTemplateId !== input.templateId) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Catalog and café template identities must match." });
  }
  if (input.catalogTemplateId && input.templateId && GeneratedTemplateIdSchema.safeParse(input.catalogTemplateId).success) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "A generated catalog template cannot be combined with a café template ID." });
  }
  if (input.catalogTemplateId && input.generatedTemplateId && input.catalogTemplateId !== input.generatedTemplateId) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Catalog and generated template identities must match." });
  }
  const knownButUnregisteredPersonal = PersonalBuiltInTemplateIdSchema.safeParse(input.catalogTemplateId).success;
  if (input.catalogTemplateId && !input.generatedTemplateId && !input.templateId && !knownButUnregisteredPersonal && !SelectableBuiltInTemplateIdSchema.safeParse(input.catalogTemplateId).success) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "This catalog template is not available for website creation yet." });
  }
});

export const UpdateWebsiteSettingsInputSchema = z.object({
  expectedRevision: z.number().int().positive(),
  businessName: z.string().trim().min(1).max(200).refine(withoutNullCharacter, "Text cannot contain a null character."),
  description: z.string().trim().min(1).max(5000).refine(withoutNullCharacter, "Text cannot contain a null character."),
  seoTitle: z.string().trim().min(1).max(300).refine(withoutNullCharacter, "Text cannot contain a null character."),
  seoDescription: z.string().trim().min(1).max(1000).refine(withoutNullCharacter, "Text cannot contain a null character."),
  canonicalUrl: OptionalHttpUrlSchema,
  openGraphImageUrl: OptionalHttpUrlSchema,
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
}).strict();

export const UpdateWebsiteStatusInputSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("active"), reason: z.string().trim().min(1).max(500).optional() }).strict(),
  z.object({ status: z.literal("suspended"), reason: z.string().trim().min(1).max(500) }).strict(),
]);

export const UpdateWebsiteEditorInputSchema = z.object({
  expectedRevision: z.number().int().positive(),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  content: WebsiteEditorAnyContentSchema,
  generatedTemplateId: GeneratedTemplateIdSchema.nullable().optional(),
  /** Omitted by legacy clients; the saved identity is preserved. */
  catalogTemplateId: CatalogTemplateIdSchema.optional(),
}).strict().superRefine((input, context) => {
  if (input.catalogTemplateId && input.generatedTemplateId && input.catalogTemplateId !== input.generatedTemplateId) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Catalog and generated template identities must match." });
  }
  if (input.catalogTemplateId && input.generatedTemplateId === null && GeneratedTemplateIdSchema.safeParse(input.catalogTemplateId).success) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "A generated catalog template cannot be cleared in the same update." });
  }
  const family = "schema" in input.content ? input.content.schema.family : undefined;
  if (family === "shared" && input.catalogTemplateId !== "restaurant-heritage" && input.catalogTemplateId !== "restaurant-modern") {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Shared Restaurant content requires a Restaurant catalog template identity." });
  }
  if (family === "personal" && !PersonalBuiltInTemplateIdSchema.safeParse(input.catalogTemplateId).success) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Personal content requires a Personal catalog template identity." });
  }
  if (family === undefined && (input.catalogTemplateId === "restaurant-heritage" || input.catalogTemplateId === "restaurant-modern" || PersonalBuiltInTemplateIdSchema.safeParse(input.catalogTemplateId).success)) {
    context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Restaurant catalog identities require shared content." });
  }
  if (family !== undefined && input.generatedTemplateId) context.addIssue({ code: "custom", path: ["generatedTemplateId"], message: "Generated Café templates cannot be combined with shared website content." });
});

export const WebsiteEditorDataSchema = z.object({
  id: z.uuid(),
  slug: WebsiteSlugSchema,
  revision: z.number().int().positive(),
  expiresAt: z.iso.datetime().nullable(),
  status: z.enum(["active", "suspended"]),
  lifecycleState: z.enum(["active", "suspended", "expired"]),
  updatedAt: z.iso.datetime(),
  content: WebsiteContentAnySchema,
  catalogTemplateId: CatalogTemplateIdSchema.nullable().optional(),
  generatedDesignConfig: GeneratedTemplateDesignConfigSchema.nullable().optional(),
}).strict().superRefine((website, context) => {
  const family = "schema" in website.content ? website.content.schema.family : undefined;
  if (family === "shared" && website.catalogTemplateId !== "restaurant-heritage" && website.catalogTemplateId !== "restaurant-modern") context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Shared Restaurant content requires a Restaurant catalog identity." });
  if (family === "personal" && !PersonalBuiltInTemplateIdSchema.safeParse(website.catalogTemplateId).success) context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Personal content requires a Personal catalog identity." });
  if (family === undefined && (website.catalogTemplateId === "restaurant-heritage" || website.catalogTemplateId === "restaurant-modern" || PersonalBuiltInTemplateIdSchema.safeParse(website.catalogTemplateId).success)) context.addIssue({ code: "custom", path: ["catalogTemplateId"], message: "Catalog identity requires matching website content." });
});

export const WebsitePublicationSchema = z.object({
  websiteId: z.uuid(),
  slug: WebsiteSlugSchema,
  publishedVersionId: z.uuid().nullable(),
  versionNumber: z.number().int().positive().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  publishedContent: WebsiteContentAnySchema.nullable(),
  catalogTemplateId: CatalogTemplateIdSchema.nullable().optional(),
  publishedCatalogTemplateId: CatalogTemplateIdSchema.nullable().optional(),
  publishedGeneratedDesignConfig: GeneratedTemplateDesignConfigSchema.nullable().optional(),
  draftRevision: z.number().int().positive(),
  hasUnpublishedChanges: z.boolean(),
  approvalRequest: z.object({ id: z.uuid(), status: z.enum(["pending", "approved", "rejected"]), submittedAt: z.iso.datetime(), rejectionReason: z.string().nullable(), catalogTemplateId: CatalogTemplateIdSchema.nullable().optional() }).nullable().optional(),
}).strict();

export const AdminPublicationApprovalSchema = z.object({ id: z.uuid(), websiteId: z.uuid(), slug: WebsiteSlugSchema, businessName: z.string(), ownerId: z.uuid(), ownerName: z.string(), ownerEmail: z.email(), submittedAt: z.iso.datetime(), draftRevision: z.number().int().positive(), basePublishedVersionId: z.uuid().nullable(), templateKey: z.string(), templateRevision: z.string(), contentSnapshot: WebsiteContentAnySchema, catalogTemplateId: CatalogTemplateIdSchema.nullable().optional(), generatedDesignConfig: GeneratedTemplateDesignConfigSchema.nullable().optional(), status: z.enum(["pending", "approved", "rejected"]), rejectionReason: z.string().nullable() }).strict();
export const AdminPublicationApprovalsSchema = z.object({ requests: z.array(AdminPublicationApprovalSchema), total: z.number().int().nonnegative(), limit: z.number().int().positive(), offset: z.number().int().nonnegative() }).strict();

export const PublishWebsiteInputSchema = z.object({
  expectedRevision: z.number().int().positive(),
}).strict();

export const WebsiteMediaAssetSchema = z.object({
  id: z.uuid(),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().positive(),
  imageUrl: z.string().regex(/^\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u),
  originalFilename: z.string().trim().min(1).max(255).optional(),
  createdAt: z.iso.datetime(),
  referencedByDraft: z.boolean(),
  referencedByPublishedVersion: z.boolean(),
}).strict();

export const WebsiteMediaCollectionSchema = z.array(WebsiteMediaAssetSchema);

export const ProductCategoryInputSchema = ProductCategorySchema.omit({ id: true }).strict();
export type ProductInput = z.infer<typeof ProductInputSchema>;
export type ProductCategoryInput = z.infer<typeof ProductCategoryInputSchema>;
export const WebsiteProductEditorDataSchema = z.object({ products: z.array(ProductSchema), categories: z.array(ProductCategorySchema) }).strict();
export const ProductListQuerySchema = z.object({ search: z.string().trim().max(100).optional(), category: z.string().max(80).optional(), color: z.string().max(40).optional(), minPrice: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/u).optional(), maxPrice: z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/u).optional(), availability: z.enum(["all", "available", "unavailable", "preorder"]).default("all"), sort: z.enum(["featured", "newest", "price-asc", "price-desc", "name"]).default("featured"), page: z.coerce.number().int().min(1).max(10000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(24) }).strict();
export const ProductListResultSchema = z.object({ products: z.array(ProductSchema), total: z.number().int().nonnegative(), page: z.number().int().positive(), pageSize: z.number().int().positive() }).strict();

export const WebsiteListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["all", "active", "suspended", "expired"]).default("all"),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
}).strict();

export const WebsiteRecordSchema = z.object({
  id: z.uuid(),
  slug: WebsiteSlugSchema,
  businessName: z.string().nullable(),
  status: z.enum(["active", "suspended"]),
  lifecycleState: z.enum(["active", "suspended", "expired"]),
  expiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  revision: z.number().int().positive().nullable(),
  templateId: CafeTemplateDesignIdSchema.optional(),
  catalogTemplateId: CatalogTemplateIdSchema.nullable().optional(),
}).strict();

export const WebsiteDetailSchema = WebsiteRecordSchema.extend({
  businessName: z.string(),
  revision: z.number().int().positive(),
  description: z.string(),
  seoTitle: z.string(),
  seoDescription: z.string(),
  canonicalUrl: z.string().nullable(),
  openGraphImageUrl: z.string().nullable(),
}).strict();

export const WebsiteCollectionSchema = z.object({
  items: z.array(WebsiteRecordSchema),
  pagination: z.object({
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    totalItems: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
  }).strict(),
  summary: z.object({
    total: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    suspended: z.number().int().nonnegative(),
    expired: z.number().int().nonnegative(),
  }).strict(),
}).strict();

export type CreateWebsiteInput = z.infer<typeof CreateWebsiteInputSchema>;
export type UpdateWebsiteSettingsInput = z.infer<typeof UpdateWebsiteSettingsInputSchema>;
export type WebsiteRecord = z.infer<typeof WebsiteRecordSchema>;
export type WebsiteDetail = z.infer<typeof WebsiteDetailSchema>;
export type WebsiteCollection = z.infer<typeof WebsiteCollectionSchema>;
export type UpdateWebsiteEditorInput = z.infer<typeof UpdateWebsiteEditorInputSchema>;
export type WebsiteEditorData = z.infer<typeof WebsiteEditorDataSchema>;
export type WebsitePublication = z.infer<typeof WebsitePublicationSchema>;
export type PublishWebsiteInput = z.infer<typeof PublishWebsiteInputSchema>;
export type WebsiteMediaAsset = z.infer<typeof WebsiteMediaAssetSchema>;
