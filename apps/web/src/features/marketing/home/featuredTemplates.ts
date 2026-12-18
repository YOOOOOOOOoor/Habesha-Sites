import type { CatalogTemplate, GeneratedTemplate, HomepageContent, HomepageImage } from "@habesha/contracts";
import { adaptGeneratedCafeTemplate } from "@/templates/catalog";
import { createGeneratedTemplatePreviewContent } from "@/templates/templatePreview";
import { hasPublicTemplatePreview } from "@/templates/rendererRegistry";
import { fetchPublicGeneratedTemplatePreviews, fetchPublicVisibleGalleryTemplates } from "@/features/marketing/publicTemplateCatalog";

/** One card in the homepage carousel. */
export type HomeFeaturedCard = { template: CatalogTemplate; label: string; description?: string; cardImage?: HomepageImage };

/**
 * Every template a visitor can open: visible built-ins and visible generated designs. Generated designs
 * are optional extras, so their failure leaves the built-ins in place.
 */
export async function fetchPublicHomepageTemplates(signal?: AbortSignal): Promise<CatalogTemplate[]> {
  const [builtIns, generated] = await Promise.all([
    fetchPublicVisibleGalleryTemplates(signal),
    hasPublicTemplatePreview("cafe-legacy") ? fetchPublicGeneratedTemplatePreviews(signal).catch(() => []) : Promise.resolve([]),
  ]);
  const generatedTemplates = generated.map((template) => {
    const previewContent = template.contentConfig ?? createGeneratedTemplatePreviewContent(template.designConfig);
    previewContent.slug = `template-gallery-${template.templateId}`;
    return adaptGeneratedCafeTemplate({ ...template, contentConfig: previewContent } as unknown as GeneratedTemplate).template;
  });
  return [...builtIns, ...generatedTemplates];
}

/**
 * The carousel cards. Content saved by the Home page editor lists its templates in order; each must
 * still be public (hidden templates drop out). Older content has no list, so the templates marked
 * Featured in the Template Library are used, as before. `undefined` while the data is loading.
 */
export function resolveFeaturedCards(content: Pick<HomepageContent, "featuredTemplates">, publicTemplates: CatalogTemplate[] | undefined, libraryFeatured: CatalogTemplate[] | undefined): HomeFeaturedCard[] | undefined {
  if (!content.featuredTemplates) return libraryFeatured?.map((template) => ({ template, label: template.displayName }));
  if (!publicTemplates) return undefined;
  const byId = new Map(publicTemplates.map((template) => [template.id, template]));
  return content.featuredTemplates.flatMap((item) => {
    const template = byId.get(item.templateId);
    if (!template) return [];
    return [{
      template,
      label: item.label || template.displayName,
      ...(item.description ? { description: item.description } : {}),
      ...(item.cardImage ? { cardImage: item.cardImage } : {}),
    }];
  });
}
