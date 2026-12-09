import { z } from "zod";
import { CafeWebsiteContentSchema, CafeWebsiteContentV2Schema, CafeWebsiteContentV3Schema, createInitialCafeSampleContent, createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "./cafeTemplate.js";

export interface WebsiteTemplateContentBase {
  templateId: string;
  templateVersion: string;
  slug: string;
  businessName: string;
  description: string;
  seo: { title: string; description: string; canonicalUrl?: string; openGraphImageUrl?: string };
}

export interface WebsiteTemplateDefinition<TContent extends WebsiteTemplateContentBase = WebsiteTemplateContentBase> {
  id: string;
  version: string;
  name: string;
  description: string;
  schema: z.ZodType<TContent>;
  createInitial(input: { slug: string; businessName: string; description: string }): TContent;
}

const templateDefinitions: WebsiteTemplateDefinition[] = [{
  id: "cafe",
  version: "1",
  name: "Restaurant & Café",
  description: "A warm, editorial website for an independent cafe or restaurant.",
  schema: CafeWebsiteContentSchema,
  createInitial: createInitialCafeWebsiteContent,
}, {
  id: "cafe",
  version: "2",
  name: "Restaurant & Café",
  description: "A visual café builder with flexible sections and customizable presentation.",
  schema: CafeWebsiteContentV2Schema,
  createInitial: (input) => upgradeCafeWebsiteContent(createInitialCafeWebsiteContent(input)),
}, {
  id: "cafe",
  version: "3",
  name: "Restaurant & Café",
  description: "A multi-page café website with an integrated product catalog.",
  schema: CafeWebsiteContentV3Schema,
  createInitial: (input) => {
    const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeSampleContent(input)));
    content.presentation.sections = content.presentation.sections.map((section) => section.type === "contact" ? { ...section, title: "Visit & Hours" } : section);
    content.productCatalog.showFeaturedOnHome = true;
    return content;
  },
}];

export const DEFAULT_WEBSITE_TEMPLATE = { id: "cafe", version: "3" } as const;

export function listWebsiteTemplates(): ReadonlyArray<Pick<WebsiteTemplateDefinition, "id" | "version" | "name" | "description">> {
  return templateDefinitions.map(({ id, version, name, description }) => ({ id, version, name, description }));
}

export function getWebsiteTemplate(id: string, version: string): WebsiteTemplateDefinition | undefined {
  return templateDefinitions.find((template) => template.id === id && template.version === version);
}

export function parseWebsiteTemplateContent(value: unknown): { template: WebsiteTemplateDefinition; content: WebsiteTemplateContentBase } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as { templateId?: unknown; templateVersion?: unknown };
  if (typeof candidate.templateId !== "string" || typeof candidate.templateVersion !== "string") return undefined;
  const template = getWebsiteTemplate(candidate.templateId, candidate.templateVersion);
  if (!template) throw new Error("The requested website template version is not supported.");
  return { template, content: template.schema.parse(value) };
}

export function createInitialWebsiteTemplateContent(id: string, version: string, input: { slug: string; businessName: string; description: string }): { template: WebsiteTemplateDefinition; content: WebsiteTemplateContentBase } {
  const template = getWebsiteTemplate(id, version);
  if (!template) throw new Error("The requested website template version is not supported.");
  const content = template.createInitial(input);
  return { template, content };
}
