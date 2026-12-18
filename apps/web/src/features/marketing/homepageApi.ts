import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";
import { SelectableCafeTemplateIdSchema, GeneratedTemplateDesignConfigSchema, HomepageContentSchema, migrateHomepageContent, type CatalogTemplate, type GeneratedTemplate, type SelectableCafeTemplateId, type GeneratedTemplateDesignConfig, type HomepageContent, type HomepageWebsiteExample as SharedHomepageWebsiteExample } from "@habesha/contracts";
import { adaptGeneratedCafeTemplate } from "@/templates/catalog";
import { publicGalleryTemplates } from "@/templates/templatePreviewCatalog";
import { fetchPublicHomepageTemplateData } from "@/features/admin/templateVisibilityApi";
import { createGeneratedTemplatePreviewContent } from "@/templates/templatePreview";
import { hasPublicTemplatePreview } from "@/templates/rendererRegistry";

export type DemoTemplateId = SelectableCafeTemplateId;
export type HomepageDemoSettings = { templateId: DemoTemplateId; generatedTemplateId?: string; designConfig?: GeneratedTemplateDesignConfig };
export async function fetchDemoTemplate(signal?: AbortSignal) {
  const response = await fetch("/api/v1/public/homepage/demo-template", {headers:{Accept:"application/json"},cache:"no-cache",signal});
  if (!response.ok) throw new Error("Homepage demonstration settings could not be loaded.");
  const data = apiSuccessDataOf(await response.json()) as { templateId: DemoTemplateId; generatedTemplateId?: string; designConfig?: unknown };
  SelectableCafeTemplateIdSchema.parse(data.templateId);
  const designConfig = data.designConfig === undefined ? undefined : GeneratedTemplateDesignConfigSchema.parse(data.designConfig);
  return { templateId: data.templateId, ...(data.generatedTemplateId ? { generatedTemplateId: data.generatedTemplateId } : {}), ...(designConfig ? { designConfig } : {}) } satisfies HomepageDemoSettings;
}
export async function fetchAdminDemoTemplate() {
  const response = await apiClient.get("/admin/homepage/demo-template");
  return apiSuccessDataOf(response.data) as HomepageDemoSettings;
}
export async function saveAdminDemoTemplate(templateId: DemoTemplateId, reason: string) {
  const response = await apiClient.put("/admin/homepage/demo-template", {templateId, reason});
  return apiSuccessDataOf(response.data) as HomepageDemoSettings;
}
/**
 * Published homepage content, read through the contract migration: v1 content gets the v2 defaults for
 * sections an administrator never edited, and an unreadable section falls back to its default instead of
 * failing the page. Only a failed request throws.
 */
export async function fetchHomepageContent(signal?: AbortSignal): Promise<HomepageContent> {
  const response=await fetch("/api/v1/public/homepage/content",{headers:{Accept:"application/json"},cache:"no-cache",signal});
  if(!response.ok)throw new Error("Homepage content could not be loaded.");
  return migrateHomepageContent(apiSuccessDataOf(await response.json())).content;
}

/** Replace only the exact platform defaults that became inaccurate as the public catalog expanded. */
function normalizeLegacyHomepageCopy(content: HomepageContent): HomepageContent {
  const result: HomepageContent = {
    ...content,
    features: { ...content.features, items: content.features.items.map((item) => ({ ...item })) },
    steps: { ...content.steps, items: content.steps.items.map((item) => ({ ...item })) },
    faq: { ...content.faq, items: content.faq.items.map((item) => ({ ...item })) },
    examples: { ...content.examples },
  };
  if (result.features.items[2]?.description === "The caf\u00e9 website template is available now. Additional business templates are not available yet.") {
    result.features.items[2]!.description = "Choose from a growing collection of website designs for restaurants, caf\u00e9s and bakeries, personal brands, and more.";
  }
  if (result.steps.items[2]?.description === "Use the caf\u00e9 template editor to update content and design, then preview desktop and mobile layouts.") {
    result.steps.items[2]!.description = "Add your business content and preview your website on desktop and mobile before you publish.";
  }
  const whatIsHabeshaSites = result.faq.items.find((item) => item.id === "what-is-habesha-sites");
  if (whatIsHabeshaSites?.answer === "A platform for creating, editing, previewing, and publishing a business website. The caf\u00e9 template is the currently supported website design.") {
    whatIsHabeshaSites.answer = "A platform for creating, editing, previewing, and publishing a business website using designs from the public template collection.";
  }
  if (result.examples.heading === "Explore real business websites") result.examples.heading = "Some of our templates";
  return result;
}

