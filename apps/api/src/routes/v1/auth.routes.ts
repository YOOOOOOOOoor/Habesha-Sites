import { Router } from "express";
import {
  AdminCredentialInputSchema,
  AdminIdentitySchema,
  CustomerRegistrationInputSchema,
  CustomerPasswordResetRequestSchema,
  CustomerPasswordResetCompleteSchema,
  CustomerIdentitySchema,
  InspectOwnerInvitationInputSchema,
  InspectOwnerInvitationResponseSchema,
  AcceptNewOwnerInvitationInputSchema,
  AcceptOwnerInvitationResponseSchema,
  CustomerSessionResponseDataSchema,
  makeApiSuccessResponse,
} from "@habesha/contracts";
import { authenticateAdmin } from "../../auth/adminAuthentication.js";
import { requireAuthenticatedAdmin } from "../../auth/authMiddleware.js";
import { requireAuthenticatedUser, requireSessionCsrf } from "../../auth/authMiddleware.js";
import { authenticateCustomer, registerCustomer } from "../../auth/customerAuthentication.js";
import {
  loginAttemptLimiter,
  LOGIN_RATE_WINDOW_SECONDS,
  type LoginAttemptLimiter,
} from "../../auth/loginRateLimiter.js";
import { isValidSessionCsrfToken, type UserSession } from "../../auth/sessionService.js";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "../../auth/sessionCookie.js";
import {
  createAdminSession,
  createCustomerSession,
  createSessionCsrfToken,
  resolveUserSession,
  revokeAdminSession,
} from "../../auth/sessionService.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { ApiError } from "../../errors/apiError.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { requireHttpsInProduction } from "../../middleware/browserOrigin.js";
import { env } from "../../config/env.js";
import { createCustomerPasswordRecoveryMailer, type CustomerPasswordRecoveryMailer } from "../../auth/passwordRecoveryMailer.js";
import { requestCustomerPasswordReset, resetCustomerPassword } from "../../auth/customerPasswordRecovery.js";
import { getApiDatabasePool } from "../../database/pool.js";
import { activateAdminCustomer } from "../../auth/adminCustomerProvisioning.js";
import { acceptWebsiteOwnerInvitationForExistingCustomer, acceptWebsiteOwnerInvitationForNewCustomer, inspectWebsiteOwnerInvitation } from "../../websites/ownerInvitationService.js";
import { reserveTeamOperationRateLimit } from "../../websites/teamService.js";

interface AuthRouterOptions {
  getPool?: () => Pick<ManagedDatabasePool, "connect">;
  limiter?: LoginAttemptLimiter;
  recoveryMailer?: CustomerPasswordRecoveryMailer;
}

