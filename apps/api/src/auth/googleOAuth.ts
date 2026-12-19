import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature, type webcrypto } from "node:crypto";
import { z } from "zod";
import { normalizeEmailAddress, type CustomerIdentity, CustomerIdentitySchema } from "@habesha/contracts";
import { env, type GoogleOAuthSettings } from "../config/env.js";
import type { ManagedDatabasePool } from "../database/pool.js";
import { getApiDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { createRandomDummyPassword, hashAdminPassword } from "./passwordHasher.js";
import { insertSelfRegisteredCustomer, isDuplicateCustomerEmail } from "./customerAuthentication.js";

/**
 * Customer "Continue with Google": the server-side OAuth 2.0 authorization code flow with PKCE (S256),
 * a state value and an OpenID nonce. The browser never loads Google code; it only follows redirects.
 * The flow's secrets travel in a short-lived, HMAC-signed, httpOnly SameSite=Lax cookie.
 */

const AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const JWKS_ENDPOINT = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
export const GOOGLE_FLOW_TTL_SECONDS = 600;
const CLOCK_SKEW_SECONDS = 60;

export type GoogleSignInIntent = "login" | "register";
export type GoogleSignInError = "google_cancelled" | "google_state" | "google_failed" | "google_unverified" | "google_suspended"
  | "google_not_customer" | "google_activation_pending" | "google_already_linked" | "google_unavailable";

// ---------- PKCE, state and the flow cookie ----------

const randomToken = () => randomBytes(32).toString("base64url");
export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier, "ascii").digest("base64url");

export interface GoogleFlow { state: string; codeVerifier: string; nonce: string; intent: GoogleSignInIntent; expiresAt: number; }

export function createGoogleFlow(intent: GoogleSignInIntent, now = Date.now()): GoogleFlow {
  return { state: randomToken(), codeVerifier: randomToken(), nonce: randomToken(), intent, expiresAt: now + GOOGLE_FLOW_TTL_SECONDS * 1000 };
}

export const GOOGLE_FLOW_COOKIE_NAME = env.NODE_ENV === "production" ? "__Host-habesha_google_oauth" : "habesha_google_oauth";
// Without SESSION_SECRET (development only) flows are signed with a per-process key: a restart only cancels flows in progress.
const flowSigningKey = env.SESSION_SECRET ? `google-oauth-flow:${env.SESSION_SECRET}` : randomBytes(32);
const sign = (payload: string) => createHmac("sha256", flowSigningKey).update(payload).digest("base64url");

const FlowSchema = z.object({ s: z.string().min(43).max(64), v: z.string().min(43).max(128), n: z.string().min(43).max(64), i: z.enum(["login", "register"]), e: z.number().int() }).strict();

export function serializeGoogleFlowCookie(flow: GoogleFlow): string {
  const payload = Buffer.from(JSON.stringify({ s: flow.state, v: flow.codeVerifier, n: flow.nonce, i: flow.intent, e: flow.expiresAt })).toString("base64url");
  return [
    `${GOOGLE_FLOW_COOKIE_NAME}=${payload}.${sign(payload)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${GOOGLE_FLOW_TTL_SECONDS}`,
    ...(env.NODE_ENV === "production" ? ["Secure"] : []),
  ].join("; ");
}

