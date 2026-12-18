import { z } from "zod";
import { CafeWebsiteContentV3Schema } from "./cafeTemplate.js";
import { GeneratedTemplateIdSchema } from "./generatedTemplate.js";
import { PersonalWebsiteContentV1Schema, PlatformBuiltInTemplateIdSchema, SelectableBuiltInTemplateIdSchema, SharedWebsiteContentV1Schema } from "./templateCatalog.js";

export const TemplateDefaultSchema = z.object({
  templateId: z.union([PlatformBuiltInTemplateIdSchema, GeneratedTemplateIdSchema]),
  content: z.union([CafeWebsiteContentV3Schema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema]),
  revision: z.number().int().positive(),
  updatedAt: z.iso.datetime(),
}).strict().superRefine((entry, context) => {
  const restaurant = entry.templateId === "restaurant-heritage" || entry.templateId === "restaurant-modern";
  const personal = entry.templateId === "personal-portfolio" || entry.templateId === "personal-brand";
  const contentFamily = "schema" in entry.content ? entry.content.schema.family : undefined;
  const shared = contentFamily !== undefined;
  const personalContent = contentFamily === "personal";
  if ((restaurant && (!shared || personalContent)) || (personal && !personalContent) || (!restaurant && !personal && shared)) context.addIssue({ code: "custom", path: ["content"], message: "Template defaults must match the template's content family." });
});
export type TemplateDefault = z.infer<typeof TemplateDefaultSchema>;

export const TemplateDefaultsListSchema = z.object({ templates: z.array(TemplateDefaultSchema).length(SelectableBuiltInTemplateIdSchema.options.length) }).strict();

export const TemplateDefaultUpdateSchema = z.object({
  expectedRevision: z.number().int().positive(),
  content: z.union([CafeWebsiteContentV3Schema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema]),
}).strict();
export type TemplateDefaultUpdate = z.infer<typeof TemplateDefaultUpdateSchema>;

export const TemplateDefaultMediaSchema = z.object({
  id: z.uuid(),
  templateId: z.union([PlatformBuiltInTemplateIdSchema, GeneratedTemplateIdSchema]),
  imageUrl: z.string().regex(/^\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().positive(),
  originalFilename: z.string().nullable(),
  createdAt: z.iso.datetime(),
}).strict();
export type TemplateDefaultMedia = z.infer<typeof TemplateDefaultMediaSchema>;

export const TemplateDefaultMediaDeleteSchema = z.object({ deletedId: z.uuid() }).strict();
