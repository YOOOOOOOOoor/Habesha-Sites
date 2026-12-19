import { Router, type Response } from "express";
import { z } from "zod";
import { makeApiSuccessResponse } from "@habesha/contracts";
import { env, type GoogleOAuthSettings } from "../../config/env.js";
import type { ManagedDatabasePool } from "../../database/pool.js";
import { getApiDatabasePool } from "../../database/pool.js";
import { requireHttpsInProduction } from "../../middleware/browserOrigin.js";
import { createCustomerSession } from "../../auth/sessionService.js";
import { readSessionCookie, setSessionCookie } from "../../auth/sessionCookie.js";
import {
  clearGoogleFlowCookie,
  createGoogleFlow,
  googleIdentityProvider,
  pkceChallenge,
  readGoogleFlowCookie,
  serializeGoogleFlowCookie,
  signInWithGoogle,
  statesMatch,
  type GoogleIdentityProvider,
  type GoogleSignInError,
} from "../../auth/googleOAuth.js";

export interface GoogleSignInOptions {
  /** null disables Google sign-in; undefined uses GOOGLE_OAUTH_* from the environment. */
  settings?: GoogleOAuthSettings | null;
  provider?: GoogleIdentityProvider;
}

const StartQuerySchema = z.object({ intent: z.enum(["login", "register"]).optional() });

/**
 * GET /auth/providers         which sign-in methods the customer pages offer
 * GET /auth/google/start      sets the flow cookie, redirects to Google's consent screen
 * GET /auth/google/callback   Google returns here; signs the customer in and redirects to the app
 * Every outcome is a redirect to the app's /login or /register page; errors travel as ?error=<code>.
 */
export function createGoogleAuthRouter(getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool, options: GoogleSignInOptions = {}) {
  const router = Router();
  const settings = options.settings === undefined ? env.GOOGLE_OAUTH : options.settings ?? undefined;
  const provider = options.provider ?? googleIdentityProvider;
  const appOrigin = settings?.redirectOrigin ?? env.CORS_ORIGIN;
  const toApp = (response: Response, path: "/login" | "/register", error?: GoogleSignInError) => {
    response.set("Cache-Control", "no-store").redirect(303, `${appOrigin}${path}${error ? `?error=${error}` : ""}`);
  };

  router.get("/auth/providers", (_request, response) => {
    response.set("Cache-Control", "no-store").status(200).json(makeApiSuccessResponse({ google: Boolean(settings) }));
  });

  router.get("/auth/google/start", requireHttpsInProduction, (request, response) => {
    if (!settings) { toApp(response, "/login", "google_unavailable"); return; }
    const intent = StartQuerySchema.safeParse(request.query).data?.intent ?? "login";
    const flow = createGoogleFlow(intent);
    response.append("Set-Cookie", serializeGoogleFlowCookie(flow));
    response.set("Cache-Control", "no-store").redirect(303, provider.authorizationUrl({
      clientId: settings.clientId, redirectUri: settings.redirectUri, state: flow.state, codeChallenge: pkceChallenge(flow.codeVerifier), nonce: flow.nonce,
    }));
  });

  router.get("/auth/google/callback", requireHttpsInProduction, async (request, response, next) => {
    // The flow cookie is single-use: cleared whatever happens next.
    const flow = readGoogleFlowCookie(request.headers.cookie);
    response.append("Set-Cookie", clearGoogleFlowCookie());
    try {
      if (!settings) { toApp(response, "/login", "google_unavailable"); return; }
      const query = request.query as Record<string, unknown>;
      if (!flow || !statesMatch(flow.state, query.state)) { toApp(response, "/login", "google_state"); return; }
      if (typeof query.error === "string") { toApp(response, "/login", query.error === "access_denied" ? "google_cancelled" : "google_failed"); return; }
      if (typeof query.code !== "string" || query.code.length < 10 || query.code.length > 2048) { toApp(response, "/login", "google_failed"); return; }
      let claims;
      try {
        claims = await provider.exchangeCode({ code: query.code, codeVerifier: flow.codeVerifier, nonce: flow.nonce, settings });
      } catch (error) {
        console.warn(JSON.stringify({ event: "google_sign_in_exchange_failed", requestId: response.locals.requestId, message: error instanceof Error ? error.message : "unknown" }));
        toApp(response, "/login", "google_failed");
        return;
      }
      const result = await signInWithGoogle(claims, getPool);
      if (!result.ok) { toApp(response, "/login", result.error); return; }
      const session = await createCustomerSession(result.customer.id, getPool, readSessionCookie(request.headers.cookie));
      setSessionCookie(response, session.secret, session.expiresAt);
      toApp(response, flow.intent === "register" ? "/register" : "/login");
    } catch (error) { next(error); }
  });

  return router;
}
