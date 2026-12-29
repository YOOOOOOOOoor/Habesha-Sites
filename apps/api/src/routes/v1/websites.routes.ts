import express, { Router } from "express";
import { z } from "zod";
import {
  CreateWebsiteInputSchema,
  makeApiSuccessResponse,
  UpdateWebsiteSettingsInputSchema,
  UpdateWebsiteStatusInputSchema,
  UpdateWebsiteEditorInputSchema,
  WebsiteListQuerySchema,
  PublishWebsiteInputSchema,
  WebsiteEditorAccessSchema,
  StoreOrderListSchema,
  StoreOrderStatusUpdateSchema,
} from "@habesha/contracts";
import { env } from "../../config/env.js";
import { ApiError } from "../../errors/apiError.js";
import { requireAuthenticatedUser, requireSessionCsrf } from "../../auth/authMiddleware.js";
import { canCustomerAccessWebsite } from "../../auth/websiteAuthorization.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import {
  createWebsite,
  getWebsite,
  listWebsites,
  updateWebsiteSettings,
  updateWebsiteStatus,
} from "../../websites/websiteService.js";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { createConfiguredMediaStorage } from "../../media/configuredMediaStorage.js";
import { MAX_MEDIA_FILE_BYTES } from "../../media/imageValidation.js";
import { deleteWebsiteMedia, getWebsiteEditorData, listWebsiteMedia, readAdminWebsiteMedia, updateWebsiteEditorContent, uploadWebsiteMedia } from "../../media/mediaService.js";
import { requestedWidth, sendImage } from "../../media/publicImages.js";
import { getWebsitePublication, publishWebsite } from "../../websites/publishingService.js";
import { createProduct, createProductCategory, deleteProduct, deleteProductCategory, listAdminProducts, updateProduct } from "../../products/productService.js";
import { getWebsiteEditorAccess, getWebsiteSubscriptionAccess } from "../../entitlements/entitlementService.js";
import { enforceCustomerLifecycle } from "../../customers/customerLifecycleService.js";
import { customerCanWriteWebsite, customerHasRestrictedTrialWrites, customerIsUnpaidSelfServiceDraft } from "../../customers/customerAccessPolicy.js";
import { withTransaction } from "../../database/transaction.js";
import { createWebsiteTeamRouter } from "./websiteTeam.routes.js";
import { listWebsiteOrders, updateWebsiteOrderStatus } from "../../orders/orderService.js";
import { getAdminBusinessPlusGrantStatus, isAdminBusinessPlusGrantInPaidWindow } from "../../subscriptions/adminBusinessPlusGrant.js";

const WebsiteIdParamsSchema = z.object({ websiteId: z.uuid() }).strict();
const WebsiteMediaParamsSchema = z.object({ websiteId: z.uuid(), assetId: z.uuid() }).strict();
const ProductParamsSchema = z.object({ websiteId: z.uuid(), productId: z.uuid() }).strict();
const CategoryParamsSchema = z.object({ websiteId: z.uuid(), categoryId: z.uuid() }).strict();
const ProductMutationSchema = z.object({ expectedRevision: z.number().int().positive(), product: z.unknown() }).strict();
const CategoryMutationSchema = z.object({ expectedRevision: z.number().int().positive(), category: z.unknown() }).strict();
const RevisionMutationSchema = z.object({ expectedRevision: z.number().int().positive() }).strict();

