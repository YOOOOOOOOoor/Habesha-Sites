import { Router } from "express";
import { PLAN_ENTITLEMENT_FEATURES, PublicPlanInformationSchema, PublicWebsiteTypePricesSchema, makeApiSuccessResponse } from "@habesha/contracts";
import { listWebsiteTypePrices } from "../../subscriptions/accountCategoryService.js";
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
  router.get("/website-type-prices", async (_request, response, next) => {
    try {
      const client = await getPool().connect();
      try {
        const data = PublicWebsiteTypePricesSchema.parse({ types: await listWebsiteTypePrices(client) });
        response.set("Cache-Control", "no-store");
        response.status(200).json(makeApiSuccessResponse(data));
      } finally { client.release(); }
    } catch (error) { next(error); }
  });
  return router;
}
