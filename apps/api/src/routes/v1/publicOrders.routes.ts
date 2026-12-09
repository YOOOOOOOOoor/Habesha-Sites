import { Router } from "express";
import { z } from "zod";
import { makeApiSuccessResponse, StoreOrderCreateInputSchema } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { enforceEngagementRateLimit } from "../../customers/engagementService.js";
import { createStoreOrder } from "../../orders/orderService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const paramsSchema = z.object({ slug: z.string().trim().min(1).max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u) }).strict();

export function createPublicOrdersRouter(getPool: GetPool) {
  const router = Router();
  router.post("/:slug", validateRequest({ params: paramsSchema, body: StoreOrderCreateInputSchema }), async (request, response, next) => {
    try {
      const { slug } = response.locals.validated?.params as { slug: string };
      const input = response.locals.validated?.body;
      await enforceEngagementRateLimit(request.ip ?? "unknown", "order_create", getPool);
      const order = await createStoreOrder(slug, input, getPool);
      response.set("Cache-Control", "no-store").status(201).json(makeApiSuccessResponse(order, "Your order has been placed."));
    } catch (error) { next(error); }
  });
  return router;
}