export function createWebsitesRouter(
  getPool: () => Pick<ManagedDatabasePool, "connect">,
  mediaStorage: MediaStorage = createConfiguredMediaStorage("media"),
  templateMediaStorage: MediaStorage = createConfiguredMediaStorage("template-defaults"),
) {
  const router = Router();
  router.use(requireAuthenticatedUser(getPool));
  router.use(async (request, response, next) => {
    const user = request.authenticatedUser;
    if (!user) { next(new ApiError(401, "UNAUTHENTICATED", "Authentication is required.")); return; }
    if (user.platformRole === "admin") { next(); return; }
    if (user.platformRole !== "client") { next(new ApiError(403, "FORBIDDEN", "You are not allowed to perform this action.")); return; }
    const segments = request.path.split("/").filter(Boolean);
    if (segments.length === 0) {
      if (request.method === "GET") { next(); return; }
      next(new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.")); return;
    }
    const websiteId = segments[0];
    if (!z.uuid().safeParse(websiteId).success) { next(); return; }
    const path = segments.slice(1).join("/");
    try {
      const result = await getPool().connect();
      let membership: { role: "owner" | "editor" | "viewer"; owner_id: string } | undefined;
      try {
        const access = await result.query<{ role: "owner" | "editor" | "viewer"; owner_id: string }>(
          `SELECT membership.role, owner.user_id AS owner_id FROM public.website_memberships membership JOIN public.website_memberships owner ON owner.website_id = membership.website_id AND owner.role = 'owner' WHERE membership.website_id = $1 AND membership.user_id = $2`, [websiteId, user.id]);
        membership = access.rows[0];
      } finally { result.release(); }
      const allowed = membership && canCustomerAccessWebsite(membership.role, request.method, path);
      if (!allowed) { next(new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.")); return; }
      const { lifecycle, websiteSubscription, currentPeriodIsAdminBusinessPlusGrant } = await withTransaction(async (tx) => {
        const lifecycle = await enforceCustomerLifecycle(membership!.owner_id, tx);
        const grant = lifecycle.trialState === "active" ? await getAdminBusinessPlusGrantStatus(tx, membership!.owner_id) : null;
        const websiteSubscription=await getWebsiteSubscriptionAccess(membership!.owner_id,websiteId,tx);
        return { lifecycle, websiteSubscription, currentPeriodIsAdminBusinessPlusGrant: lifecycle.subscriptionState === "active" && isAdminBusinessPlusGrantInPaidWindow(grant) };
      }, getPool);
      if (lifecycle.accountActive === false) { next(new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.")); return; }
      if (!(["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase()))) {
        const orderManagementWrite = path === "orders" || path.startsWith("orders/");
        if ((!websiteSubscription.active && lifecycle.subscriptionState === "grace") || (!orderManagementWrite && !websiteSubscription.active && !customerCanWriteWebsite(lifecycle, path))) {
          next(new ApiError(403, "CUSTOMER_EDITING_UNAVAILABLE", "Website editing is unavailable during the paid subscription grace period or without an active subscription or trial.")); return;
        }
        const trialWriteAllowed = path === "publish" || path === "content" || path === "media"
          || path.startsWith("media/") || path === "products" || path.startsWith("products/")
          || path === "product-categories" || path.startsWith("product-categories/");
        const trialWhitelistRejected = customerHasRestrictedTrialWrites({
          trialState: lifecycle.trialState,
          subscriptionPlanKey: lifecycle.subscriptionPlanKey ?? null,
          subscriptionState: lifecycle.subscriptionState,
          currentPeriodIsAdminBusinessPlusGrant,
        }) && !websiteSubscription.active && !trialWriteAllowed && !orderManagementWrite;
        if (trialWhitelistRejected) {
          next(new ApiError(403, "TRIAL_PERMISSION_LIMITED", "This action is outside the trial's temporary editing permissions.")); return;
        }
      }
      (response.locals as typeof response.locals & { websiteMembershipRole?: "owner" | "editor" | "viewer" }).websiteMembershipRole = membership!.role;
      (response.locals as typeof response.locals & { websitePlanOwnerId?: string }).websitePlanOwnerId = membership!.owner_id;
      // A free (unpaid, self-registered) draft edits within smaller image limits.
      (response.locals as typeof response.locals & { websiteFreeDraft?: boolean }).websiteFreeDraft = customerIsUnpaidSelfServiceDraft(lifecycle);
      next();
    } catch (error) { next(error); }
  });
  router.use(createWebsiteTeamRouter(getPool, undefined, env.CORS_ORIGIN));

  router.get("/", validateRequest({ query: WebsiteListQuerySchema }), async (request, response, next) => {
    try {
      const query = response.locals.validated?.query as z.infer<typeof WebsiteListQuerySchema>;
      const user = request.authenticatedUser;
      response.status(200).json(makeApiSuccessResponse(await listWebsites(query, getPool, user?.platformRole === "client" ? user.id : undefined)));
    } catch (error) {
      next(error);
    }
  });

  router.get("/:websiteId/access", validateRequest({ params: WebsiteIdParamsSchema }), async (request, response, next) => {
    try {
      const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
      const user = request.authenticatedUser;
      if (!user || (user.platformRole !== "admin" && user.platformRole !== "client")) throw new ApiError(403, "FORBIDDEN", "You are not allowed to perform this action.");
      const access = await getWebsiteEditorAccess(websiteId, user.id, user.platformRole, getPool);
      const freeDraft = (response.locals as typeof response.locals & { websiteFreeDraft?: boolean }).websiteFreeDraft === true;
      response.status(200).json(makeApiSuccessResponse(WebsiteEditorAccessSchema.parse(freeDraft ? { ...access, freeDraft } : access)));
    } catch (error) { next(error); }
  });

  router.post(
    "/",
    requireSessionCsrf,
    validateRequest({ body: CreateWebsiteInputSchema }),
    async (request, response, next) => {
      try {
        const input = response.locals.validated?.body as z.infer<typeof CreateWebsiteInputSchema>;
        const actor = request.authenticatedUser;
        if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
        const website = await createWebsite(input, actor.id, getPool, undefined, undefined, undefined, undefined, undefined, { templateStorage: templateMediaStorage, websiteStorage: mediaStorage });
        response.status(201).json(makeApiSuccessResponse(website, "Website created."));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/:websiteId",
    validateRequest({ params: WebsiteIdParamsSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        response.status(200).json(makeApiSuccessResponse(await getWebsite(websiteId, getPool)));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/:websiteId/content",
    validateRequest({ params: WebsiteIdParamsSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        response.status(200).json(makeApiSuccessResponse(await getWebsiteEditorData(websiteId, getPool)));
      } catch (error) { next(error); }
    },
  );

  router.get(
    "/:websiteId/publication",
    validateRequest({ params: WebsiteIdParamsSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        response.status(200).json(makeApiSuccessResponse(await getWebsitePublication(websiteId, getPool)));
      } catch (error) { next(error); }
    },
  );

  router.get("/:websiteId/products", validateRequest({ params: WebsiteIdParamsSchema }), async (request, response, next) => {
    try {
      const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
      response.status(200).json(makeApiSuccessResponse(await listAdminProducts(websiteId, getPool)));
    } catch (error) { next(error); }
  });

  router.get("/:websiteId/orders", validateRequest({ params: WebsiteIdParamsSchema, query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(10000).default(0) }).strict() }), async (request, response, next) => {
    try {
      const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
      const query = response.locals.validated?.query as { limit: number; offset: number };
      const result = await listWebsiteOrders(request.authenticatedUser!.id, websiteId, query, getPool);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(StoreOrderListSchema.parse(result)));
    } catch (error) { next(error); }
  });

  router.patch("/:websiteId/orders/:orderId/status", requireSessionCsrf, validateRequest({ params: z.object({ websiteId: z.uuid(), orderId: z.uuid() }).strict(), body: StoreOrderStatusUpdateSchema }), async (request, response, next) => {
    try {
      const { websiteId, orderId } = response.locals.validated?.params as { websiteId: string; orderId: string };
      const input = response.locals.validated?.body as z.infer<typeof StoreOrderStatusUpdateSchema>;
      const order = await updateWebsiteOrderStatus(request.authenticatedUser!.id, websiteId, orderId, input.expectedStatus, input.status, getPool);
      response.set("Cache-Control", "private, no-store").status(200).json(makeApiSuccessResponse(order, "Order status updated."));
    } catch (error) { next(error); }
  });

  router.post("/:websiteId/products", requireSessionCsrf, validateRequest({ params: WebsiteIdParamsSchema, body: ProductMutationSchema }), async (request, response, next) => {
    try {
      const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
      const body = response.locals.validated?.body as z.infer<typeof ProductMutationSchema>;
      const actor = request.authenticatedUser;
      if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
      const planOwnerId = (response.locals as typeof response.locals & { websitePlanOwnerId?: string }).websitePlanOwnerId;
      response.status(201).json(makeApiSuccessResponse(await createProduct(websiteId, body.product, body.expectedRevision, actor.id, getPool, planOwnerId), "Product created."));
    } catch (error) { next(error); }
  });

  router.put("/:websiteId/products/:productId", requireSessionCsrf, validateRequest({ params: ProductParamsSchema, body: ProductMutationSchema }), async (request, response, next) => {
    try {
      const { websiteId, productId } = response.locals.validated?.params as z.infer<typeof ProductParamsSchema>;
      const body = response.locals.validated?.body as z.infer<typeof ProductMutationSchema>;
      const actor = request.authenticatedUser;
      if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
      response.status(200).json(makeApiSuccessResponse(await updateProduct(websiteId, productId, body.product, body.expectedRevision, actor.id, getPool), "Product updated."));
    } catch (error) { next(error); }
  });

  router.delete("/:websiteId/products/:productId", requireSessionCsrf, validateRequest({ params: ProductParamsSchema, body: RevisionMutationSchema }), async (request, response, next) => {
    try {
      const { websiteId, productId } = response.locals.validated?.params as z.infer<typeof ProductParamsSchema>;
      const { expectedRevision } = response.locals.validated?.body as z.infer<typeof RevisionMutationSchema>;
      const actor = request.authenticatedUser;
      if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
      response.status(200).json(makeApiSuccessResponse(await deleteProduct(websiteId, productId, expectedRevision, actor.id, getPool), "Product removed."));
    } catch (error) { next(error); }
  });

  router.post("/:websiteId/product-categories", requireSessionCsrf, validateRequest({ params: WebsiteIdParamsSchema, body: CategoryMutationSchema }), async (request, response, next) => {
    try {
      const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
      const body = response.locals.validated?.body as z.infer<typeof CategoryMutationSchema>;
      const actor = request.authenticatedUser;
      if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
      const planOwnerId = (response.locals as typeof response.locals & { websitePlanOwnerId?: string }).websitePlanOwnerId;
      response.status(201).json(makeApiSuccessResponse(await createProductCategory(websiteId, body.category, body.expectedRevision, actor.id, getPool, planOwnerId), "Product category created."));
    } catch (error) { next(error); }
  });

  router.delete("/:websiteId/product-categories/:categoryId", requireSessionCsrf, validateRequest({ params: CategoryParamsSchema, body: RevisionMutationSchema }), async (request, response, next) => {
    try {
      const { websiteId, categoryId } = response.locals.validated?.params as z.infer<typeof CategoryParamsSchema>;
      const { expectedRevision } = response.locals.validated?.body as z.infer<typeof RevisionMutationSchema>;
      const actor = request.authenticatedUser;
      if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
      response.status(200).json(makeApiSuccessResponse(await deleteProductCategory(websiteId, categoryId, expectedRevision, actor.id, getPool), "Product category removed; its products are now uncategorized."));
    } catch (error) { next(error); }
  });

  router.post(
    "/:websiteId/publish",
    requireSessionCsrf,
    validateRequest({ params: WebsiteIdParamsSchema, body: PublishWebsiteInputSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        const input = response.locals.validated?.body as z.infer<typeof PublishWebsiteInputSchema>;
        const actor = request.authenticatedUser;
        if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
        const result = await publishWebsite(websiteId, input, actor.id, getPool, mediaStorage);
        response.status(201).json(makeApiSuccessResponse(result, "approvalRequired" in result ? "Publication submitted for administrator approval." : "Website published."));
      } catch (error) { next(error); }
    },
  );

  router.put(
    "/:websiteId/content",
    requireSessionCsrf,
    validateRequest({ params: WebsiteIdParamsSchema, body: UpdateWebsiteEditorInputSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        const input = response.locals.validated?.body as z.infer<typeof UpdateWebsiteEditorInputSchema>;
        const actor = request.authenticatedUser;
        if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
        const membershipRole = (response.locals as typeof response.locals & { websiteMembershipRole?: "owner" | "editor" | "viewer" }).websiteMembershipRole;
        const planOwnerId = (response.locals as typeof response.locals & { websitePlanOwnerId?: string }).websitePlanOwnerId;
        response.status(200).json(makeApiSuccessResponse(await updateWebsiteEditorContent(websiteId, input, actor.id, getPool, planOwnerId, actor.platformRole !== "client", actor.platformRole !== "client" || membershipRole === "owner"), "Website content saved."));
      } catch (error) { next(error); }
    },
  );

  router.get(
    "/:websiteId/media",
    validateRequest({ params: WebsiteIdParamsSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        response.status(200).json(makeApiSuccessResponse(await listWebsiteMedia(websiteId, getPool)));
      } catch (error) { next(error); }
    },
  );

  router.get(
    "/:websiteId/media/:assetId",
    validateRequest({ params: WebsiteMediaParamsSchema }),
    async (request, response, next) => {
      try {
        const { websiteId, assetId } = response.locals.validated?.params as z.infer<typeof WebsiteMediaParamsSchema>;
        const image = await readAdminWebsiteMedia(websiteId, assetId, mediaStorage, getPool);
        sendImage(response, mediaStorage, image, { cacheControl: "private, no-store", width: requestedWidth(request.query.w), contentDisposition: `inline; filename="${assetId}"` });
      } catch (error) { next(error); }
    },
  );

  router.post(
    "/:websiteId/media",
    requireSessionCsrf,
    validateRequest({ params: WebsiteIdParamsSchema }),
    express.raw({ type: () => true, limit: MAX_MEDIA_FILE_BYTES }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        const mediaType = request.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
        if (!mediaType || !["application/octet-stream", "image/jpeg", "image/png", "image/webp"].includes(mediaType)) {
          throw new ApiError(415, "UNSUPPORTED_IMAGE", "Upload a JPEG, PNG or WebP image as a binary request body.");
        }
        if (!Buffer.isBuffer(request.body)) throw new ApiError(400, "INVALID_IMAGE_BODY", "The image upload body is invalid.");
        const actor = request.authenticatedUser;
        if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
        const rawFilename = request.get("x-original-filename")?.split(/[\\/]/u).at(-1)?.replace(/[\u0000-\u001f\u007f]/gu, "").trim();
        const originalFilename = rawFilename?.slice(0, 255) || undefined;
        const locals = response.locals as typeof response.locals & { websiteFreeDraft?: boolean; websitePlanOwnerId?: string };
        const uploaded = await uploadWebsiteMedia(websiteId, actor.id, request.body, mediaStorage, getPool, originalFilename, locals.websiteFreeDraft && locals.websitePlanOwnerId ? { freeDraftOwnerId: locals.websitePlanOwnerId } : {});
        response.status(201).json(makeApiSuccessResponse(uploaded, "Image uploaded."));
      } catch (error) { next(error); }
    },
  );

  router.delete(
    "/:websiteId/media/:assetId",
    requireSessionCsrf,
    validateRequest({ params: WebsiteMediaParamsSchema }),
    async (request, response, next) => {
      try {
        const { websiteId, assetId } = response.locals.validated?.params as z.infer<typeof WebsiteMediaParamsSchema>;
        const actor = request.authenticatedUser;
        if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
        await deleteWebsiteMedia(websiteId, assetId, actor.id, mediaStorage, getPool);
        response.status(200).json(makeApiSuccessResponse({ deletedId: assetId }, "Unused image deleted."));
      } catch (error) { next(error); }
    },
  );

  router.patch(
    "/:websiteId/settings",
    requireSessionCsrf,
    validateRequest({ params: WebsiteIdParamsSchema, body: UpdateWebsiteSettingsInputSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        const input = response.locals.validated?.body as z.infer<typeof UpdateWebsiteSettingsInputSchema>;
        const actor = request.authenticatedUser;
        if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
        response.status(200).json(makeApiSuccessResponse(await updateWebsiteSettings(websiteId, input, actor.id, getPool, actor.platformRole !== "client")));
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    "/:websiteId/status",
    requireSessionCsrf,
    validateRequest({ params: WebsiteIdParamsSchema, body: UpdateWebsiteStatusInputSchema }),
    async (request, response, next) => {
      try {
        const { websiteId } = response.locals.validated?.params as z.infer<typeof WebsiteIdParamsSchema>;
        const { status, reason } = response.locals.validated?.body as z.infer<typeof UpdateWebsiteStatusInputSchema>;
        const actor = request.authenticatedUser;
        if (!actor) throw new Error("Authenticated admin identity was not attached to the request.");
        response.status(200).json(makeApiSuccessResponse(await updateWebsiteStatus(websiteId, status, actor.id, getPool, reason)));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
