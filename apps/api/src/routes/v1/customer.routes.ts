import { CustomerGuideKeySchema, CustomerGuideProgressInputSchema, CustomerTemporaryLimitsSchema, CustomerWebsiteTypesSchema, type CustomerGuideKey } from "@habesha/contracts";
import { getCustomerGuideProgress, saveCustomerGuideProgress } from "../../customers/customerGuideService.js";
import { listCustomerTemporaryLimits } from "../../subscriptions/customerTemporaryLimitsService.js";
import { listWebsiteTypePrices, readAccountCategory } from "../../subscriptions/accountCategoryService.js";
import { Router } from "express";
import express from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  CustomerOnboardingProgressInputSchema,
  CustomerAccountUpdateInputSchema,
  CustomerSlugQuerySchema,
  CustomerWebsiteCreationInputSchema,
  CreateWebsiteInputSchema,
  EffectiveCustomerEntitlementsSchema,
  CustomerNotificationCountSchema,
  CustomerNotificationReadAllSchema,
  CustomerNotificationReadSchema,
  CustomerNotificationsResponseSchema,
  CustomerNotificationListQuerySchema,
  TeamInvitationAcceptResponseSchema,
  TeamInvitationAcceptanceInputSchema,
  CustomerSubscriptionHistoryQuerySchema,
  CustomerSubscriptionHistoryResponseSchema,
  makeApiSuccessResponse,
} from "@habesha/contracts";
import { requireAuthenticatedUser, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { ApiError } from "../../errors/apiError.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import {
  assertCustomerWebsiteCreationAllowed,
  assertCustomerWebsiteEntitlement,
  getCustomerDashboard,
  getCustomerOnboarding,
  isCustomerSlugAvailable,
  markCustomerOnboardingComplete,
  saveCustomerOnboarding,
  updateCustomerAccount,
} from "../../customers/customerService.js";
import { createWebsite } from "../../websites/websiteService.js";
import { CafeWebsiteContentV3Schema, SharedWebsiteContentV1Schema } from "@habesha/contracts";
import { getCustomerEntitlements } from "../../entitlements/entitlementService.js";
import { CustomerSubscriptionSummarySchema, CustomerPlanChangeRequestsSchema, PlanChangeRequestSchema, PlanChangeRequestCreateSchema } from "@habesha/contracts";
import { cancelCustomerPlanChangeRequest, createCustomerPlanChangeRequest, getCustomerSubscriptionSummary, listCustomerPlanChangeRequests } from "../../subscriptions/subscriptionService.js";
import { createPaymentRequest, deleteUnsubmittedPaymentReceipt, listAvailablePaymentAccounts, listCustomerPaymentPrices, listCustomerPayments, MAX_PAYMENT_RECEIPT_BYTES, readPaymentReceipt, uploadPaymentReceipt } from "../../subscriptions/paymentService.js";
import { PaymentAccountsSchema, PaymentRequestCreateSchema, PaymentRequestSchema, CustomerPaymentRequestsSchema, CustomerPaymentPricesSchema, PaymentReceiptUploadSchema } from "@habesha/contracts";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { createConfiguredMediaStorage } from "../../media/configuredMediaStorage.js";
import { env } from "../../config/env.js";
import { acceptWebsiteInvitation, reserveTeamOperationRateLimit } from "../../websites/teamService.js";
import { countUnreadCustomerNotifications, listCustomerNotifications, markAllCustomerNotificationsRead, markCustomerNotificationRead } from "../../customers/notificationService.js";
import { createCustomerSupportRouter } from "./engagement.routes.js";
import { CustomerReviewCollectionSchema, CustomerReviewInputSchema, CustomerReviewPhotoSchema, CustomerReviewSchema } from "@habesha/contracts";
import { deleteCustomerReview, listCustomerReviews, readCustomerReviewPhoto, saveCustomerReview, uploadCustomerReviewPhoto } from "../../customers/customerReviewService.js";
import { requestedWidth, sendImage } from "../../media/publicImages.js";
import { cancelCustomerScheduledDowngrade, cancelCustomerSubscription, changeCustomerBillingPeriod, reactivateCustomerSubscription, scheduleCustomerDowngrade } from "../../subscriptions/subscriptionControlsService.js";
import { listCustomerSubscriptionHistory } from "../../subscriptions/customerSubscriptionHistoryService.js";
import { activateTestPlan } from "../../subscriptions/testPlanService.js";
import { CustomerTestPlanActivationResponseSchema } from "@habesha/contracts";
import { WebsitePlanChangeRequestInputSchema, WebsitePaymentRequestInputSchema, WebsitePlanPricesSchema, WebsiteSubscriptionSummarySchema } from "@habesha/contracts";
import { createWebsitePaymentRequest, createWebsitePlanChangeRequest, getWebsiteSubscriptionSummary, listWebsitePlanPrices } from "../../subscriptions/websiteBillingService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

