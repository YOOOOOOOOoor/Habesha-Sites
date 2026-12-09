import { GeneratedTemplateIdSchema, TemplateDefaultMediaSchema, TemplateDefaultSchema, TemplateDefaultsListSchema, TemplateDefaultUpdateSchema, type TemplateDefaultUpdate } from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

export async function fetchTemplateDefaults() {
  const response = await apiClient.get("/admin/template-defaults");
  return TemplateDefaultsListSchema.parse(apiSuccessDataOf(response.data)).templates;
}

export async function fetchTemplateDefault(templateId: string) {
  const response = await apiClient.get(`/admin/template-defaults/${encodeURIComponent(templateId)}`);
  return TemplateDefaultSchema.parse(apiSuccessDataOf(response.data));
}

export async function saveTemplateDefault(templateId: string, update: TemplateDefaultUpdate) {
  const payload = TemplateDefaultUpdateSchema.parse(update);
  const response = await apiClient.put(`/admin/template-defaults/${encodeURIComponent(templateId)}`, payload);
  return TemplateDefaultSchema.parse(apiSuccessDataOf(response.data));
}

export async function uploadTemplateDefaultImage(templateId: string, file: File) {
  const namespace = GeneratedTemplateIdSchema.safeParse(templateId).success ? "/admin/generated-templates" : "/admin/template-defaults";
  const bytes = await file.arrayBuffer();
  const response = await apiClient.post(`${namespace}/${encodeURIComponent(templateId)}/media`, bytes, {
    headers: { "Content-Type": file.type, "X-Original-Filename": file.name },
    transformRequest: [(data) => data],
  });
  return TemplateDefaultMediaSchema.parse(apiSuccessDataOf(response.data));
}

export async function deleteTemplateDefaultImage(templateId: string, assetId: string) {
  const namespace = GeneratedTemplateIdSchema.safeParse(templateId).success ? "/admin/generated-templates" : "/admin/template-defaults";
  await apiClient.delete(`${namespace}/${encodeURIComponent(templateId)}/media/${encodeURIComponent(assetId)}`);
}
