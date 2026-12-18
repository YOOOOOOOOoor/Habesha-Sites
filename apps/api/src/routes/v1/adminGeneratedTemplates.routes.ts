import express, { Router } from "express";
import { CafeWebsiteContentV3Schema, GeneratedTemplateDesignConfigSchema, GeneratedTemplateDesignControlsSchema, GeneratedTemplateIdSchema, GeneratedTemplateListSchema, GeneratedTemplateSchema, TemplateDefaultMediaSchema, makeApiSuccessResponse } from "@habesha/contracts";
import { z } from "zod";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { ApiError } from "../../errors/apiError.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { createGeneratedTemplateService, type GeneratedTemplateService, type GeneratedTemplateUsageRecorder } from "../../generatedTemplates/generatedTemplateService.js";
import { GENERATED_TEMPLATE_MODELS, getDefaultGeneratedTemplateModelId, resolveGeneratedTemplateModel } from "../../generatedTemplates/geminiModelRegistry.js";
import { getGeneratedTemplate, listGeneratedTemplates, saveGeneratedTemplate, updateGeneratedTemplateDesignConfig } from "../../generatedTemplates/databaseGeneratedTemplateService.js";
import { setTemplateVisibility } from "../../settings/templateVisibility.js";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { MAX_MEDIA_FILE_BYTES } from "../../media/imageValidation.js";
import { deleteGeneratedTemplateMedia, uploadGeneratedTemplateMedia, updateGeneratedTemplateDefaults } from "../../generatedTemplates/databaseGeneratedTemplateService.js";
import { readAdminTemplateMedia } from "../../settings/templateDefaults.js";
import { requestedWidth, sendImage } from "../../media/publicImages.js";
import { getGoogleProviderQuota } from "../../generatedTemplates/googleProviderQuota.js";
import { getGeneratedTemplateModelUsage, recordGeneratedTemplateOperation, recordGeneratedTemplateProviderCall } from "../../generatedTemplates/databaseGeneratedTemplateUsage.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const generationBodySchema = z.object({ prompt: z.string().trim().min(5).max(3000), model: z.string().optional(), designControls: GeneratedTemplateDesignControlsSchema.optional() }).strict();
const refinementBodySchema = z.object({ currentConfig: GeneratedTemplateDesignConfigSchema, prompt: z.string().trim().min(3).max(1500), model: z.string().optional(), designControls: GeneratedTemplateDesignControlsSchema.optional() }).strict();
const templateParamsSchema = z.object({ templateId: GeneratedTemplateIdSchema }).strict();
const designConfigBodySchema = z.object({ designConfig: GeneratedTemplateDesignConfigSchema }).strict();
const defaultsBodySchema = z.object({ expectedRevision: z.number().int().positive(), designConfig: GeneratedTemplateDesignConfigSchema, contentConfig: CafeWebsiteContentV3Schema }).strict();
const visibilityBodySchema = z.object({ isVisible: z.boolean() }).strict();
const templateListQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).max(100000).default(0) }).strict();
export const GENERATED_TEMPLATE_RATE_LIMIT = 5;
export const GENERATED_TEMPLATE_RATE_WINDOW_MS = 15 * 60_000;

export function createGeneratedTemplateRateLimiter(options: { now?: () => number; limit?: number; windowMs?: number } = {}) {
  const now = options.now ?? Date.now;
  const limit = options.limit ?? GENERATED_TEMPLATE_RATE_LIMIT;
  const windowMs = options.windowMs ?? GENERATED_TEMPLATE_RATE_WINDOW_MS;
  const attempts = new Map<string, number[]>();
  return (adminId: string) => {
    const timestamp = now();
    const recent = (attempts.get(adminId) ?? []).filter((attempt) => timestamp - attempt < windowMs);
    if (recent.length >= limit) {
      attempts.set(adminId, recent);
      throw new ApiError(429, "TEMPLATE_GENERATION_RATE_LIMITED", "Too many template generation requests. Please wait before trying again.");
    }
    recent.push(timestamp);
    attempts.set(adminId, recent);
    if (attempts.size > 1000) for (const [key, values] of attempts) if (!values.some((attempt) => timestamp - attempt < windowMs)) attempts.delete(key);
  };
}

