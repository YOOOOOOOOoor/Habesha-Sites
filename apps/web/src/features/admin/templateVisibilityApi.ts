import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";
import type { PublicGeneratedTemplateCollection } from "@habesha/contracts";

export interface TemplateVisibility { templateId: string; isVisible: boolean; isFeatured: boolean; featuredAt: string | null }
export interface PublicTemplateVisibility { templateId: string; isVisible: true }
type AdminResponseData = { templates: TemplateVisibility[] };
export type PublicHomepageTemplateData = {
  builtInTemplates: Array<{ templateId: string; featuredAt: string }>;
  generatedTemplates: Array<PublicGeneratedTemplateCollection["templates"][number] & { featuredAt: string }>;
  publicTemplateCount: number;
};

export async function fetchPublicTemplateVisibility(signal?: AbortSignal): Promise<PublicTemplateVisibility[]> {
  const response = await fetch("/api/v1/public/template-visibility", { headers: { Accept: "application/json" }, cache: "no-cache", signal });
  if (!response.ok) throw new Error("Template visibility could not be loaded.");
  return (apiSuccessDataOf(await response.json()) as { templates: PublicTemplateVisibility[] }).templates;
}

export async function fetchPublicHomepageTemplateData(signal?: AbortSignal): Promise<PublicHomepageTemplateData> {
  const response = await fetch("/api/v1/public/template-visibility/featured", { headers: { Accept: "application/json" }, cache: "no-cache", signal });
  if (!response.ok) throw new Error("Homepage template data could not be loaded.");
  return apiSuccessDataOf(await response.json()) as PublicHomepageTemplateData;
}

export async function fetchAdminTemplateVisibility(): Promise<TemplateVisibility[]> {
  const response = await apiClient.get("/admin/template-visibility");
  return (apiSuccessDataOf(response.data) as AdminResponseData).templates;
}

export async function updateTemplateVisibility(templateId: string, isVisible: boolean): Promise<TemplateVisibility> {
  const response = await apiClient.patch(`/admin/template-visibility/${encodeURIComponent(templateId)}`, { isVisible });
  return apiSuccessDataOf(response.data) as TemplateVisibility;
}

export async function updateTemplateFeatured(templateId: string, isFeatured: boolean): Promise<TemplateVisibility> {
  const response = await apiClient.patch(`/admin/template-visibility/${encodeURIComponent(templateId)}/featured`, { isFeatured });
  return apiSuccessDataOf(response.data) as TemplateVisibility;
}
