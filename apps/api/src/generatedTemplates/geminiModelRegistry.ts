import { ApiError } from "../errors/apiError.js";

export const DEFAULT_GENERATED_TEMPLATE_MODEL_ID = "gemini-3.8-flash" as const;

export const GENERATED_TEMPLATE_MODELS = [
  { id: "gemini-3.8-flash", name: "Best Quality", description: "Strong design reasoning with fast responses.", positioning: "Highest quality · Fast", access: "Free tier available", isDefault: true },
  { id: "gemini-3.6-flash", name: "Balanced", description: "A balanced mix of response speed and design quality.", positioning: "Balanced quality · Speed", access: "Free tier available", isDefault: false },
  { id: "gemini-3.5-flash-lite", name: "Lightweight", description: "Cost-efficient for routine design generation and edits.", positioning: "Good quality · Fast", access: "Free tier available", isDefault: false },
  { id: "gemini-3.1-flash-lite", name: "Fast Lightweight", description: "Fast, efficient responses for straightforward design changes.", positioning: "Lightweight quality · Fastest", access: "Free tier available", isDefault: false },
] as const;

export type GeneratedTemplateModelId = typeof GENERATED_TEMPLATE_MODELS[number]["id"];
export type GeneratedTemplateModelOption = typeof GENERATED_TEMPLATE_MODELS[number];

export function isGeneratedTemplateModelId(value: unknown): value is GeneratedTemplateModelId {
  return typeof value === "string" && GENERATED_TEMPLATE_MODELS.some((model) => model.id === value);
}

export function getDefaultGeneratedTemplateModelId(configuredOverride?: unknown): GeneratedTemplateModelId {
  return isGeneratedTemplateModelId(configuredOverride) ? configuredOverride : DEFAULT_GENERATED_TEMPLATE_MODEL_ID;
}

export function resolveGeneratedTemplateModel(value?: unknown): GeneratedTemplateModelId {
  if (value === undefined) return DEFAULT_GENERATED_TEMPLATE_MODEL_ID;
  if (isGeneratedTemplateModelId(value)) return value;
  throw new ApiError(400, "GEMINI_MODEL_UNSUPPORTED", "Choose a supported template generation model.");
}