/** Resolve the public hero selection through the same visibility and generated-template catalogs used elsewhere. */
export async function fetchPublicHomepageFeaturedTemplates(signal?: AbortSignal, { limit = 3 }: { limit?: number } = {}): Promise<{ templates: CatalogTemplate[]; publicTemplateCount: number }> {
  const publicData = await fetchPublicHomepageTemplateData(signal);
  const featuredAt = new Map([
    ...publicData.builtInTemplates.map((template) => [template.templateId, template.featuredAt] as const),
    ...publicData.generatedTemplates.map((template) => [template.templateId, template.featuredAt] as const),
  ]);
  const builtIns = publicGalleryTemplates.filter((template) => featuredAt.has(template.id) && hasPublicTemplatePreview(template.rendererKey));
  const generatedPreviews = publicData.generatedTemplates
    .filter(() => hasPublicTemplatePreview("cafe-legacy"))
    .map((template) => {
      const previewContent = createGeneratedTemplatePreviewContent(template.designConfig);
      previewContent.slug = `template-gallery-${template.templateId}`;
      return adaptGeneratedCafeTemplate({
        ...template,
        contentConfig: previewContent,
      } as GeneratedTemplate).template;
    });
  const templates = [...builtIns, ...generatedPreviews]
    .sort((left, right) => (Date.parse(featuredAt.get(right.id) ?? "") || 0) - (Date.parse(featuredAt.get(left.id) ?? "") || 0) || left.id.localeCompare(right.id))
    .slice(0, limit);
  return { templates, publicTemplateCount: publicData.publicTemplateCount };
}
export async function fetchAdminHomepageContent() {
  const response=await apiClient.get("/admin/homepage/content");
  return normalizeLegacyHomepageCopy(HomepageContentSchema.parse(apiSuccessDataOf(response.data)));
}

export type HomepageWebsiteExample=Omit<SharedHomepageWebsiteExample,"imageUrl"> & {previewMediaId:string;imageUrl:string;enabled:boolean;createdAt?:string;updatedAt?:string};
export async function fetchHomepageWebsiteExamples(publicOnly=false):Promise<HomepageWebsiteExample[]>{
  let body:unknown;
  if(publicOnly){const response=await fetch("/api/v1/public/homepage/examples",{headers:{Accept:"application/json"},cache:"no-cache"});if(!response.ok)throw new Error("Website examples could not be loaded.");body=await response.json();}
  else body=(await apiClient.get("/admin/homepage/examples")).data;
  return apiSuccessDataOf(body) as HomepageWebsiteExample[];
}
export async function uploadHomepageExampleImage(file:File){
  const response=await apiClient.post("/admin/homepage/examples/media",file,{headers:{"Content-Type":file.type||"application/octet-stream","X-Original-Filename":file.name},transformRequest:[(data)=>data]});
  return apiSuccessDataOf(response.data) as {id:string;imageUrl:string;mediaType:string};
}
export async function deleteUnusedHomepageExampleImage(id:string){await apiClient.delete(`/admin/homepage/examples/media/${id}`);}
export async function saveHomepageWebsiteExample(input:Omit<HomepageWebsiteExample,"id"|"imageUrl"|"createdAt"|"updatedAt">,id?:string){
  const payload={displayName:input.displayName,websiteUrl:input.websiteUrl,previewMediaId:input.previewMediaId,description:input.description,displayOrder:input.displayOrder,enabled:input.enabled};
  const response=id?await apiClient.put(`/admin/homepage/examples/${id}`,payload):await apiClient.post("/admin/homepage/examples",payload);
  return apiSuccessDataOf(response.data) as HomepageWebsiteExample;
}
export async function deleteHomepageWebsiteExample(id:string){await apiClient.delete(`/admin/homepage/examples/${id}`);}
