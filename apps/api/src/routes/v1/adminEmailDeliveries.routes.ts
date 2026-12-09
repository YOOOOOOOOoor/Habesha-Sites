import { Router } from "express";
import {
  AdminEmailDeliveryActionResponseSchema,
  AdminEmailDeliveryDetailSchema,
  AdminEmailDeliveryListQuerySchema,
  AdminEmailDeliveryListResponseSchema,
  AdminEmailDeliveryReconciliationInputSchema,
  AdminEmailDeliveryResendInputSchema,
} from "@habesha/contracts";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { getAdminEmailDelivery, listAdminEmailDeliveries, reconcileAdminEmailDelivery, requestAdminEmailDeliveryResend } from "../../customers/adminEmailDeliveryService.js";
import { makeApiSuccessResponse } from "@habesha/contracts";
import { validateRequest } from "../../middleware/validateRequest.js";
import { z } from "zod";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

export function createAdminEmailDeliveriesRouter(getPool: GetPool) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));

  router.get("/", validateRequest({ query: AdminEmailDeliveryListQuerySchema }), async (_request, response, next) => {
    try {
      const query = response.locals.validated?.query as z.infer<typeof AdminEmailDeliveryListQuerySchema>;
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(AdminEmailDeliveryListResponseSchema.parse(await listAdminEmailDeliveries(query, getPool))));
    } catch (error) { next(error); }
  });

  router.get("/:deliveryId", validateRequest({ params: z.object({ deliveryId: z.uuid() }) }), async (request, response, next) => {
    try {
      const { deliveryId } = response.locals.validated?.params as { deliveryId: string };
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(AdminEmailDeliveryDetailSchema.parse(await getAdminEmailDelivery(deliveryId, getPool))));
    } catch (error) { next(error); }
  });

  router.post("/:deliveryId/reconciliation", requireSessionCsrf, validateRequest({ params: z.object({ deliveryId: z.uuid() }), body: AdminEmailDeliveryReconciliationInputSchema }), async (request, response, next) => {
    try {
      const { deliveryId } = response.locals.validated?.params as { deliveryId: string };
      const body = response.locals.validated?.body as z.infer<typeof AdminEmailDeliveryReconciliationInputSchema>;
      const result = await reconcileAdminEmailDelivery({ deliveryId, adminUserId: request.authenticatedUser!.id, ...body }, getPool);
      response.status(200).json(makeApiSuccessResponse(AdminEmailDeliveryActionResponseSchema.parse(result)));
    } catch (error) { next(error); }
  });

  router.post("/:deliveryId/resend", requireSessionCsrf, validateRequest({ params: z.object({ deliveryId: z.uuid() }), body: AdminEmailDeliveryResendInputSchema }), async (request, response, next) => {
    try {
      const { deliveryId } = response.locals.validated?.params as { deliveryId: string };
      const body = response.locals.validated?.body as z.infer<typeof AdminEmailDeliveryResendInputSchema>;
      const result = await requestAdminEmailDeliveryResend({ deliveryId, adminUserId: request.authenticatedUser!.id, reason: body.reason, acknowledgeDuplicateRisk: body.acknowledgeDuplicateRisk }, getPool);
      response.status(201).json(makeApiSuccessResponse(AdminEmailDeliveryActionResponseSchema.parse(result), "A separately tracked resend was queued."));
    } catch (error) { next(error); }
  });

  return router;
}
