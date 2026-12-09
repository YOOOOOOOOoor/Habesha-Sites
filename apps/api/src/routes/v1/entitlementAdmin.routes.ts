import { Router } from "express";
import { z } from "zod";
import {
  EntitlementAuditListQuerySchema,
  EntitlementAuditEventSchema,
  EntitlementOverrideCancelSchema,
  EntitlementOverrideCreateSchema,
  CustomerEntitlementOverrideCancelSchema,
  CustomerEntitlementOverrideCreateSchema,
  CustomerEntitlementOverrideListQuerySchema,
  CustomerEntitlementOverrideSchema,
  CustomerEntitlementOverrideUpdateSchema,
  CustomerEntitlementAuditCollectionSchema,
  EntitlementOverrideListQuerySchema,
  EntitlementOverrideSchema,
  EntitlementOverrideUpdateSchema,
  PlanEntitlementFeatureKeySchema,
  PlanEntitlementBatchUpdateSchema,
  PLAN_ENTITLEMENT_FEATURES,
  PlanEntitlementPlansResponseSchema,
  PlanEntitlementUpdateSchema,
  PlanKeySchema,
  PlanEntitlementValueSchema,
  isRegisteredEntitlementValue,
  makeApiSuccessResponse,
} from "@habesha/contracts";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { ApiError } from "../../errors/apiError.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import {
  cancelEntitlementOverride,
  cancelCustomerEntitlementOverride,
  createCustomerEntitlementOverride,
  createEntitlementOverride,
  listConfiguredPlans,
  listEntitlementAudit,
  listCustomerEntitlementAudit,
  listCustomerEntitlementOverrides,
  listEntitlementOverrides,
  updateEntitlementOverride,
  updateCustomerEntitlementOverride,
  updatePlanEntitlement,
  updatePlanEntitlements,
} from "../../entitlements/entitlementService.js";
import { cancelPlanConfiguration, listPlanConfigurations, schedulePlanConfiguration } from "../../entitlements/planConfigurationService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const PlanFeatureParamsSchema = z.object({ planKey: PlanKeySchema, featureKey: PlanEntitlementFeatureKeySchema }).strict();
const OverrideParamsSchema = z.object({ overrideId: z.uuid() }).strict();
const CustomerOverrideParamsSchema = z.object({ overrideId: z.uuid() }).strict();