export function createAdminGeneratedTemplatesRouter(getPool: GetPool, service: GeneratedTemplateService = createGeneratedTemplateService(), storage?: MediaStorage) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));
  const reserve = createGeneratedTemplateRateLimiter();
  let usageRecordingFailureObserved = false;
  const usageRecorder: GeneratedTemplateUsageRecorder = {
    async recordOperation(record) {
      try { await recordGeneratedTemplateOperation(record, getPool); }
      catch (error) { usageRecordingFailureObserved = true; throw error; }
    },
    async recordProviderCall(record) {
      try { await recordGeneratedTemplateProviderCall(record, getPool); }
      catch (error) { usageRecordingFailureObserved = true; throw error; }
    },
  };

  router.get("/models", (_request, response) => {
    const defaultModelId = getDefaultGeneratedTemplateModelId();
    response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse({ models: GENERATED_TEMPLATE_MODELS.map((model) => ({ ...model, isDefault: model.id === defaultModelId })), defaultModelId }));
  });

  router.get("/usage", async (_request, response, next) => {
    try {
      const [usage, providerQuota] = await Promise.all([getGeneratedTemplateModelUsage(getPool, usageRecordingFailureObserved), getGoogleProviderQuota()]);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse({ ...usage, providerQuota }));
    } catch (error) { next(error); }
  });

  router.post("/save", requireSessionCsrf, validateRequest({ body: GeneratedTemplateSchema }), async (request, response, next) => {
    try {
      const template = response.locals.validated?.body as z.infer<typeof GeneratedTemplateSchema>;
      const saved = GeneratedTemplateSchema.parse(await saveGeneratedTemplate(template, request.authenticatedUser!.id, getPool));
      response.set("Cache-Control", "private, no-store").status(201).json(makeApiSuccessResponse(saved, "Template saved as a draft."));
    } catch (error) { next(error); }
  });

  router.get("/", validateRequest({ query: templateListQuerySchema }), async (_request, response, next) => {
    try {
      const query = response.locals.validated?.query as z.infer<typeof templateListQuerySchema>;
      const result = await listGeneratedTemplates(query, getPool);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(GeneratedTemplateListSchema.parse(result)));
    } catch (error) { next(error); }
  });

  router.get("/:templateId", validateRequest({ params: templateParamsSchema }), async (_request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof templateParamsSchema>;
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(GeneratedTemplateSchema.parse(await getGeneratedTemplate(templateId, getPool))));
    } catch (error) { next(error); }
  });

  router.get("/:templateId/media/:assetId", validateRequest({ params: templateParamsSchema.extend({ assetId: z.uuid() }) }), async (request, response, next) => {
    try {
      if (!storage) throw new ApiError(503, "TEMPLATE_MEDIA_UNAVAILABLE", "Template image storage is unavailable.");
      const { templateId, assetId } = response.locals.validated?.params as { templateId: string; assetId: string };
      const image = await readAdminTemplateMedia(templateId, assetId, storage, getPool);
      sendImage(response, storage, image, { cacheControl: "private, no-store", width: requestedWidth(request.query.w) });
    } catch (error) { next(error); }
  });

  router.put("/:templateId/design-config", requireSessionCsrf, validateRequest({ params: templateParamsSchema, body: designConfigBodySchema }), async (request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof templateParamsSchema>;
      const { designConfig } = response.locals.validated?.body as z.infer<typeof designConfigBodySchema>;
      const saved = await updateGeneratedTemplateDesignConfig(templateId, designConfig, getPool);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(GeneratedTemplateSchema.parse(saved), "Generated template defaults saved."));
    } catch (error) { next(error); }
  });

  router.put("/:templateId/defaults", requireSessionCsrf, validateRequest({ params: templateParamsSchema, body: defaultsBodySchema }), async (request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof templateParamsSchema>;
      const body = response.locals.validated?.body as z.infer<typeof defaultsBodySchema>;
      const saved = await updateGeneratedTemplateDefaults(templateId, body.expectedRevision, body.designConfig, body.contentConfig, getPool);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(GeneratedTemplateSchema.parse(saved), "Generated template defaults saved."));
    } catch (error) { next(error); }
  });

  router.post("/:templateId/media", requireSessionCsrf, validateRequest({ params: templateParamsSchema }), express.raw({ type: () => true, limit: MAX_MEDIA_FILE_BYTES }), async (request, response, next) => {
    try {
      if (!storage) throw new ApiError(503, "TEMPLATE_MEDIA_UNAVAILABLE", "Template image storage is unavailable.");
      const { templateId } = response.locals.validated?.params as z.infer<typeof templateParamsSchema>;
      const mediaType = request.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (!mediaType || !["application/octet-stream", "image/jpeg", "image/png", "image/webp"].includes(mediaType)) throw new ApiError(415, "UNSUPPORTED_IMAGE", "Upload a JPEG, PNG or WebP image as a binary request body.");
      if (!Buffer.isBuffer(request.body)) throw new ApiError(400, "INVALID_IMAGE_BODY", "The image upload body is invalid.");
      const filename = request.get("x-original-filename")?.split(/[\\/]/u).at(-1)?.replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, 255) || undefined;
      const uploaded = await uploadGeneratedTemplateMedia(templateId, request.authenticatedUser!.id, request.body, storage, getPool, filename);
      response.status(201).json(makeApiSuccessResponse(TemplateDefaultMediaSchema.parse(uploaded), "Template image uploaded."));
    } catch (error) { next(error); }
  });

  router.delete("/:templateId/media/:assetId", requireSessionCsrf, validateRequest({ params: templateParamsSchema.extend({ assetId: z.uuid() }) }), async (_request, response, next) => {
    try {
      if (!storage) throw new ApiError(503, "TEMPLATE_MEDIA_UNAVAILABLE", "Template image storage is unavailable.");
      const { templateId, assetId } = response.locals.validated?.params as { templateId: string; assetId: string };
      await deleteGeneratedTemplateMedia(templateId, assetId, storage, getPool);
      response.status(200).json(makeApiSuccessResponse({ deletedId: assetId }, "Unused template image deleted."));
    } catch (error) { next(error); }
  });

  router.patch("/:templateId/visibility", requireSessionCsrf, validateRequest({ params: templateParamsSchema, body: visibilityBodySchema }), async (request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof templateParamsSchema>;
      const { isVisible } = response.locals.validated?.body as z.infer<typeof visibilityBodySchema>;
      const visibility = await setTemplateVisibility(templateId, isVisible, request.authenticatedUser!.id, getPool);
      const saved = await getGeneratedTemplate(templateId, getPool);
      if (saved.isVisible !== visibility.isVisible) throw new ApiError(500, "TEMPLATE_VISIBILITY_MISMATCH", "Template visibility could not be confirmed.");
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(GeneratedTemplateSchema.parse(saved), isVisible ? "Generated template shown." : "Generated template hidden."));
    } catch (error) { next(error); }
  });

  router.post("/generate", requireSessionCsrf, validateRequest({ body: generationBodySchema }), async (request, response, next) => {
    try {
      const { prompt, model, designControls } = response.locals.validated?.body as z.infer<typeof generationBodySchema>;
      if (model !== undefined) resolveGeneratedTemplateModel(model);
      reserve(request.authenticatedUser!.id);
      const draft = GeneratedTemplateSchema.parse(await service.createDraft(prompt, model, designControls, usageRecorder));
      response.set("Cache-Control", "private, no-store").status(201).json(makeApiSuccessResponse(draft, "Temporary template draft generated."));
    } catch (error) { next(error); }
  });

  router.post("/refine", requireSessionCsrf, validateRequest({ body: refinementBodySchema }), async (request, response, next) => {
    try {
      const { currentConfig, prompt, model, designControls } = response.locals.validated?.body as z.infer<typeof refinementBodySchema>;
      if (model !== undefined) resolveGeneratedTemplateModel(model);
      reserve(request.authenticatedUser!.id);
      const result = await service.refineDesign(currentConfig, prompt, model, designControls, usageRecorder);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse({ designConfig: GeneratedTemplateDesignConfigSchema.parse(result.designConfig), generationMetadata: result.generationMetadata }, "Temporary template draft refined."));
    } catch (error) { next(error); }
  });
  return router;
}
