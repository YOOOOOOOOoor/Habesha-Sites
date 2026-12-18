import { Router } from "express";
import { GeneratedTemplateIdSchema, PublicGeneratedTemplateCollectionSchema, PublicGeneratedTemplatePreviewCollectionSchema, PublicGeneratedTemplatePreviewSchema, makeApiSuccessResponse } from "@habesha/contracts";
import { z } from "zod";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { getPublicGeneratedTemplatePreview, listGeneratedTemplates, listPublicGeneratedTemplatePreviews, readPublicGeneratedTemplatePreviewMedia } from "../../generatedTemplates/databaseGeneratedTemplateService.js";
import { requestedWidth, sendImage } from "../../media/publicImages.js";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { ApiError } from "../../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

/** Public café designs available at the time a new website is created. */
export function createPublicGeneratedTemplatesRouter(getPool: GetPool, mediaStorage: MediaStorage) {
  const router = Router();
  router.get("/previews", async (_request, response, next) => {
    try {
      const safe = PublicGeneratedTemplatePreviewCollectionSchema.parse({ templates: await listPublicGeneratedTemplatePreviews(getPool) });
      response.set("Cache-Control", "public, no-store").status(200).json(makeApiSuccessResponse(safe));
    } catch (error) { next(error); }
  });
  router.get("/previews/:templateId/media/:assetId", async (request, response, next) => {
    const templateId = GeneratedTemplateIdSchema.safeParse(request.params.templateId);
    const assetId = z.uuid().safeParse(request.params.assetId);
    if (!templateId.success || !assetId.success) {
      next(new ApiError(404, "TEMPLATE_MEDIA_NOT_FOUND", "The requested image was not found."));
      return;
    }
    try {
      const image = await readPublicGeneratedTemplatePreviewMedia(templateId.data, assetId.data, mediaStorage, getPool);
      sendImage(response, mediaStorage, image, { cacheControl: "public, no-store", width: requestedWidth(request.query.w) });
    } catch (error) { next(error); }
  });
  router.get("/previews/:templateId", async (request, response, next) => {
    const templateId = GeneratedTemplateIdSchema.safeParse(request.params.templateId);
    if (!templateId.success) {
      next(new ApiError(404, "GENERATED_TEMPLATE_PREVIEW_NOT_FOUND", "The requested template preview was not found."));
      return;
    }
    try {
      const safe = PublicGeneratedTemplatePreviewSchema.parse(await getPublicGeneratedTemplatePreview(templateId.data, getPool));
      response.set("Cache-Control", "public, no-store").status(200).json(makeApiSuccessResponse(safe));
    } catch (error) { next(error); }
  });
  router.get("/", async (_request, response, next) => {
    try {
      const result = await listGeneratedTemplates({ limit: 100, offset: 0 }, getPool);
      const templates = result.templates.filter((template) => template.isVisible && template.status !== "archived").map(({ generationMetadata: _metadata, ...template }) => template);
      const safe = PublicGeneratedTemplateCollectionSchema.parse({ templates });
      response.set("Cache-Control", "public, no-store").status(200).json(makeApiSuccessResponse(safe));
    } catch (error) { next(error); }
  });
  return router;
}
