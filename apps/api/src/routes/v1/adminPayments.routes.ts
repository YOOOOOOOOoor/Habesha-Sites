import { Router } from "express";
import { z } from "zod";
import { AdminPaymentRequestSchema, AdminPaymentRequestsSchema, AdminPaymentRequestQuerySchema, PaymentAccountUpdateSchema, PaymentAccountsSchema, PaymentMethodSchema, PaymentReviewSchema, makeApiSuccessResponse } from "@habesha/contracts";
import { requireAuthenticatedAdmin, requireSessionCsrf } from "../../auth/authMiddleware.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { ApiError } from "../../errors/apiError.js";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { createConfiguredMediaStorage } from "../../media/configuredMediaStorage.js";
import { getAdminPaymentRequest, listAdminPaymentAccounts, listAdminPayments, readPaymentReceipt, reviewPaymentRequest, savePaymentAccount, recordAdminWebsiteCashPayment, normalizeCashPaymentDate } from "../../subscriptions/paymentService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

const CashPaymentDateSchema = z.iso.datetime({ offset: true }).refine(value => normalizeCashPaymentDate(value) !== null, "Use a valid ISO timestamp with at most six fractional-second digits and an offset no greater than 14:00.");
export const AdminCashPaymentBodySchema = z.object({
  idempotencyKey: z.uuid(), websiteId:z.uuid(),customerId: z.uuid(), planKey: z.enum(["free", "basic", "premium"]), priceId: z.uuid(),
  amount: z.number().positive().max(9_999_999_999.99), currency: z.string().regex(/^[A-Z]{3}$/u), paidAt: CashPaymentDateSchema.nullish(),
  reference: z.string().trim().max(200).optional(), note: z.string().trim().max(1000).optional(),
}).strict();

export function createAdminPaymentsRouter(getPool: GetPool, storage: MediaStorage = createConfiguredMediaStorage("media")) {
  const router = Router();
  router.use(requireAuthenticatedAdmin(getPool));

  router.get("/accounts", async (_request, response, next) => {
    try { response.status(200).json(makeApiSuccessResponse(PaymentAccountsSchema.parse(await listAdminPaymentAccounts(getPool)))); }
    catch (error) { next(error); }
  });

  router.post("/cash",requireSessionCsrf,validateRequest({body:AdminCashPaymentBodySchema}),async(request,response,next)=>{
    try{const body=response.locals.validated?.body as {idempotencyKey:string;websiteId:string;customerId:string;planKey:"free"|"basic"|"premium";priceId:string;amount:number;currency:string;paidAt?:string|null;reference?:string;note?:string};
      const result=await recordAdminWebsiteCashPayment(body,request.authenticatedUser!.id,getPool);
      response.status(201).json(makeApiSuccessResponse(result,"Website cash payment recorded and subscription activated."));
    }catch(error){next(error);}
  });

  router.put("/accounts/:method", requireSessionCsrf, validateRequest({ params: z.object({ method: PaymentMethodSchema }), body: PaymentAccountUpdateSchema }), async (request, response, next) => {
    try {
      const { method } = response.locals.validated?.params as { method: "cbe" | "telebirr" };
      const body = response.locals.validated?.body as z.infer<typeof PaymentAccountUpdateSchema>;
      if (method !== body.method) throw new ApiError(422, "PAYMENT_METHOD_MISMATCH", "The payment method path and body must match.");
      const result = await savePaymentAccount(body, request.authenticatedUser!.id, getPool);
      response.status(200).json(makeApiSuccessResponse(result, "Payment instructions updated."));
    } catch (error) { next(error); }
  });

  router.get("/requests", validateRequest({ query: AdminPaymentRequestQuerySchema }), async (_request, response, next) => {
    try {
      const query = response.locals.validated?.query as z.infer<typeof AdminPaymentRequestQuerySchema>;
      response.status(200).json(makeApiSuccessResponse(AdminPaymentRequestsSchema.parse(await listAdminPayments(query, getPool))));
    } catch (error) { next(error); }
  });

  router.get("/requests/:paymentId", validateRequest({ params: z.object({ paymentId: z.uuid() }) }), async (_request, response, next) => {
    try {
      const { paymentId } = response.locals.validated?.params as { paymentId: string };
      response.status(200).json(makeApiSuccessResponse(AdminPaymentRequestSchema.parse(await getAdminPaymentRequest(paymentId, getPool))));
    } catch (error) { next(error); }
  });

  router.get("/requests/:paymentId/receipt", validateRequest({ params: z.object({ paymentId: z.uuid() }) }), async (_request, response, next) => {
    try {
      const { paymentId } = response.locals.validated?.params as { paymentId: string };
      const payment = await getAdminPaymentRequest(paymentId, getPool);
      const file = await readPaymentReceipt(payment.receiptId, payment.customerId, true, storage, getPool);
      response.type(file.mediaType).set("Cache-Control", "private, no-store").set("X-Content-Type-Options", "nosniff").set("Content-Disposition", `inline; filename="${payment.receiptId}"`).send(file.bytes);
    } catch (error) { next(error); }
  });

  router.post("/requests/:paymentId/review", requireSessionCsrf, validateRequest({ params: z.object({ paymentId: z.uuid() }), body: PaymentReviewSchema }), async (request, response, next) => {
    try {
      const { paymentId } = response.locals.validated?.params as { paymentId: string };
      const body = response.locals.validated?.body as z.infer<typeof PaymentReviewSchema>;
      const result = await reviewPaymentRequest(paymentId, request.authenticatedUser!.id, body.decision, body.reason, getPool);
      response.status(200).json(makeApiSuccessResponse(result, body.decision === "approve" ? "Payment approved and plan activated." : "Payment rejected."));
    } catch (error) { next(error); }
  });

  return router;
}
