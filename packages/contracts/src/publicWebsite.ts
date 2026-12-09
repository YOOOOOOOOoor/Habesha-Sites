import { z } from "zod";
import { PersonalBuiltInTemplateIdSchema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema, WebsiteContentAnySchema, type PersonalWebsiteContentV1, type SharedWebsiteContentV1 } from "./templateCatalog.js";
import { WebsiteSlugSchema } from "./websiteSlug.js";
import { GeneratedTemplateDesignConfigSchema, type GeneratedTemplateDesignConfig } from "./generatedTemplate.js";
import { CatalogTemplateIdSchema, type CatalogTemplateId } from "./templateCatalog.js";
import { CafeWebsiteAnyContentSchema, type CafeWebsiteAnyContent } from "./cafeTemplate.js";

export { WebsiteSlugSchema } from "./websiteSlug.js";

export const PublicWebsiteSlugParamsSchema = z.object({
  slug: WebsiteSlugSchema,
});

/** Runtime-only presentation entitlement; it is never stored in customer website content. */
const PublicWebsiteContentOnlySchema = z.custom<PublicWebsiteData>((value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.content !== undefined) {
    const shared = SharedWebsiteContentV1Schema.safeParse(record.content);
    const personal = PersonalWebsiteContentV1Schema.safeParse(record.content);
    const identityMatches = shared.success
      ? record.catalogTemplateId === "restaurant-heritage" || record.catalogTemplateId === "restaurant-modern"
      : personal.success && PersonalBuiltInTemplateIdSchema.safeParse(record.catalogTemplateId).success;
    return typeof record.slug === "string" && (shared.success || personal.success)
      && identityMatches
      && record.generatedDesignConfig === undefined
      && (record.platformBrandingEnabled === undefined || typeof record.platformBrandingEnabled === "boolean");
  }
  const { platformBrandingEnabled: _branding, generatedDesignConfig: _design, catalogTemplateId: _catalogTemplateId, ...content } = record;
  return WebsiteContentAnySchema.safeParse(content).success
    && (record.platformBrandingEnabled === undefined || typeof record.platformBrandingEnabled === "boolean")
    && (record.generatedDesignConfig === undefined || GeneratedTemplateDesignConfigSchema.safeParse(record.generatedDesignConfig).success)
    && (record.catalogTemplateId === undefined || record.catalogTemplateId === null || CatalogTemplateIdSchema.safeParse(record.catalogTemplateId).success);
});
export const PublicWebsiteDataSchema = PublicWebsiteContentOnlySchema;

export const PublicWebsiteContentQuerySchema = z.object({
  locale: z.string().trim().min(2).max(35).optional(),
});

export type PublicWebsiteData = (CafeWebsiteAnyContent & { platformBrandingEnabled?: boolean; generatedDesignConfig?: GeneratedTemplateDesignConfig; catalogTemplateId?: CatalogTemplateId | null }) | ({ slug: string; content: SharedWebsiteContentV1; platformBrandingEnabled?: boolean; catalogTemplateId: "restaurant-heritage" | "restaurant-modern" }) | ({ slug: string; content: PersonalWebsiteContentV1; platformBrandingEnabled?: boolean; catalogTemplateId: "personal-portfolio" | "personal-brand" });

export function parsePublicWebsiteData(value: unknown, requestedSlug: string): PublicWebsiteData {
  const website = PublicWebsiteDataSchema.parse(value);
  if ((website as PublicWebsiteData).slug !== requestedSlug) {
    throw new Error("Public website data slug did not match the requested slug.");
  }
  return website;
}