export function clearGoogleFlowCookie(): string {
  return [`${GOOGLE_FLOW_COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0", ...(env.NODE_ENV === "production" ? ["Secure"] : [])].join("; ");
}

/** The flow bound to this browser, if its cookie is present, untampered and not expired. */
export function readGoogleFlowCookie(cookieHeader: string | undefined, now = Date.now()): GoogleFlow | undefined {
  const values = (cookieHeader ?? "").split(";").map((part) => part.trim()).filter((part) => part.startsWith(`${GOOGLE_FLOW_COOKIE_NAME}=`));
  if (values.length !== 1) return undefined;
  const [payload, signature, extra] = values[0].slice(GOOGLE_FLOW_COOKIE_NAME.length + 1).split(".");
  if (!payload || !signature || extra !== undefined) return undefined;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;
  try {
    const parsed = FlowSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    if (parsed.e <= now) return undefined;
    return { state: parsed.s, codeVerifier: parsed.v, nonce: parsed.n, intent: parsed.i, expiresAt: parsed.e };
  } catch { return undefined; }
}

export function statesMatch(expected: string, given: unknown): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------- Talking to Google ----------

export interface GoogleIdentityClaims { subject: string; email: string; emailVerified: boolean; name?: string; }

/** Exchanges an authorization code (with its PKCE verifier) for verified identity claims. Tests replace it. */
export interface GoogleIdentityProvider {
  authorizationUrl(input: { state: string; codeChallenge: string; nonce: string; redirectUri: string; clientId: string }): string;
  exchangeCode(input: { code: string; codeVerifier: string; nonce: string; settings: GoogleOAuthSettings }): Promise<GoogleIdentityClaims>;
}

export function googleAuthorizationUrl(input: { state: string; codeChallenge: string; nonce: string; redirectUri: string; clientId: string }): string {
  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: input.clientId, redirect_uri: input.redirectUri, response_type: "code", scope: "openid email profile",
    state: input.state, code_challenge: input.codeChallenge, code_challenge_method: "S256", nonce: input.nonce, prompt: "select_account",
  }).toString();
  return url.toString();
}

type Jwk = webcrypto.JsonWebKey & { kid?: string; alg?: string; use?: string };
type KeySource = () => Promise<Jwk[]>;
let cachedKeys: { keys: Jwk[]; expiresAt: number } | undefined;

async function fetchGoogleSigningKeys(): Promise<Jwk[]> {
  if (cachedKeys && cachedKeys.expiresAt > Date.now()) return cachedKeys.keys;
  const response = await fetch(JWKS_ENDPOINT, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Google signing keys request failed with ${response.status}.`);
  const body = await response.json() as { keys?: Jwk[] };
  if (!Array.isArray(body.keys)) throw new Error("Google signing keys response was invalid.");
  const maxAge = Number(/max-age=(\d+)/u.exec(response.headers.get("cache-control") ?? "")?.[1] ?? 3600);
  cachedKeys = { keys: body.keys, expiresAt: Date.now() + Math.min(Math.max(maxAge, 60), 86_400) * 1000 };
  return body.keys;
}

const IdTokenHeaderSchema = z.object({ alg: z.literal("RS256"), kid: z.string().min(1) }).passthrough();
const IdTokenPayloadSchema = z.object({
  iss: z.string(), aud: z.union([z.string(), z.array(z.string())]), azp: z.string().optional(), sub: z.string().min(1).max(255),
  exp: z.number(), iat: z.number(), nonce: z.string().optional(), email: z.string().optional(), email_verified: z.unknown().optional(), name: z.string().optional(),
}).passthrough();

export class GoogleIdTokenError extends Error {}

/**
 * Verifies a Google ID token: RS256 signature against Google's published keys, issuer, audience
 * (this client), expiry and issue time with a minute of clock skew, and the nonce this flow sent.
 */
