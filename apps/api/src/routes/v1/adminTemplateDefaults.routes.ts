import express, { Router } from "express";
import { PlatformBuiltInTemplateIdSchema, TemplateDefaultMediaSchema, TemplateDefaultSchema, TemplateDefaultsListSchema, TemplateDefaultUpdateSchema, makeApiSuccessResponse } from "@habesha/contracts";
import { z } from "zod";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { MAX_MEDIA_FILE_BYTES } from "../../media/imageValidation.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { deleteTemplateDefaultMedia, getTemplateDefaults, listTemplateDefaults, readAdminTemplateMedia, updateTemplateDefaults, uploadTemplateDefaultMedia } from "../../settings/templateDefaults.js";
import { requestedWidth, sendImage } from "../../media/publicImages.js";
import { ApiError } from "../../errors/apiError.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const paramsSchema = z.object({ templateId: PlatformBuiltInTemplateIdSchema }).strict();
const mediaParamsSchema = paramsSchema.extend({ assetId: z.uuid() }).strict();

export function createAdminTemplateDefaultsRouter(getPool: GetPool, storage: MediaStorage) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));

  router.get("/", async (_request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(TemplateDefaultsListSchema.parse({ templates: await listTemplateDefaults(getPool) }))); }
    catch (error) { next(error); }
  });

  router.get("/:templateId", validateRequest({ params: paramsSchema }), async (_request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof paramsSchema>;
      response.status(200).json(makeApiSuccessResponse(TemplateDefaultSchema.parse(await getTemplateDefaults(templateId, getPool))));
    } catch (error) { next(error); }
  });

  router.get("/:templateId/media/:assetId", validateRequest({ params: mediaParamsSchema }), async (request, response, next) => {
    try {
      const { templateId, assetId } = response.locals.validated?.params as { templateId: string; assetId: string };
      const image = await readAdminTemplateMedia(templateId, assetId, storage, getPool);
      sendImage(response, storage, image, { cacheControl: "private, no-store", width: requestedWidth(request.query.w) });
    } catch (error) { next(error); }
  });

  router.put("/:templateId", requireSessionCsrf, validateRequest({ params: paramsSchema, body: TemplateDefaultUpdateSchema }), async (request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof paramsSchema>;
      const body = response.locals.validated?.body as z.infer<typeof TemplateDefaultUpdateSchema>;
      const saved = await updateTemplateDefaults(templateId, body.expectedRevision, body.content, request.authenticatedUser!.id, getPool);
      response.status(200).json(makeApiSuccessResponse(TemplateDefaultSchema.parse(saved), "Template defaults saved."));
    } catch (error) { next(error); }
  });

  router.post("/:templateId/media", requireSessionCsrf, validateRequest({ params: paramsSchema }), express.raw({ type: () => true, limit: MAX_MEDIA_FILE_BYTES }), async (request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof paramsSchema>;
      const mediaType = request.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (!mediaType || !["application/octet-stream", "image/jpeg", "image/png", "image/webp"].includes(mediaType)) throw new ApiError(415, "UNSUPPORTED_IMAGE", "Upload a JPEG, PNG or WebP image as a binary request body.");
      if (!Buffer.isBuffer(request.body)) throw new ApiError(400, "INVALID_IMAGE_BODY", "The image upload body is invalid.");
      const filename = request.get("x-original-filename")?.split(/[\\/]/u).at(-1)?.replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, 255) || undefined;
      const uploaded = await uploadTemplateDefaultMedia(templateId, request.authenticatedUser!.id, request.body, storage, getPool, filename);
      response.status(201).json(makeApiSuccessResponse(TemplateDefaultMediaSchema.parse(uploaded), "Template image uploaded."));
    } catch (error) { next(error); }
  });

  router.delete("/:templateId/media/:assetId", requireSessionCsrf, validateRequest({ params: mediaParamsSchema }), async (_request, response, next) => {
    try {
      const { templateId, assetId } = response.locals.validated?.params as z.infer<typeof mediaParamsSchema>;
      await deleteTemplateDefaultMedia(templateId, assetId, storage, getPool);
      response.status(200).json(makeApiSuccessResponse({ deletedId: assetId }, "Unused template image deleted."));
    } catch (error) { next(error); }
  });

  return router;
}