function logCustomerSubscriptionHistoryFailure(error: unknown, requestId: unknown, phase: "history_service" | "response_schema_validation"): void {
  const exceptionName = error instanceof Error && /^[A-Za-z][A-Za-z0-9_.]{0,79}$/u.test(error.name)
    ? error.name
    : error instanceof Error ? "Error" : "NonErrorThrownValue";
  const zodIssues = error instanceof z.ZodError
    ? error.issues.slice(0, 20).map((issue) => ({
      code: /^[A-Za-z0-9_]{1,64}$/u.test(issue.code) ? issue.code : "unknown",
      path: issue.path.slice(0, 20).map((segment) => typeof segment === "number"
        ? segment
        : typeof segment === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/u.test(segment) ? segment : "[key]"),
    }))
    : undefined;
  try {
    console.error(JSON.stringify({
      operation: "customer_subscription_history_failure",
      requestId: typeof requestId === "string" ? requestId : undefined,
      phase,
      exceptionName,
      ...(zodIssues ? { zodIssues } : {}),
    }));
  } catch {
    // A diagnostic logging failure must not alter the customer-facing response.
  }
}

function logTestPlanRouteFailure(error: unknown, requestId: unknown, stage: "activation_service" | "response_schema_validation"): void {
  if (env.HABESHA_RUNTIME_MODE !== "qa") return;
  const exception = error instanceof Error ? error : undefined;
  const safeText = (value: string) => value
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, "[redacted email]")
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/giu, "[redacted id]")
    .replace(/\bBearer\s+\S+/giu, "Bearer [redacted]")
    .replace(/\b(password|secret|token|key)\s*[:=]\s*[^\s,;]+/giu, "$1=[redacted]")
    .slice(0, 2_000);
  try {
    console.error(JSON.stringify({
      requestId: typeof requestId === "string" ? requestId : undefined,
      operation: "test_plan_activation_route_failure",
      stage,
      errorName: exception?.name ?? "NonErrorThrownValue",
      errorMessage: exception ? safeText(exception.message) : "A non-Error value was thrown.",
      ...(exception?.stack ? { stack: safeText(exception.stack.split("\n").slice(0, 16).join("\n")) } : {}),
    }));
  } catch {
    // Keep diagnostic failures from affecting the original error response.
  }
}