export function createAuthRouter(options: AuthRouterOptions = {}) {
  const router = Router();
  const getPool = options.getPool;
  const limiter = options.limiter ?? loginAttemptLimiter;
  const recoveryMailer = options.recoveryMailer ?? createCustomerPasswordRecoveryMailer();

  router.post("/public/website-owner-invitations/inspect",requireHttpsInProduction,validateRequest({body:InspectOwnerInvitationInputSchema}),async(_request,response,next)=>{
    try{response.set("Cache-Control","no-store").status(200).json(makeApiSuccessResponse(InspectOwnerInvitationResponseSchema.parse(await inspectWebsiteOwnerInvitation(response.locals.validated?.body,getPool??getApiDatabasePool))));}catch(error){next(error);}
  });
  router.post("/customer/website-owner-invitations/accept",requireHttpsInProduction,validateRequest({body:AcceptNewOwnerInvitationInputSchema}),async(request,response,next)=>{
    try{
      const source=request.ip??request.socket.remoteAddress??"unknown";await reserveTeamOperationRateLimit(source,"invitation_accept",getPool??getApiDatabasePool);
      const result=await acceptWebsiteOwnerInvitationForNewCustomer(response.locals.validated?.body,getPool??getApiDatabasePool);
      const session=await createCustomerSession(result.customer.id,getPool??getApiDatabasePool,readSessionCookie(request.headers.cookie));setSessionCookie(response,session.secret,session.expiresAt);
      response.set("Cache-Control","no-store").status(201).json(makeApiSuccessResponse({customer:session.user,csrfToken:createSessionCsrfToken(session),expiresAt:session.expiresAt.toISOString(),websiteId:result.websiteId,websiteName:result.websiteName,accepted:true},"Customer account created and website ownership accepted."));
    }catch(error){next(error);}
  });
  router.post("/customer/website-owner-invitations/accept-authenticated",requireHttpsInProduction,requireAuthenticatedUser(getPool??getApiDatabasePool),requireSessionCsrf,validateRequest({body:InspectOwnerInvitationInputSchema}),async(request,response,next)=>{
    try{
      if(request.authenticatedUser?.platformRole!=="client")throw new ApiError(403,"CUSTOMER_ACCOUNT_REQUIRED","A customer account is required.");
      const source=request.ip??request.socket.remoteAddress??"unknown";await reserveTeamOperationRateLimit(source,"invitation_accept",getPool??getApiDatabasePool);
      const result=await acceptWebsiteOwnerInvitationForExistingCustomer((response.locals.validated?.body as {token:string}).token,request.authenticatedUser.id,getPool??getApiDatabasePool);
      response.set("Cache-Control","no-store").status(200).json(makeApiSuccessResponse(result,"Website ownership invitation accepted."));
    }catch(error){next(error);}
  });

  router.post("/customer/activate", requireHttpsInProduction, validateRequest({ body: CustomerPasswordResetCompleteSchema }), async (_request,response,next)=>{
    try { response.set("Cache-Control","no-store"); const activated=await activateAdminCustomer(response.locals.validated?.body,getPool??getApiDatabasePool); if(!activated)throw new ApiError(400,"ACTIVATION_LINK_INVALID","This activation link is invalid or expired. Ask your administrator to send a replacement."); response.status(200).json(makeApiSuccessResponse({activated:true},"Password set. You can now sign in.")); }
    catch(error){next(error);}
  });

  router.post("/customer/password-reset/request", requireHttpsInProduction, validateRequest({ body: CustomerPasswordResetRequestSchema }), async (request, response, next) => {
    try {
      response.set("Cache-Control", "no-store");
      const input = response.locals.validated?.body as { email: string };
      const sourceAddress = request.ip ?? request.socket.remoteAddress ?? "unknown";
      const decision = await limiter.reserve(input.email, sourceAddress);
      if (!decision.allowed) throw new ApiError(429, "PASSWORD_RESET_RATE_LIMITED", "If this account can request a reset, instructions will be sent when the limit allows.");
      await requestCustomerPasswordReset(input, recoveryMailer, env.CORS_ORIGIN, getPool ?? getApiDatabasePool);
      response.status(202).json(makeApiSuccessResponse({ accepted: true }, "If an active customer account matches that address, password reset instructions will be sent."));
    } catch (error) { next(error); }
  });

  router.post("/customer/password-reset/confirm", requireHttpsInProduction, validateRequest({ body: CustomerPasswordResetCompleteSchema }), async (request, response, next) => {
    try {
      response.set("Cache-Control", "no-store");
      const sourceAddress = request.ip ?? request.socket.remoteAddress ?? "unknown";
      const decision = await limiter.reserve("customer-password-reset-confirmation@example.invalid", sourceAddress);
      if (!decision.allowed) throw new ApiError(429, "PASSWORD_RESET_RATE_LIMITED", "Too many password reset attempts. Try again later.");
      const updated = await resetCustomerPassword(response.locals.validated?.body, getPool ?? getApiDatabasePool);
      if (!updated) throw new ApiError(400, "PASSWORD_RESET_INVALID", "This reset link is invalid or expired. Request another link.");
      response.status(200).json(makeApiSuccessResponse({ reset: true }, "Password updated. Sign in with your new password."));
    } catch (error) { next(error); }
  });

  router.post(
    "/auth/login",
    requireHttpsInProduction,
    validateRequest({ body: AdminCredentialInputSchema }),
    async (request, response, next) => {
      try {
        const credentials = response.locals.validated?.body as { email: string; password: string };
        const sourceAddress = request.ip ?? request.socket.remoteAddress ?? "unknown";
        const decision = await limiter.reserve(credentials.email, sourceAddress);
        if (!decision.allowed || !decision.reservation) {
          response.setHeader("Retry-After", String(LOGIN_RATE_WINDOW_SECONDS));
          throw new ApiError(429, "LOGIN_RATE_LIMITED", "Too many login attempts. Try again later.");
        }

        const result = await authenticateAdmin(credentials, getPool);
        if (!result.authenticated) {
          throw new ApiError(401, result.code, result.message);
        }

        await limiter.clearAfterSuccess(decision.reservation);
        const previousSecret = readSessionCookie(request.headers.cookie);
        const session = await createAdminSession(result.admin.id, getPool, previousSecret);
        setSessionCookie(response, session.secret, session.expiresAt);
        response.status(200).json(makeApiSuccessResponse({
          admin: session.admin,
          csrfToken: createSessionCsrfToken(session),
          expiresAt: session.expiresAt.toISOString(),
        }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post("/customer/register", requireHttpsInProduction, validateRequest({ body: CustomerRegistrationInputSchema }), async (request, response, next) => {
    try {
      const input = response.locals.validated?.body;
      const email = (input as { email: string }).email;
      const sourceAddress = request.ip ?? request.socket.remoteAddress ?? "unknown";
      const decision = await limiter.reserve(email, sourceAddress);
      if (!decision.allowed || !decision.reservation) {
        response.setHeader("Retry-After", String(LOGIN_RATE_WINDOW_SECONDS));
        throw new ApiError(429, "LOGIN_RATE_LIMITED", "Too many account requests. Try again later.");
      }
      const customer = await registerCustomer(input, getPool);
      await limiter.clearAfterSuccess(decision.reservation);
      const session = await createCustomerSession(customer.id, getPool, readSessionCookie(request.headers.cookie));
      setSessionCookie(response, session.secret, session.expiresAt);
      response.status(201).json(makeApiSuccessResponse({ customer, csrfToken: createSessionCsrfToken(session), expiresAt: session.expiresAt.toISOString() }, "Customer account created."));
    } catch (error) { next(error); }
  });

  router.post("/customer/login", requireHttpsInProduction, validateRequest({ body: AdminCredentialInputSchema }), async (request, response, next) => {
    try {
      const credentials = response.locals.validated?.body as { email: string; password: string };
      const sourceAddress = request.ip ?? request.socket.remoteAddress ?? "unknown";
      const decision = await limiter.reserve(credentials.email, sourceAddress);
      if (!decision.allowed || !decision.reservation) {
        response.setHeader("Retry-After", String(LOGIN_RATE_WINDOW_SECONDS));
        throw new ApiError(429, "LOGIN_RATE_LIMITED", "Too many login attempts. Try again later.");
      }
      const result = await authenticateCustomer(credentials, getPool);
      if (!result.authenticated) throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      await limiter.clearAfterSuccess(decision.reservation);
      const session = await createCustomerSession(result.customer.id, getPool, readSessionCookie(request.headers.cookie));
      setSessionCookie(response, session.secret, session.expiresAt);
      response.status(200).json(makeApiSuccessResponse({ customer: result.customer, csrfToken: createSessionCsrfToken(session), expiresAt: session.expiresAt.toISOString() }));
    } catch (error) { next(error); }
  });

  router.get("/customer/me", requireHttpsInProduction, requireAuthenticatedUser(getPool), (request, response) => {
    const session = response.locals.adminSession;
    const customer = request.authenticatedUser;
    if (!session || !customer || customer.platformRole !== "client") throw new ApiError(401, "UNAUTHENTICATED", "Authentication is required.");
    response.status(200).json(makeApiSuccessResponse({
      customer: CustomerIdentitySchema.parse({ id: customer.id, email: customer.email, displayName: customer.displayName, platformRole: "client", createdAt: customer.createdAt }),
      csrfToken: createSessionCsrfToken(session), expiresAt: session.expiresAt.toISOString(),
    }));
  });

  router.post("/customer/logout", requireHttpsInProduction, async (request, response, next) => {
    const secret = readSessionCookie(request.headers.cookie);
    if (!secret) { clearSessionCookie(response); response.status(200).json(makeApiSuccessResponse({ loggedOut: true })); return; }
    try {
      const session = await resolveUserSession(secret, getPool);
      if (session && !requireSessionCsrfValue(request.get("x-csrf-token"), session)) {
        throw new ApiError(403, "CSRF_REJECTED", "The request could not be verified.");
      }
      clearSessionCookie(response);
      await revokeAdminSession(secret, getPool);
      response.status(200).json(makeApiSuccessResponse({ loggedOut: true }));
    } catch (error) { next(error); }
  });

  router.get("/auth/me", requireHttpsInProduction, requireAuthenticatedAdmin(getPool), (request, response) => {
    const session = response.locals.adminSession;
    const admin = request.authenticatedUser;
    if (!session || !admin) throw new ApiError(401, "UNAUTHENTICATED", "Authentication is required.");
    response.status(200).json(makeApiSuccessResponse({
      admin: AdminIdentitySchema.parse(admin),
      csrfToken: createSessionCsrfToken(session),
      expiresAt: session.expiresAt.toISOString(),
    }));
  });

  router.post("/auth/logout", requireHttpsInProduction, async (request, response, next) => {
    const secret = readSessionCookie(request.headers.cookie);
    if (!secret) {
      clearSessionCookie(response);
      response.status(200).json(makeApiSuccessResponse({ loggedOut: true }));
      return;
    }
    try {
      const session = await resolveUserSession(secret, getPool);
      if (session) {
        response.locals.adminSession = session;
        if (!requireSessionCsrfValue(request.get("x-csrf-token"), session)) {
          throw new ApiError(403, "CSRF_REJECTED", "The request could not be verified.");
        }
      }
      clearSessionCookie(response);
      await revokeAdminSession(secret, getPool);
      response.status(200).json(makeApiSuccessResponse({ loggedOut: true }));
    } catch (error) {
      next(error);
    }
  });

  return router;
}

function requireSessionCsrfValue(token: string | undefined, session: UserSession): boolean {
  return isValidSessionCsrfToken(session, token);
}
