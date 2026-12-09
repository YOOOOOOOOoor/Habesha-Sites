import { createInitialCafeTemplateDefaults, type CatalogTemplate } from "@habesha/contracts";
import { builtInTemplateCatalog } from "./catalog";

/** Public previews include every registered built-in template. */
export const publicGalleryTemplates: readonly CatalogTemplate[] = builtInTemplateCatalog;

/** Public Urban previews must never inherit stale or customer-shaped content from a caller. */
export function publicPreviewTemplate(template: CatalogTemplate): CatalogTemplate {
  if (template.id !== "cafe-urban" || template.category !== "cafe-bakery" || template.source.kind !== "builtin") return template;
  return { ...template, defaultContent: createInitialCafeTemplateDefaults("cafe-urban") };
}

/** The stable catalog ID is the route slug; the category is also catalog metadata. */
export function templatePreviewPath(template: Pick<CatalogTemplate, "category" | "id">): string {
  return `/templates/${encodeURIComponent(template.category)}/${encodeURIComponent(template.id)}`;
}

/** Use a Café's content slug so its renderer resolves the preview as the site home route. */
export function templateRendererPreviewPath(template: Pick<CatalogTemplate, "id" | "defaultContent">): string {
  const content = template.defaultContent;
  const slug = typeof content === "object" && content !== null && "slug" in content
    ? (content as { slug?: unknown }).slug
    : undefined;
  return `/site/${typeof slug === "string" && slug ? slug : `template-gallery-${template.id}`}`;
}

export function resolvePublicGalleryTemplate(category: string | undefined, slug: string | undefined): CatalogTemplate | undefined {
  if (!category || !slug) return undefined;
  return publicGalleryTemplates.find((template) => template.category === category && template.id === slug);
}

export interface PublicTemplateSelection {
  category: CatalogTemplate["category"];
  catalogTemplateId: string;
}

/** Accept only a category and stable ID that resolve together in the public catalog. */
export function parsePublicTemplateSelection(value: unknown): PublicTemplateSelection | undefined {
  if (!value || typeof value !== "object") return undefined;
  const state = value as Record<string, unknown>;
  const selection = state.templateSelection;
  if (!selection || typeof selection !== "object") return undefined;
  const candidate = selection as Record<string, unknown>;
  if (typeof candidate.category !== "string" || typeof candidate.catalogTemplateId !== "string") return undefined;
  const template = resolvePublicGalleryTemplate(candidate.category, candidate.catalogTemplateId);
  return template ? { category: template.category, catalogTemplateId: template.id } : undefined;
}
