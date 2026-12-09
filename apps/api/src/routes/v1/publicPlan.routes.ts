import { Router } from "express";
import { PLAN_ENTITLEMENT_FEATURES, PublicPlanInformationSchema, makeApiSuccessResponse } from "@habesha/contracts";
import type { DatabasePoolProvider } from "./health.routes.js";
import { listConfiguredPlans } from "../../entitlements/entitlementService.js";
import { listActivePlanPrices } from "../../subscriptions/subscriptionService.js";

/** Public, read-only projection of the registered plans; never returns overrides or admin data. */
export function createPublicPlanRouter(getPool: DatabasePoolProvider) {
  const router = Router();
  router.get("/plans", async (_request, response, next) => {
    try {
      const configuredPlans = await listConfiguredPlans(getPool, true);
      const data = PublicPlanInformationSchema.parse({
        pricing: await listActivePlanPrices(getPool),
        features: PLAN_ENTITLEMENT_FEATURES,
        plans: configuredPlans.map(({ planKey, displayName, isActive, features }) => ({ planKey, displayName, isActive, features })),
      });
      response.set("Cache-Control", "no-store");
      response.status(200).json(makeApiSuccessResponse(data));
    } catch (error) { next(error); }
  });
  return router;
}
