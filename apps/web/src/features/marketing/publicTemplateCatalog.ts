import { PublicGeneratedTemplatePreviewCollectionSchema, PublicGeneratedTemplatePreviewSchema, type CatalogTemplate, type PublicGeneratedTemplatePreview } from "@habesha/contracts";
import { fetchPublicTemplateVisibility } from "@/features/admin/templateVisibilityApi";
import { publicGalleryTemplates } from "@/templates/templatePreviewCatalog";
import { hasPublicTemplatePreview } from "@/templates/rendererRegistry";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

/** Resolve the active public gallery catalog against current visibility and renderer availability. */
export async function fetchPublicVisibleGalleryTemplates(signal?: AbortSignal): Promise<CatalogTemplate[]> {
  const visibility = await fetchPublicTemplateVisibility(signal);
  const visibleIds = new Set(visibility.map((entry) => entry.templateId));
  return publicGalleryTemplates.filter((template) =>
    visibleIds.has(template.id) && hasPublicTemplatePreview(template.rendererKey),
  );
}

/** Generated template previews use dedicated anonymous-safe endpoints; the customer catalog remains separate. */
export async function fetchPublicGeneratedTemplatePreviews(signal?: AbortSignal): Promise<PublicGeneratedTemplatePreview[]> {
  const response = await apiClient.get("/public/generated-templates/previews", { signal });
  return PublicGeneratedTemplatePreviewCollectionSchema.parse(apiSuccessDataOf(response.data)).templates;
}

export async function fetchPublicGeneratedTemplatePreview(templateId: string, signal?: AbortSignal): Promise<PublicGeneratedTemplatePreview> {
  const response = await apiClient.get(`/public/generated-templates/previews/${encodeURIComponent(templateId)}`, { signal });
  return PublicGeneratedTemplatePreviewSchema.parse(apiSuccessDataOf(response.data));
}
