import { Router } from "express";
import { z } from "zod";
import { PublicationApprovalSettingSchema, PublicationApprovalSettingUpdateSchema, makeApiSuccessResponse } from "@habesha/contracts";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { getPublicationApprovalSetting, setPublicationApprovalSetting } from "../../settings/platformSettings.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

export function createAdminSettingsRouter(getPool: GetPool) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));
  router.get("/publication-approval", async (_request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(PublicationApprovalSettingSchema.parse(await getPublicationApprovalSetting(getPool)))); }
    catch (error) { next(error); }
  });
  router.put("/publication-approval", requireSessionCsrf, validateRequest({ body: PublicationApprovalSettingUpdateSchema }), async (request, response, next) => {
    try {
      const body = response.locals.validated?.body as z.infer<typeof PublicationApprovalSettingUpdateSchema>;
      response.status(200).json(makeApiSuccessResponse(PublicationApprovalSettingSchema.parse(await setPublicationApprovalSetting(body.approvalRequired, request.authenticatedUser!.id, body.reason, getPool)), "Publication approval setting updated."));
    } catch (error) { next(error); }
  });
  return router;
}
