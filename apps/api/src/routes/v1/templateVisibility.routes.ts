import { Router } from "express";
import { GeneratedTemplateIdSchema, PublicGeneratedTemplateCollectionSchema, SelectableBuiltInTemplateIdSchema, makeApiSuccessResponse } from "@habesha/contracts";
import { z } from "zod";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { getPublicBuiltInTemplateState, listPublicVisibleBuiltInTemplateIds, listTemplateVisibility, setTemplateFeatured, setTemplateVisibility } from "../../settings/templateVisibility.js";
import { listPublicFeaturedGeneratedTemplates } from "../../generatedTemplates/databaseGeneratedTemplateService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const paramsSchema = z.object({ templateId: z.union([SelectableBuiltInTemplateIdSchema, GeneratedTemplateIdSchema]) }).strict();
const bodySchema = z.object({ isVisible: z.boolean() }).strict();
const featuredBodySchema = z.object({ isFeatured: z.boolean() }).strict();

export function createPublicTemplateVisibilityRouter(getPool: GetPool) {
  const router = Router();
  router.get("/", async (_request, response, next) => {
    try {
      const ids = await listPublicVisibleBuiltInTemplateIds(getPool);
      response.set("Cache-Control", "public, no-store").status(200).json(makeApiSuccessResponse({ templates: ids.map((templateId) => ({ templateId, isVisible: true as const })) }));
    }
    catch (error) { next(error); }
  });
  router.get("/featured", async (_request, response, next) => {
    try {
      const [builtIns, generated] = await Promise.all([getPublicBuiltInTemplateState(getPool), listPublicFeaturedGeneratedTemplates(getPool)]);
      const generatedTemplates = PublicGeneratedTemplateCollectionSchema.parse({ templates: generated.templates.map(({ featuredAt: _featuredAt, ...template }) => template) }).templates;
      response.set("Cache-Control", "public, no-store").status(200).json(makeApiSuccessResponse({
        builtInTemplates: builtIns.featuredTemplates,
        generatedTemplates: generated.templates.map((template, index) => ({ ...generatedTemplates[index]!, featuredAt: template.featuredAt })),
        publicTemplateCount: builtIns.count + generated.publicCount,
      }));
    } catch (error) { next(error); }
  });
  return router;
}

export function createAdminTemplateVisibilityRouter(getPool: GetPool) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));
  router.get("/", async (_request, response, next) => {
    try { response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse({ templates: await listTemplateVisibility(getPool) })); }
    catch (error) { next(error); }
  });
  router.patch("/:templateId", requireSessionCsrf, validateRequest({ params: paramsSchema, body: bodySchema }), async (request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof paramsSchema>;
      const { isVisible } = response.locals.validated?.body as z.infer<typeof bodySchema>;
      const state = await setTemplateVisibility(templateId, isVisible, request.authenticatedUser!.id, getPool);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(state, isVisible ? "Template shown." : "Template hidden."));
    } catch (error) { next(error); }
  });
  router.patch("/:templateId/featured", requireSessionCsrf, validateRequest({ params: paramsSchema, body: featuredBodySchema }), async (request, response, next) => {
    try {
      const { templateId } = response.locals.validated?.params as z.infer<typeof paramsSchema>;
      const { isFeatured } = response.locals.validated?.body as z.infer<typeof featuredBodySchema>;
      const state = await setTemplateFeatured(templateId, isFeatured, request.authenticatedUser!.id, getPool);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(state, isFeatured ? "Template featured." : "Template removed from Featured."));
    } catch (error) { next(error); }
  });
  return router;
}