export function createEntitlementAdminRouter(getPool: GetPool) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));

  const configParams = z.object({ planKey: PlanKeySchema }).strict();
  const configBody = z.object({ displayName: z.string().trim().min(1).max(120), websiteLimit: PlanEntitlementValueSchema, features: z.record(z.string(), PlanEntitlementValueSchema), effectiveAt: z.iso.datetime(), reason: z.string().trim().min(1).max(500) }).strict();
  router.get("/configurations", async (request,response,next)=>{try { const query=z.object({planKey:PlanKeySchema.optional()}).strict().parse(request.query); response.status(200).json(makeApiSuccessResponse({configurations:await listPlanConfigurations(query.planKey,getPool)})); } catch(error){next(error);} });
  router.post("/plans/:planKey/configurations",requireSessionCsrf,validateRequest({params:configParams,body:configBody}),async(request,response,next)=>{try { const p=response.locals.validated?.params as {planKey:"free"|"basic"|"premium"}; const b=response.locals.validated?.body as z.infer<typeof configBody>; const config=await schedulePlanConfiguration(p.planKey,{displayName:b.displayName,websiteLimit:b.websiteLimit as number|null,features:b.features as never},b.effectiveAt,b.reason,request.authenticatedUser!.id,getPool); response.status(201).json(makeApiSuccessResponse(config,"Plan configuration scheduled.")); }catch(error){next(error);} });
  router.post("/configurations/:configurationId/cancel",requireSessionCsrf,validateRequest({params:z.object({configurationId:z.uuid()}).strict(),body:z.object({reason:z.string().trim().min(1).max(500)}).strict()}),async(request,response,next)=>{try {const p=response.locals.validated?.params as {configurationId:string};const b=response.locals.validated?.body as {reason:string};response.status(200).json(makeApiSuccessResponse(await cancelPlanConfiguration(p.configurationId,b.reason,request.authenticatedUser!.id,getPool)));}catch(error){next(error);}});

  router.get("/plans", async (_request, response, next) => {
    try {
      const data = PlanEntitlementPlansResponseSchema.parse({ plans: await listConfiguredPlans(getPool) });
      response.status(200).json(makeApiSuccessResponse({ features: PLAN_ENTITLEMENT_FEATURES, plans: data.plans }));
    } catch (error) { next(error); }
  });

  router.put("/plans/:planKey/entitlements/:featureKey", requireSessionCsrf, validateRequest({ params: PlanFeatureParamsSchema, body: PlanEntitlementUpdateSchema }), async (request, response, next) => {
    try {
      const params = response.locals.validated?.params as { planKey: "free" | "basic" | "premium"; featureKey: string };
      const body = response.locals.validated?.body as { value: unknown; reason?: string };
      if (!isRegisteredEntitlementValue(params.featureKey, body.value)) throw new ApiError(400, "INVALID_ENTITLEMENT_VALUE", "The value does not match the registered feature type.");
      const updated = await updatePlanEntitlement(params.planKey, params.featureKey as never, body.value, request.authenticatedUser!.id, body.reason, getPool);
      response.status(200).json(makeApiSuccessResponse(updated));
    } catch (error) { next(error); }
  });

  router.put("/plans/:planKey/entitlements", requireSessionCsrf, validateRequest({ params: z.object({ planKey: PlanKeySchema }).strict(), body: PlanEntitlementBatchUpdateSchema }), async (request, response, next) => {
    try {
      const params = response.locals.validated?.params as { planKey: "free" | "basic" | "premium" };
      const body = response.locals.validated?.body as z.infer<typeof PlanEntitlementBatchUpdateSchema>;
      for (const change of body.changes) if (!isRegisteredEntitlementValue(change.featureKey, change.value)) throw new ApiError(400, "INVALID_ENTITLEMENT_VALUE", "One or more values do not match their registered feature types.");
      const result = await updatePlanEntitlements(params.planKey, body.changes, request.authenticatedUser!.id, body.reason, getPool);
      response.status(200).json(makeApiSuccessResponse(result));
    } catch (error) { next(error); }
  });

  router.get("/overrides", validateRequest({ query: EntitlementOverrideListQuerySchema }), async (_request, response, next) => {
    try {
      const query = response.locals.validated?.query as { status?: string; planKey?: "free" | "basic" | "premium"; limit: number; offset: number };
      const overrides = (await listEntitlementOverrides(query, getPool)).map((item) => EntitlementOverrideSchema.parse(item));
      response.status(200).json(makeApiSuccessResponse({ overrides, limit: query.limit, offset: query.offset }));
    } catch (error) { next(error); }
  });

  router.post("/overrides", requireSessionCsrf, validateRequest({ body: EntitlementOverrideCreateSchema }), async (request, response, next) => {
    try {
      const created = await createEntitlementOverride(response.locals.validated?.body as never, request.authenticatedUser!.id, getPool);
      response.status(201).json(makeApiSuccessResponse(EntitlementOverrideSchema.parse(created), "Entitlement override created."));
    } catch (error) { next(error); }
  });

  router.patch("/overrides/:overrideId", requireSessionCsrf, validateRequest({ params: OverrideParamsSchema, body: EntitlementOverrideUpdateSchema }), async (request, response, next) => {
    try {
      const { overrideId } = response.locals.validated?.params as { overrideId: string };
      const updated = await updateEntitlementOverride(overrideId, response.locals.validated?.body as never, request.authenticatedUser!.id, getPool);
      response.status(200).json(makeApiSuccessResponse(EntitlementOverrideSchema.parse(updated), "Entitlement override updated."));
    } catch (error) { next(error); }
  });

  router.post("/overrides/:overrideId/cancel", requireSessionCsrf, validateRequest({ params: OverrideParamsSchema, body: EntitlementOverrideCancelSchema }), async (request, response, next) => {
    try {
      const { overrideId } = response.locals.validated?.params as { overrideId: string };
      const body = response.locals.validated?.body as { reason: string };
      const cancelled = await cancelEntitlementOverride(overrideId, body.reason, request.authenticatedUser!.id, getPool);
      response.status(200).json(makeApiSuccessResponse(EntitlementOverrideSchema.parse(cancelled), "Entitlement override cancelled."));
    } catch (error) { next(error); }
  });

  router.get("/customer-overrides", validateRequest({ query: CustomerEntitlementOverrideListQuerySchema }), async (_request, response, next) => {
    try {
      const query=response.locals.validated?.query as {customerUserId?:string;status?:string;limit:number;offset:number};
      const overrides=(await listCustomerEntitlementOverrides(query,getPool)).map((item)=>CustomerEntitlementOverrideSchema.parse(item));
      response.status(200).json(makeApiSuccessResponse({overrides,limit:query.limit,offset:query.offset}));
    } catch(error){next(error);}
  });

  router.post("/customer-overrides", requireSessionCsrf, validateRequest({body:CustomerEntitlementOverrideCreateSchema}), async(request,response,next)=>{
    try {
      const created=await createCustomerEntitlementOverride(response.locals.validated?.body as never,request.authenticatedUser!.id,getPool);
      response.status(201).json(makeApiSuccessResponse(CustomerEntitlementOverrideSchema.parse(created),"Customer entitlement override created."));
    } catch(error){next(error);}
  });

  router.patch("/customer-overrides/:overrideId", requireSessionCsrf, validateRequest({params:CustomerOverrideParamsSchema,body:CustomerEntitlementOverrideUpdateSchema}), async(request,response,next)=>{
    try {
      const {overrideId}=response.locals.validated?.params as {overrideId:string};
      const updated=await updateCustomerEntitlementOverride(overrideId,response.locals.validated?.body as never,request.authenticatedUser!.id,getPool);
      response.status(200).json(makeApiSuccessResponse(CustomerEntitlementOverrideSchema.parse(updated)));
    } catch(error){next(error);}
  });

  router.post("/customer-overrides/:overrideId/cancel", requireSessionCsrf, validateRequest({params:CustomerOverrideParamsSchema,body:CustomerEntitlementOverrideCancelSchema}), async(request,response,next)=>{
    try {
      const {overrideId}=response.locals.validated?.params as {overrideId:string};
      const {reason}=response.locals.validated?.body as {reason:string};
      const cancelled=await cancelCustomerEntitlementOverride(overrideId,reason,request.authenticatedUser!.id,getPool);
      response.status(200).json(makeApiSuccessResponse(CustomerEntitlementOverrideSchema.parse(cancelled)));
    } catch(error){next(error);}
  });

  router.get("/customer-overrides/history", validateRequest({query:CustomerEntitlementOverrideListQuerySchema.extend({featureKey:PlanEntitlementFeatureKeySchema.optional()})}), async(_request,response,next)=>{
    try {
      const query=response.locals.validated?.query as {customerUserId?:string;featureKey?:"custom_pages"|"advanced_design"|"remove_branding"|"visitor_analytics"|"customer_reviews"|"priority_support"|"website_limit"|"menu_item_limit"|"menu_category_limit"|"gallery_image_limit"|"team_member_limit";limit:number;offset:number};
      const events=await listCustomerEntitlementAudit(query,getPool);
      response.status(200).json(makeApiSuccessResponse(CustomerEntitlementAuditCollectionSchema.parse({events,limit:query.limit,offset:query.offset})));
    }catch(error){next(error);}
  });

  router.get("/history", validateRequest({ query: EntitlementAuditListQuerySchema }), async (_request, response, next) => {
    try {
      const query = response.locals.validated?.query as { planKey?: "free" | "basic" | "premium"; featureKey?: "custom_pages" | "advanced_design" | "remove_branding" | "visitor_analytics" | "customer_reviews" | "website_limit" | "menu_item_limit" | "menu_category_limit" | "gallery_image_limit" | "team_member_limit"; limit: number; offset: number };
      const events = (await listEntitlementAudit(query, getPool)).map((event) => EntitlementAuditEventSchema.parse(event));
      response.status(200).json(makeApiSuccessResponse({ events, limit: query.limit, offset: query.offset }));
    } catch (error) { next(error); }
  });

  return router;
}
