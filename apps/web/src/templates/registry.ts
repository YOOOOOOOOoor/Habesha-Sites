import type { ComponentType, ReactNode } from "react";
import { CafeWebsiteAnyContentSchema, getWebsiteTemplate, parseWebsiteTemplateContent, type CafeWebsiteAnyContent, type GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { CafeWebsiteTemplate } from "./cafe/CafeWebsiteTemplate";

export { listCafePresentationTemplates } from "./cafePresentationCatalog";
export type { CafePresentationTemplateDefinition } from "./cafePresentationCatalog";

export interface WebsiteTemplateDefinition {
  id: string;
  version: string;
  name: string;
  description: string;
  schema: typeof CafeWebsiteAnyContentSchema;
  renderer: ComponentType<{ content: CafeWebsiteAnyContent; mediaBasePath?: string; routePath?: string; onNavigate?: (path: string) => void; viewportWidth?: number; previewWindow?: Window; publicReviews?: ReactNode; fetchRatings?: boolean; platformBrandingEnabled?: boolean; generatedDesignConfig?: GeneratedTemplateDesignConfig }>;
}

const registeredTemplates: WebsiteTemplateDefinition[] = ["1", "2", "3"].map((version) => {
  const definition = getWebsiteTemplate("cafe", version);
  if (!definition) throw new Error(`The cafe content contract version ${version} is not registered.`);
  return { ...definition, schema: CafeWebsiteAnyContentSchema, renderer: CafeWebsiteTemplate };
});

export function listTemplates(): ReadonlyArray<Pick<WebsiteTemplateDefinition, "id" | "version" | "name" | "description">> {
  return registeredTemplates.map(({ id, version, name, description }) => ({ id, version, name, description }));
}

export function getTemplate(id: string, version: string): WebsiteTemplateDefinition | undefined {
  return registeredTemplates.find((template) => template.id === id && template.version === version);
}

export function parseTemplateContent(value: unknown): { template: WebsiteTemplateDefinition; content: CafeWebsiteAnyContent } {
  if (!value || typeof value !== "object") throw new Error("Website template content must be an object.");
  const candidate = value as { templateId?: unknown; templateVersion?: unknown };
  if (typeof candidate.templateId !== "string" || typeof candidate.templateVersion !== "string") {
    throw new Error("Website template identity and version are required.");
  }
  // Public API responses may add runtime-only presentation values that are not
  // part of the immutable customer content snapshot. Keep those out of the
  // strict persisted template schema while leaving them on the original data
  // for the page renderer to consume separately.
  const { platformBrandingEnabled: _platformBrandingEnabled, generatedDesignConfig: _generatedDesignConfig, catalogTemplateId: _catalogTemplateId, ...templateContent } = value as Record<string, unknown>;
  const parsed = parseWebsiteTemplateContent(templateContent);
  if (!parsed) throw new Error("Website template identity and version are required.");
  const template = getTemplate(candidate.templateId, candidate.templateVersion);
  if (!template) throw new Error("The requested website template version is not supported.");
  return { template, content: CafeWebsiteAnyContentSchema.parse(parsed.content) };
}