export function createCustomerRouter(getPool: GetPool, receiptStorage: MediaStorage = createConfiguredMediaStorage("media"), websiteMediaStorage: MediaStorage = createConfiguredMediaStorage("media"), templateMediaStorage: MediaStorage = createConfiguredMediaStorage("template-defaults")) {
  const router = Router();
  router.use((_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(requireAuthenticatedUser(getPool));
  router.use((request, _response, next) => {
    if (request.authenticatedUser?.platformRole !== "client") {
      next(new ApiError(403, "CUSTOMER_ACCOUNT_REQUIRED", "A customer account is required."));
      return;
    }
    next();
  });
  router.use("/support", createCustomerSupportRouter(getPool));

  router.get("/reviews", async(request,response,next)=>{try{response.status(200).json(makeApiSuccessResponse(CustomerReviewCollectionSchema.parse(await listCustomerReviews(request.authenticatedUser!.id,getPool))));}catch(error){next(error);}});
  router.post("/reviews",requireSessionCsrf,validateRequest({body:CustomerReviewInputSchema}),async(request,response,next)=>{try{const result=await saveCustomerReview(request.authenticatedUser!.id,undefined,response.locals.validated?.body as z.infer<typeof CustomerReviewInputSchema>,getPool);response.status(201).json(makeApiSuccessResponse(CustomerReviewSchema.parse(result),"Review saved."));}catch(error){next(error);}});
  router.put("/reviews/:reviewId",requireSessionCsrf,validateRequest({params:z.object({reviewId:z.uuid()}),body:CustomerReviewInputSchema}),async(request,response,next)=>{try{const {reviewId}=response.locals.validated?.params as {reviewId:string};const result=await saveCustomerReview(request.authenticatedUser!.id,reviewId,response.locals.validated?.body as z.infer<typeof CustomerReviewInputSchema>,getPool);response.status(200).json(makeApiSuccessResponse(CustomerReviewSchema.parse(result),"Review updated."));}catch(error){next(error);}});
  router.delete("/reviews/:reviewId",requireSessionCsrf,validateRequest({params:z.object({reviewId:z.uuid()})}),async(request,response,next)=>{try{const {reviewId}=response.locals.validated?.params as {reviewId:string};await deleteCustomerReview(request.authenticatedUser!.id,reviewId,getPool);response.status(200).json(makeApiSuccessResponse({deleted:true},"Review deleted."));}catch(error){next(error);}});
  router.post("/reviews/photos",requireSessionCsrf,express.raw({type:()=>true,limit:5*1024*1024}),async(request,response,next)=>{try{const type=request.get("content-type")?.split(";",1)[0]?.trim().toLowerCase();if(!["image/jpeg","image/png","image/webp"].includes(type??""))throw new ApiError(415,"IMAGE_TYPE_UNSUPPORTED","Upload a JPEG, PNG or WebP image.");if(!Buffer.isBuffer(request.body))throw new ApiError(400,"IMAGE_BODY_INVALID","The image body is missing.");response.status(201).json(makeApiSuccessResponse(CustomerReviewPhotoSchema.parse(await uploadCustomerReviewPhoto(request.authenticatedUser!.id,request.body,websiteMediaStorage,getPool)),"Review photo uploaded."));}catch(error){next(error);}});
  router.get("/reviews/photos/:photoId",validateRequest({params:z.object({photoId:z.uuid()})}),async(request,response,next)=>{try{const {photoId}=response.locals.validated?.params as {photoId:string};const file=await readCustomerReviewPhoto(request.authenticatedUser!.id,photoId,websiteMediaStorage,getPool);sendImage(response,websiteMediaStorage,file,{cacheControl:"private, no-store",width:requestedWidth(request.query.w)});}catch(error){next(error);}});

  router.get("/notifications",validateRequest({query:CustomerNotificationListQuerySchema}),async(request,response,next)=>{
    try{const query=response.locals.validated?.query as z.infer<typeof CustomerNotificationListQuerySchema>;response.status(200).json(makeApiSuccessResponse(CustomerNotificationsResponseSchema.parse(await listCustomerNotifications(request.authenticatedUser!.id,query,getPool))));}
    catch(error){next(error);}
  });
  router.get("/notifications/unread-count",async(request,response,next)=>{
    try{response.status(200).json(makeApiSuccessResponse(CustomerNotificationCountSchema.parse(await countUnreadCustomerNotifications(request.authenticatedUser!.id,getPool))));}
    catch(error){next(error);}
  });
  router.patch("/notifications/:notificationId/read",requireSessionCsrf,validateRequest({params:z.object({notificationId:z.uuid()})}),async(request,response,next)=>{
    try{const {notificationId}=response.locals.validated?.params as {notificationId:string};response.status(200).json(makeApiSuccessResponse(CustomerNotificationReadSchema.parse(await markCustomerNotificationRead(request.authenticatedUser!.id,notificationId,getPool))));}
    catch(error){next(error);}
  });
  router.post("/notifications/read-all",requireSessionCsrf,async(request,response,next)=>{
    try{response.status(200).json(makeApiSuccessResponse(CustomerNotificationReadAllSchema.parse(await markAllCustomerNotificationsRead(request.authenticatedUser!.id,getPool))));}
    catch(error){next(error);}
  });
  router.post("/team-invitations/accept",requireSessionCsrf,validateRequest({body:TeamInvitationAcceptanceInputSchema}),async(request,response,next)=>{
    try{const {token}=response.locals.validated?.body as z.infer<typeof TeamInvitationAcceptanceInputSchema>;await reserveTeamOperationRateLimit(request.ip??request.socket.remoteAddress??"unknown","invitation_accept",getPool);response.status(200).json(makeApiSuccessResponse(TeamInvitationAcceptResponseSchema.parse(await acceptWebsiteInvitation(token,request.authenticatedUser!.id,getPool)),"Invitation accepted."));}
    catch(error){next(error);}
  });

  router.get("/payment-methods", async (_request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(PaymentAccountsSchema.parse(await listAvailablePaymentAccounts(getPool)))); }
    catch (error) { next(error); }
  });

  router.get("/website-types", async (request, response, next) => {
    const client = await getPool().connect();
    try { response.status(200).json(makeApiSuccessResponse(CustomerWebsiteTypesSchema.parse({ accountCategory: await readAccountCategory(client, request.authenticatedUser!.id), types: await listWebsiteTypePrices(client) }))); }
    catch (error) { next(error); }
    finally { client.release(); }
  });

  router.get("/subscription/temporary-limits", async (request, response, next) => {
    const client = await getPool().connect();
    try { response.status(200).json(makeApiSuccessResponse(CustomerTemporaryLimitsSchema.parse({ limits: await listCustomerTemporaryLimits(client, request.authenticatedUser!.id) }))); }
    catch (error) { next(error); }
    finally { client.release(); }
  });

  router.get("/payment-prices", async (request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(CustomerPaymentPricesSchema.parse(await listCustomerPaymentPrices(getPool, request.authenticatedUser!.id)))); }
    catch (error) { next(error); }
  });

  router.get("/websites/:websiteId/subscription", validateRequest({params:z.object({websiteId:z.uuid()})}),async(request,response,next)=>{
    try{const {websiteId}=response.locals.validated?.params as {websiteId:string};const summary=await getWebsiteSubscriptionSummary(request.authenticatedUser!.id,websiteId,getPool);response.set("Cache-Control","private, no-store").status(200).json(makeApiSuccessResponse(WebsiteSubscriptionSummarySchema.parse(summary)));}catch(error){next(error);}
  });
  router.get("/websites/:websiteId/plan-prices", validateRequest({params:z.object({websiteId:z.uuid()})}),async(request,response,next)=>{
    try{const {websiteId}=response.locals.validated?.params as {websiteId:string};response.set("Cache-Control","private, no-store").status(200).json(makeApiSuccessResponse(WebsitePlanPricesSchema.parse(await listWebsitePlanPrices(request.authenticatedUser!.id,websiteId,getPool))));}catch(error){next(error);}
  });
  router.post("/websites/:websiteId/plan-change-requests",requireSessionCsrf,validateRequest({params:z.object({websiteId:z.uuid()}),body:WebsitePlanChangeRequestInputSchema}),async(request,response,next)=>{
    try{const {websiteId}=response.locals.validated?.params as {websiteId:string};const body=response.locals.validated?.body as z.infer<typeof WebsitePlanChangeRequestInputSchema>;const result=await createWebsitePlanChangeRequest({customerId:request.authenticatedUser!.id,websiteId,planKey:body.planKey,billingPeriod:body.billingPeriod,requestType:body.requestType,message:body.message},getPool);response.status(201).json(makeApiSuccessResponse(result,"Website billing request created."));}catch(error){next(error);}
  });
  router.post("/websites/:websiteId/payments",requireSessionCsrf,validateRequest({params:z.object({websiteId:z.uuid()}),body:WebsitePaymentRequestInputSchema}),async(request,response,next)=>{
    try{const {websiteId}=response.locals.validated?.params as {websiteId:string};const body=response.locals.validated?.body as z.infer<typeof WebsitePaymentRequestInputSchema>;const result=await createWebsitePaymentRequest({...body,customerId:request.authenticatedUser!.id,websiteId},getPool);response.status(201).json(makeApiSuccessResponse(result,"Payment submitted for this website."));}catch(error){next(error);}
  });

  router.post("/payments/receipts", requireSessionCsrf, express.raw({ type: () => true, limit: MAX_PAYMENT_RECEIPT_BYTES }), async (request, response, next) => {
    try {
      const contentType = request.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (!contentType || !["image/jpeg", "image/png", "application/octet-stream"].includes(contentType)) throw new ApiError(415, "RECEIPT_TYPE_UNSUPPORTED", "Upload a JPEG or PNG receipt image.");
      if (!Buffer.isBuffer(request.body)) throw new ApiError(400, "RECEIPT_BODY_INVALID", "The receipt image body is missing.");
      const result = await uploadPaymentReceipt(request.authenticatedUser!.id, request.body, receiptStorage, getPool);
      response.status(201).json(makeApiSuccessResponse(PaymentReceiptUploadSchema.parse(result), "Receipt uploaded privately."));
    } catch (error) { next(error); }
  });

  router.get("/payments/receipts/:receiptId", validateRequest({ params: z.object({ receiptId: z.uuid() }) }), async (request, response, next) => {
    try {
      const { receiptId } = response.locals.validated?.params as { receiptId: string };
      const file = await readPaymentReceipt(receiptId, request.authenticatedUser!.id, false, receiptStorage, getPool);
      response.type(file.mediaType).set("Cache-Control", "private, no-store").set("X-Content-Type-Options", "nosniff").set("Content-Disposition", `inline; filename="${receiptId}"`).send(file.bytes);
    } catch (error) { next(error); }
  });

  router.delete("/payments/receipts/:receiptId", requireSessionCsrf, validateRequest({ params: z.object({ receiptId: z.uuid() }) }), async (request, response, next) => {
    try {
      const { receiptId } = response.locals.validated?.params as { receiptId: string };
      const result = await deleteUnsubmittedPaymentReceipt(receiptId, request.authenticatedUser!.id, receiptStorage, getPool);
      response.status(200).json(makeApiSuccessResponse(result, "Temporary receipt removed."));
    } catch (error) { next(error); }
  });

  router.get("/payments", async (request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(CustomerPaymentRequestsSchema.parse(await listCustomerPayments(request.authenticatedUser!.id, getPool)))); }
    catch (error) { next(error); }
  });

  router.post("/payments", requireSessionCsrf, validateRequest({ body: PaymentRequestCreateSchema }), async (request, response, next) => {
    try {
      const body = response.locals.validated?.body as z.infer<typeof PaymentRequestCreateSchema>;
      const result = await createPaymentRequest(body, request.authenticatedUser!.id, getPool);
      response.status(201).json(makeApiSuccessResponse(PaymentRequestSchema.parse(result), "Payment submitted for manual review. Your plan has not changed."));
    } catch (error) { next(error); }
  });

  router.get("/onboarding", async (request, response, next) => {
    try {
      response.status(200).json(makeApiSuccessResponse(await getCustomerOnboarding(request.authenticatedUser!.id, getPool)));
    } catch (error) { next(error); }
  });

  router.patch("/account", requireSessionCsrf, validateRequest({ body: CustomerAccountUpdateInputSchema }), async (request, response, next) => {
    try {
      response.status(200).json(makeApiSuccessResponse(await updateCustomerAccount(
        request.authenticatedUser!.id,
        response.locals.validated?.body,
        getPool,
      ), "Account details updated."));
    } catch (error) { next(error); }
  });

  router.put("/onboarding", requireSessionCsrf, validateRequest({ body: CustomerOnboardingProgressInputSchema }), async (request, response, next) => {
    try {
      const body = response.locals.validated?.body as z.infer<typeof CustomerOnboardingProgressInputSchema>;
      await saveCustomerOnboarding(request.authenticatedUser!.id, body, getPool);
      response.status(200).json(makeApiSuccessResponse(await getCustomerOnboarding(request.authenticatedUser!.id, getPool), "Onboarding progress saved."));
    } catch (error) { next(error); }
  });

  router.get("/guides/:guideKey", validateRequest({ params: z.object({ guideKey: CustomerGuideKeySchema }).strict() }), async (request, response, next) => {
    try {
      const { guideKey } = response.locals.validated?.params as { guideKey: CustomerGuideKey };
      response.status(200).json(makeApiSuccessResponse(await getCustomerGuideProgress(request.authenticatedUser!.id, guideKey, getPool)));
    } catch (error) { next(error); }
  });

  router.put("/guides/:guideKey", requireSessionCsrf, validateRequest({ params: z.object({ guideKey: CustomerGuideKeySchema }).strict(), body: CustomerGuideProgressInputSchema }), async (request, response, next) => {
    try {
      const { guideKey } = response.locals.validated?.params as { guideKey: CustomerGuideKey };
      const state = response.locals.validated?.body as z.infer<typeof CustomerGuideProgressInputSchema>;
      response.status(200).json(makeApiSuccessResponse(await saveCustomerGuideProgress(request.authenticatedUser!.id, guideKey, state, getPool), "Guide progress saved."));
    } catch (error) { next(error); }
  });

  router.get("/onboarding/slug", validateRequest({ query: CustomerSlugQuerySchema }), async (request, response, next) => {
    try {
      const { slug } = response.locals.validated?.query as z.infer<typeof CustomerSlugQuerySchema>;
      response.status(200).json(makeApiSuccessResponse({ slug, available: await isCustomerSlugAvailable(slug, getPool) }));
    } catch (error) { next(error); }
  });

  router.get("/dashboard", async (request, response, next) => {
    try {
      response.status(200).json(makeApiSuccessResponse(await getCustomerDashboard(request.authenticatedUser!.id, getPool)));
    } catch (error) { next(error); }
  });

  router.get("/entitlements", async (request, response, next) => {
    try {
      const resolved = await getCustomerEntitlements(request.authenticatedUser!.id, getPool);
      response.status(200).json(makeApiSuccessResponse(EffectiveCustomerEntitlementsSchema.parse(resolved)));
    } catch (error) { next(error); }
  });

  router.get("/subscription", async (request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(CustomerSubscriptionSummarySchema.parse(await getCustomerSubscriptionSummary(request.authenticatedUser!.id, getPool)))); }
    catch (error) { next(error); }
  });

  router.post("/subscription/test-plan", requireSessionCsrf, validateRequest({body:z.object({}).strict()}), async (request,response,next) => {
    let stage: "activation_service" | "response_schema_validation" = "activation_service";
    try {
        const requestId = typeof response.locals.requestId === "string" ? response.locals.requestId : undefined;
        const activated = await activateTestPlan(request.authenticatedUser!.id,getPool,requestId);
        stage = "response_schema_validation";
        const result = CustomerTestPlanActivationResponseSchema.parse(activated);
      response.set("Cache-Control","no-store").status(201).json(makeApiSuccessResponse(result,"Test Plan is active now. Your ten-minute period started at the recorded activation time."));
    } catch(error) {
      logTestPlanRouteFailure(error, response.locals.requestId, stage);
      next(error);
    }
  });

  router.get("/subscription/history", validateRequest({ query: CustomerSubscriptionHistoryQuerySchema }), async (request, response, next) => {
    let phase: "history_service" | "response_schema_validation" = "history_service";
    try {
      const query = response.locals.validated?.query as z.infer<typeof CustomerSubscriptionHistoryQuerySchema>;
      const history = await listCustomerSubscriptionHistory(request.authenticatedUser!.id, query, getPool);
      phase = "response_schema_validation";
      response.status(200).json(makeApiSuccessResponse(CustomerSubscriptionHistoryResponseSchema.parse(history)));
    } catch (error) {
      logCustomerSubscriptionHistoryFailure(error, response.locals.requestId, phase);
      next(error);
    }
  });

  router.post("/subscription/cancel", requireSessionCsrf, async (request,response,next) => {
    try { response.status(200).json(makeApiSuccessResponse(await cancelCustomerSubscription(request.authenticatedUser!.id,getPool),"Cancellation scheduled for the end of the paid period.")); }
    catch(error) { next(error); }
  });
  router.post("/subscription/reactivate", requireSessionCsrf, async (request,response,next) => {
    try { response.status(200).json(makeApiSuccessResponse(await reactivateCustomerSubscription(request.authenticatedUser!.id,getPool),"Renewal eligibility updated.")); }
    catch(error) { next(error); }
  });
  router.post("/subscription/scheduled-downgrade", requireSessionCsrf, validateRequest({body:z.object({planKey:z.enum(["free","basic"])}).strict()}), async (request,response,next) => {
    try { const {planKey}=response.locals.validated?.body as {planKey:"free"|"basic"}; response.status(200).json(makeApiSuccessResponse(await scheduleCustomerDowngrade(request.authenticatedUser!.id,planKey,getPool),"Downgrade scheduled for paid period end.")); }
    catch(error) { next(error); }
  });
  router.delete("/subscription/scheduled-downgrade", requireSessionCsrf, async (request,response,next) => {
    try { response.status(200).json(makeApiSuccessResponse(await cancelCustomerScheduledDowngrade(request.authenticatedUser!.id,getPool),"Scheduled downgrade updated.")); }
    catch(error) { next(error); }
  });
  router.post("/subscription/billing-period", requireSessionCsrf, validateRequest({body:z.object({billingPeriod:z.enum(["monthly","annual","yearly"])}).strict()}), async (request,response,next) => {
    try { const {billingPeriod}=response.locals.validated?.body as {billingPeriod:"monthly"|"annual"|"yearly"}; response.status(200).json(makeApiSuccessResponse(await changeCustomerBillingPeriod(request.authenticatedUser!.id,billingPeriod,getPool),"Billing period preference updated immediately for your next renewal. Your current subscription period is unchanged.")); }
    catch(error) { next(error); }
  });

  router.get("/plan-change-requests", async (request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(CustomerPlanChangeRequestsSchema.parse({ requests: await listCustomerPlanChangeRequests(request.authenticatedUser!.id, getPool) }))); }
    catch (error) { next(error); }
  });

  router.post("/plan-change-requests", requireSessionCsrf, validateRequest({ body: PlanChangeRequestCreateSchema }), async (request, response, next) => {
    next(new ApiError(409,"WEBSITE_REQUIRED_FOR_BILLING","Select a website before changing or renewing a plan."));
  });

  router.post("/plan-change-requests/:requestId/cancel", requireSessionCsrf, validateRequest({ params: z.object({ requestId: z.uuid() }) }), async (request, response, next) => {
    try { const { requestId } = response.locals.validated?.params as { requestId: string }; response.status(200).json(makeApiSuccessResponse(PlanChangeRequestSchema.parse(await cancelCustomerPlanChangeRequest(request.authenticatedUser!.id, requestId, getPool)), "Plan-change request cancelled.")); }
    catch (error) { next(error); }
  });

  router.post("/websites", requireSessionCsrf, validateRequest({ body: CustomerWebsiteCreationInputSchema }), async (request, response, next) => {
    try {
      const actor = request.authenticatedUser!;
      const body = response.locals.validated?.body as z.infer<typeof CustomerWebsiteCreationInputSchema>;
      const input = CreateWebsiteInputSchema.parse({ slug: body.slug, businessName: body.data.businessName, description: body.data.description, ...(body.catalogTemplateId ? { catalogTemplateId: body.catalogTemplateId } : {}), ...(body.generatedTemplateId ? { generatedTemplateId: body.generatedTemplateId } : {}), ...(body.templateId ? { templateId: body.templateId } : {}) });
      const requestFingerprint = createHash("sha256").update(JSON.stringify({ ...body.data, slug: body.slug, catalogTemplateId: input.catalogTemplateId ?? null, templateId: input.templateId ?? null, generatedTemplateId: input.generatedTemplateId ?? null })).digest("hex");
      const website = await createWebsite(
        input,
        actor.id,
        getPool,
        actor.id,
        async (transaction, customerId) => {
          await assertCustomerWebsiteCreationAllowed(transaction, customerId);
          const prior = await transaction.query<{ website_id: string }>(
            "SELECT website_id FROM public.customer_website_creation_requests WHERE user_id = $1 AND request_fingerprint = $2",
            [customerId, requestFingerprint]);
          const priorWebsiteId = prior.rows[0]?.website_id;
          if (priorWebsiteId) return priorWebsiteId;
          await assertCustomerWebsiteEntitlement(transaction, customerId);
        },
        async (transaction, customerId, websiteId) => {
          await transaction.query(
            `INSERT INTO public.customer_website_creation_requests (user_id, request_fingerprint, website_id)
             VALUES ($1, $2, $3) ON CONFLICT (user_id, request_fingerprint) DO NOTHING`,
            [customerId, requestFingerprint, websiteId]);
          await markCustomerOnboardingComplete(transaction, customerId, websiteId, { ...body.data, slug: body.slug });
        },
        (initialContent) => {
          const shared = SharedWebsiteContentV1Schema.safeParse(initialContent);
          if (shared.success) {
            const contact = { ...shared.data.contact };
            if (body.data.phone) contact.phone = body.data.phone;
            if (body.data.email) contact.email = body.data.email;
            if (body.data.address) contact.address = body.data.address;
            return SharedWebsiteContentV1Schema.parse({ ...shared.data, contact });
          }
          const initial = initialContent as z.infer<typeof CafeWebsiteContentV3Schema>;
          const contact = { ...initial.contact };
          if (body.data.phone) contact.phone = body.data.phone;
          if (body.data.email) contact.email = body.data.email;
          if (body.data.address) contact.address = { ...contact.address, street: body.data.address };
          return CafeWebsiteContentV3Schema.parse({ ...initial, contact });
        },
        undefined,
        { templateStorage: templateMediaStorage, websiteStorage: websiteMediaStorage },
      );
      response.status(201).json(makeApiSuccessResponse(website, "Website created."));
    } catch (error) { next(error); }
  });

  return router;
}
