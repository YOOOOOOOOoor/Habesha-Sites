import { CafeWebsiteContentV3Schema, GeneratedTemplateDesignConfigSchema, GeneratedTemplateDesignControlsSchema, GeneratedTemplateGenerationMetadataSchema, GeneratedTemplateListSchema, GeneratedTemplateModelUsageResponseSchema, GeneratedTemplateSchema, type GeneratedTemplate, type GeneratedTemplateDesignConfig, type GeneratedTemplateDesignControls, type GeneratedTemplateGenerationMetadata } from "@habesha/contracts";
import { z } from "zod";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";
import { updateTemplateVisibility } from "@/features/admin/templateVisibilityApi";

const GenerationResponseSchema = z.object({
  templateId: GeneratedTemplateSchema.shape.templateId,
  category: GeneratedTemplateSchema.shape.category,
  displayName: GeneratedTemplateSchema.shape.displayName,
  description: GeneratedTemplateSchema.shape.description,
  designConfig: GeneratedTemplateDesignConfigSchema,
  configSchemaVersion: GeneratedTemplateSchema.shape.configSchemaVersion,
  compatibility: GeneratedTemplateSchema.shape.compatibility,
  status: GeneratedTemplateSchema.shape.status,
  isVisible: GeneratedTemplateSchema.shape.isVisible,
  createdAt: GeneratedTemplateSchema.shape.createdAt,
  generationMetadata: GeneratedTemplateGenerationMetadataSchema,
}).strict();
const RefinementResponseSchema = z.object({ designConfig: GeneratedTemplateDesignConfigSchema, generationMetadata: GeneratedTemplateGenerationMetadataSchema }).strict();
const GeneratedTemplateModelCatalogSchema = z.object({
  models: z.array(z.object({ id: z.string(), name: z.string(), description: z.string(), positioning: z.string(), access: z.string(), isDefault: z.boolean() }).strict()).min(1),
  defaultModelId: z.string(),
}).strict();
// The API permits a 120-second configured deadline; leave 10 seconds for HTTP parsing/response delivery.
export const GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS = 130_000;

export async function fetchGeneratedTemplateModelCatalog() {
  const response = await apiClient.get("/admin/generated-templates/models");
  return GeneratedTemplateModelCatalogSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchGeneratedTemplateModelUsage() {
  const response = await apiClient.get("/admin/generated-templates/usage");
  return GeneratedTemplateModelUsageResponseSchema.parse(apiSuccessDataOf(response.data));
}

export async function generateAdminCafeTemplate(prompt: string, model?: string, designControls?: GeneratedTemplateDesignControls): Promise<GeneratedTemplate> {
  const controls = designControls === undefined ? undefined : GeneratedTemplateDesignControlsSchema.parse(designControls);
  const response = await apiClient.post("/admin/generated-templates/generate", { prompt, ...(model === undefined ? {} : { model }), ...(controls ? { designControls: controls } : {}) }, { timeout: GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS });
  return GenerationResponseSchema.parse(apiSuccessDataOf(response.data));
}

export async function refineAdminCafeTemplate(currentConfig: GeneratedTemplateDesignConfig, prompt: string, model?: string, designControls?: GeneratedTemplateDesignControls): Promise<{ designConfig: GeneratedTemplateDesignConfig; generationMetadata: GeneratedTemplateGenerationMetadata }> {
  const current = GeneratedTemplateDesignConfigSchema.parse(currentConfig);
  const controls = designControls === undefined ? undefined : GeneratedTemplateDesignControlsSchema.parse(designControls);
  const response = await apiClient.post("/admin/generated-templates/refine", { currentConfig: current, prompt, ...(model === undefined ? {} : { model }), ...(controls ? { designControls: controls } : {}) }, { timeout: GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS });
  return RefinementResponseSchema.parse(apiSuccessDataOf(response.data));
}

/** Build a new draft only after refinement succeeds; the current draft is never mutated. */
export async function refineAdminCafeTemplateDraft(draft: GeneratedTemplate, prompt: string, model?: string, designControls?: GeneratedTemplateDesignControls): Promise<GeneratedTemplate> {
  const result = await refineAdminCafeTemplate(draft.designConfig, prompt, model, designControls);
  return GeneratedTemplateSchema.parse({ ...draft, designConfig: result.designConfig, generationMetadata: result.generationMetadata });
}

export async function saveAdminCafeTemplate(template: GeneratedTemplate): Promise<GeneratedTemplate> {
  const payload = GeneratedTemplateSchema.parse(template);
  const response = await apiClient.post("/admin/generated-templates/save", payload);
  return GeneratedTemplateSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchAdminCafeTemplates(params: { limit?: number; offset?: number } = {}) {
  const response = await apiClient.get("/admin/generated-templates", { params });
  return GeneratedTemplateListSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchAdminCafeTemplate(templateId: string): Promise<GeneratedTemplate> {
  const response = await apiClient.get(`/admin/generated-templates/${encodeURIComponent(templateId)}`);
  return GeneratedTemplateSchema.parse(apiSuccessDataOf(response.data));
}

export async function updateAdminCafeTemplateDesignConfig(templateId: string, designConfig: GeneratedTemplateDesignConfig): Promise<GeneratedTemplate> {
  const parsedConfig = GeneratedTemplateDesignConfigSchema.parse(designConfig);
  const response = await apiClient.put(`/admin/generated-templates/${encodeURIComponent(templateId)}/design-config`, { designConfig: parsedConfig });
  return GeneratedTemplateSchema.parse(apiSuccessDataOf(response.data));
}

export async function updateAdminCafeTemplateDefaults(templateId: string, input: { expectedRevision: number; designConfig: GeneratedTemplateDesignConfig; contentConfig: GeneratedTemplate["contentConfig"] }): Promise<GeneratedTemplate> {
  if (!input.contentConfig) throw new Error("Generated template content defaults are required.");
  const payload = { expectedRevision: z.number().int().positive().parse(input.expectedRevision), designConfig: GeneratedTemplateDesignConfigSchema.parse(input.designConfig), contentConfig: CafeWebsiteContentV3Schema.parse(input.contentConfig) };
  const response = await apiClient.put(`/admin/generated-templates/${encodeURIComponent(templateId)}/defaults`, payload);
  return GeneratedTemplateSchema.parse(apiSuccessDataOf(response.data));
}

export async function setAdminCafeTemplateVisibility(templateId: string, isVisible: boolean): Promise<GeneratedTemplate> {
  await updateTemplateVisibility(templateId, isVisible);
  return fetchAdminCafeTemplate(templateId);
}