export async function verifyGoogleIdToken(idToken: string, options: { clientId: string; nonce: string; now?: number; keys?: KeySource }): Promise<GoogleIdentityClaims> {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new GoogleIdTokenError("The ID token is malformed.");
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  let header: z.infer<typeof IdTokenHeaderSchema>;
  let payload: z.infer<typeof IdTokenPayloadSchema>;
  try {
    header = IdTokenHeaderSchema.parse(JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")));
    payload = IdTokenPayloadSchema.parse(JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")));
  } catch { throw new GoogleIdTokenError("The ID token is malformed."); }
  const jwk = (await (options.keys ?? fetchGoogleSigningKeys)()).find((key) => key.kid === header.kid);
  if (!jwk) throw new GoogleIdTokenError("The ID token was signed with an unknown key.");
  const signed = verifySignature("RSA-SHA256", Buffer.from(`${encodedHeader}.${encodedPayload}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(encodedSignature, "base64url"));
  if (!signed) throw new GoogleIdTokenError("The ID token signature is invalid.");
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  if (!GOOGLE_ISSUERS.has(payload.iss)) throw new GoogleIdTokenError("The ID token issuer is not Google.");
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(options.clientId) || (audiences.length > 1 && payload.azp !== options.clientId)) throw new GoogleIdTokenError("The ID token is for another client.");
  if (payload.exp + CLOCK_SKEW_SECONDS <= now) throw new GoogleIdTokenError("The ID token has expired.");
  if (payload.iat - CLOCK_SKEW_SECONDS > now) throw new GoogleIdTokenError("The ID token was issued in the future.");
  if (payload.nonce === undefined || !statesMatch(options.nonce, payload.nonce)) throw new GoogleIdTokenError("The ID token nonce does not match this sign-in.");
  const email = z.email().max(254).safeParse(payload.email?.trim());
  if (!email.success) throw new GoogleIdTokenError("The ID token has no usable email address.");
  return { subject: payload.sub, email: email.data, emailVerified: payload.email_verified === true, ...(payload.name?.trim() ? { name: payload.name.trim() } : {}) };
}

export const googleIdentityProvider: GoogleIdentityProvider = {
  authorizationUrl: googleAuthorizationUrl,
  async exchangeCode({ code, codeVerifier, nonce, settings }) {
    const response = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ code, code_verifier: codeVerifier, client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: settings.redirectUri, grant_type: "authorization_code" }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => ({})) as { id_token?: unknown };
    if (!response.ok || typeof body.id_token !== "string") throw new GoogleIdTokenError(`Google token exchange failed with ${response.status}.`);
    return verifyGoogleIdToken(body.id_token, { clientId: settings.clientId, nonce });
  },
};

// ---------- Linking and creating customer accounts ----------

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
interface AccountRow { id: string; email: string; display_name: string; platform_role: string; is_active: boolean; created_at: Date | string; activation_state: string | null; }
export type GoogleSignInResult = { ok: true; customer: CustomerIdentity; created: boolean } | { ok: false; error: GoogleSignInError };

const ACCOUNT_COLUMNS = "u.id,u.email,u.display_name,u.platform_role,u.is_active,u.created_at,lifecycle.activation_state";

function refuse(account: AccountRow): GoogleSignInError | undefined {
  if (account.platform_role !== "client") return "google_not_customer";
  if (account.activation_state === "invited") return "google_activation_pending";
  if (!account.is_active) return "google_suspended";
  return undefined;
}

const identity = (account: AccountRow): CustomerIdentity => CustomerIdentitySchema.parse({
  id: account.id, email: account.email, displayName: account.display_name, platformRole: "client", createdAt: new Date(account.created_at).toISOString(),
});

function displayNameFor(claims: GoogleIdentityClaims): string {
  const name = claims.name?.replace(/\s+/gu, " ").trim().slice(0, 120);
  return name || claims.email.split("@")[0].slice(0, 120) || "Customer";
}

/**
 * Signs a verified Google identity in. A linked identity signs in its customer; otherwise the customer with
 * the same (verified) email is linked; otherwise a customer is created through the same path as email
 * sign-up, with an unusable random password (the password reset flow can set a real one later).
 * Administrator accounts are never signed in or linked here.
 */
export async function signInWithGoogle(claims: GoogleIdentityClaims, getPool: GetPool = getApiDatabasePool): Promise<GoogleSignInResult> {
  if (!claims.emailVerified) return { ok: false, error: "google_unverified" };
  const email = normalizeEmailAddress(claims.email);
  const unusablePasswordHash = await hashAdminPassword(createRandomDummyPassword());
  const attempt = () => withTransaction(async (tx): Promise<GoogleSignInResult> => {
    const linked = await tx.query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS} FROM public.customer_identity_providers AS provider
       JOIN public.users AS u ON u.id = provider.customer_id
       LEFT JOIN public.customer_lifecycles AS lifecycle ON lifecycle.customer_id = u.id
       WHERE provider.provider = 'google' AND provider.provider_subject = $1 FOR UPDATE OF provider`, [claims.subject]);
    if (linked.rows[0]) {
      const refused = refuse(linked.rows[0]);
      if (refused) return { ok: false, error: refused };
      await tx.query(
        `UPDATE public.customer_identity_providers SET email = $2, last_sign_in_at = clock_timestamp(), updated_at = clock_timestamp()
         WHERE provider = 'google' AND provider_subject = $1`, [claims.subject, email]);
      return { ok: true, customer: identity(linked.rows[0]), created: false };
    }
    const existing = await tx.query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS} FROM public.users AS u
       LEFT JOIN public.customer_lifecycles AS lifecycle ON lifecycle.customer_id = u.id
       WHERE lower(btrim(u.email)) = $1 LIMIT 1 FOR UPDATE OF u`, [email]);
    if (existing.rows[0]) {
      const refused = refuse(existing.rows[0]);
      if (refused) return { ok: false, error: refused };
      const inserted = await tx.query(
        `INSERT INTO public.customer_identity_providers (customer_id, provider, provider_subject, email)
         VALUES ($1, 'google', $2, $3) ON CONFLICT DO NOTHING`, [existing.rows[0].id, claims.subject, email]);
      if (inserted.rowCount !== 1) return { ok: false, error: "google_already_linked" };
      return { ok: true, customer: identity(existing.rows[0]), created: false };
    }
    const customer = await insertSelfRegisteredCustomer(tx, { email, displayName: displayNameFor(claims), passwordHash: unusablePasswordHash });
    await tx.query(
      `INSERT INTO public.customer_identity_providers (customer_id, provider, provider_subject, email)
       VALUES ($1, 'google', $2, $3)`, [customer.id, claims.subject, email]);
    return { ok: true, customer, created: true };
  }, getPool);
  try { return await attempt(); }
  catch (error) {
    // Another request created this email (or linked this identity) at the same moment: the retry links or signs in.
    if (isDuplicateCustomerEmail(error) || (error as { code?: string })?.code === "23505") return attempt();
    throw error;
  }
}
