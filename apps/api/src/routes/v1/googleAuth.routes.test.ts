import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign as signData } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Express } from "express";
import type { QueryResult } from "pg";
import { createApp } from "../../app.js";
import { readGoogleOAuthSettings, type GoogleOAuthSettings } from "../../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import { createClientAppRouter } from "../../publicSites/clientApp.js";
import {
  GOOGLE_FLOW_COOKIE_NAME,
  pkceChallenge,
  verifyGoogleIdToken,
  type GoogleIdentityClaims,
  type GoogleIdentityProvider,
} from "../../auth/googleOAuth.js";

const settings: GoogleOAuthSettings = {
  clientId: "123456789-abcdefgh12345678.apps.googleusercontent.com",
  clientSecret: "test-client-secret-value",
  redirectOrigin: "http://localhost:4173",
  redirectUri: "http://localhost:4173/api/v1/auth/google/callback",
};

type User = { id: string; email: string; display_name: string; password_hash: string; platform_role: string; is_active: boolean; created_at: Date; activation_state: string | null };
type Identity = { customer_id: string; provider_subject: string; email: string };
const rows = <Row>(list: unknown[]) => ({ rows: list, rowCount: list.length }) as unknown as QueryResult<Row extends Record<string, unknown> ? Row : never>;
const sessionHash = (secret: string) => createHash("sha256").update(secret, "utf8").digest("hex");

/** An in-memory database for the queries Google sign-in, sessions and the admin page check make. */
function makeDatabase() {
  const users = new Map<string, User>();
  const identities: Identity[] = [];
  const sessions = new Map<string, { id: string; userId: string; expiresAt: Date; createdAt: Date }>();
  const statements: string[] = [];
  const account = (user: User) => ({ ...user });
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      statements.push(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return rows<Row>([]);
      if (sql.includes("FROM public.customer_identity_providers AS provider")) {
        const link = identities.find((entry) => entry.provider_subject === values[0]);
        const user = link ? users.get(link.customer_id) : undefined;
        return rows<Row>(user ? [account(user)] : []);
      }
      if (sql.includes("FROM public.users AS u") && sql.includes("lower(btrim(u.email))")) {
        const user = [...users.values()].find((candidate) => candidate.email.trim().toLowerCase() === values[0]);
        return rows<Row>(user ? [account(user)] : []);
      }
      if (sql.startsWith("INSERT INTO public.users")) {
        const [id, email, password_hash, display_name] = values as string[];
        if ([...users.values()].some((user) => user.email === email)) throw Object.assign(new Error("duplicate"), { code: "23505", constraint: "users_email_normalized_unique_idx" });
        const user: User = { id, email, password_hash, display_name, platform_role: "client", is_active: true, created_at: new Date("2026-12-19T00:00:00Z"), activation_state: "not_required" };
        users.set(id, user);
        return rows<Row>([user]);
      }
      if (sql.includes("FROM public.customer_plan_assignments")) return rows<Row>([{ plan_key: "legacy_free" }]);
      if (sql.startsWith("INSERT INTO public.customer_identity_providers")) {
        const [customerId, subject, email] = values as string[];
        if (identities.some((entry) => entry.provider_subject === subject || entry.customer_id === customerId)) {
          if (sql.includes("ON CONFLICT DO NOTHING")) return rows<Row>([]);
          throw Object.assign(new Error("duplicate"), { code: "23505" });
        }
        identities.push({ customer_id: customerId, provider_subject: subject, email });
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.customer_identity_providers")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id, email, display_name, created_at FROM public.users")) {
        const user = users.get(String(values[0]));
        return rows<Row>(user && user.platform_role === "client" && user.is_active ? [user] : []);
      }
      if (sql.startsWith("INSERT INTO public.user_sessions")) {
        const [id, userId, secretHash] = values as string[];
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + 86_400_000);
        sessions.set(secretHash, { id, userId, expiresAt, createdAt });
        return rows<Row>([{ expires_at: expiresAt, created_at: createdAt }]);
      }
      if (sql.startsWith("WITH touched AS")) {
        const session = sessions.get(String(values[0]));
        const user = session ? users.get(session.userId) : undefined;
        return rows<Row>(session && user?.is_active ? [{ id: session.id, secret_hash: values[0], expires_at: session.expiresAt, created_at: session.createdAt, last_seen_at: session.createdAt, user_id: user.id, email: user.email, display_name: user.display_name, platform_role: user.platform_role, account_created_at: user.created_at }] : []);
      }
      if (sql.startsWith("UPDATE public.user_sessions")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected query: ${sql}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const addUser = (user: Partial<User> & { email: string }) => {
    const created: User = { id: crypto.randomUUID(), display_name: "Existing", password_hash: "hash", platform_role: "client", is_active: true, created_at: new Date("2026-01-01T00:00:00Z"), activation_state: "not_required", ...user };
    users.set(created.id, created);
    return created;
  };
  const addSession = (userId: string) => {
    const secret = randomBytes(32).toString("base64url");
    sessions.set(sessionHash(secret), { id: crypto.randomUUID(), userId, expiresAt: new Date(Date.now() + 86_400_000), createdAt: new Date() });
    return secret;
  };
  return { pool, users, identities, sessions, statements, addUser, addSession };
}

/** A stand-in for Google: it remembers the PKCE challenge each code was issued for, as Google does. */
function makeFakeGoogle() {
  const codes = new Map<string, { challenge: string; nonce: string; claims: Omit<GoogleIdentityClaims, never> }>();
  const provider: GoogleIdentityProvider = {
    authorizationUrl: ({ state, codeChallenge, nonce, clientId, redirectUri }) => `https://accounts.google.test/auth?${new URLSearchParams({ state, code_challenge: codeChallenge, code_challenge_method: "S256", nonce, client_id: clientId, redirect_uri: redirectUri })}`,
    async exchangeCode({ code, codeVerifier, nonce }) {
      const issued = codes.get(code);
      if (!issued) throw new Error("invalid_grant");
      if (pkceChallenge(codeVerifier) !== issued.challenge) throw new Error("invalid_grant: code_verifier does not match");
      if (nonce !== issued.nonce) throw new Error("nonce mismatch");
      return issued.claims;
    },
  };
  const issue = (authorizationUrl: string, claims: GoogleIdentityClaims) => {
    const url = new URL(authorizationUrl);
    const code = `code-${randomBytes(12).toString("hex")}`;
    codes.set(code, { challenge: url.searchParams.get("code_challenge") ?? "", nonce: url.searchParams.get("nonce") ?? "", claims });
    return code;
  };
  return { provider, issue };
}

async function withServer(app: Express, run: (base: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address === "object");
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { server.close(); await once(server, "close"); }
}

function makeApp(options: { google?: GoogleOAuthSettings | null; clientAppRouter?: Parameters<typeof createApp>[0] extends infer O ? O extends { clientAppRouter?: infer R } ? R : never : never } = {}) {
  const database = makeDatabase();
  const google = makeFakeGoogle();
  const app = createApp({
    databasePoolProvider: () => database.pool,
    trustedProxyCidrs: [],
    googleSignIn: { settings: options.google === undefined ? settings : options.google, provider: google.provider },
    ...(options.clientAppRouter ? { clientAppRouter: options.clientAppRouter } : {}),
  });
  return { app, database, google };
}

const flowCookie = (response: Response) => response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${GOOGLE_FLOW_COOKIE_NAME}=`));
const cookiePair = (setCookie: string | undefined) => setCookie?.split(";")[0] ?? "";

async function startFlow(base: string, intent: "login" | "register" = "login") {
  const response = await fetch(`${base}/api/v1/auth/google/start?intent=${intent}`, { redirect: "manual" });
  assert.equal(response.status, 303);
  const location = response.headers.get("location") ?? "";
  return { location, cookie: cookiePair(flowCookie(response)), setCookie: flowCookie(response), state: new URL(location).searchParams.get("state") ?? "" };
}

async function callback(base: string, query: Record<string, string>, cookie: string) {
  const response = await fetch(`${base}/api/v1/auth/google/callback?${new URLSearchParams(query)}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
  return { response, location: response.headers.get("location"), sessionCookie: response.headers.getSetCookie().find((value) => value.startsWith("habesha_session=")) };
}

const claims = (overrides: Partial<GoogleIdentityClaims> = {}): GoogleIdentityClaims => ({ subject: "google-subject-1", email: "new.customer@example.test", emailVerified: true, name: "New Customer", ...overrides });

test("the sign-in providers endpoint reports Google only when it is configured (the button is hidden otherwise)", async () => {
  await withServer(makeApp().app, async (base) => {
    assert.deepEqual((await (await fetch(`${base}/api/v1/auth/providers`)).json()).data, { google: true });
  });
  await withServer(makeApp({ google: null }).app, async (base) => {
    assert.deepEqual((await (await fetch(`${base}/api/v1/auth/providers`)).json()).data, { google: false });
    const start = await fetch(`${base}/api/v1/auth/google/start`, { redirect: "manual" });
    assert.equal(start.headers.get("location"), "http://localhost:4173/login?error=google_unavailable");
  });
});

test("starting Google sign-in sets a short-lived httpOnly Lax flow cookie and asks Google for an S256 PKCE code", async () => {
  await withServer(makeApp().app, async (base) => {
    const { location, setCookie, state } = await startFlow(base, "register");
    const url = new URL(location);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.match(url.searchParams.get("code_challenge") ?? "", /^[A-Za-z0-9_-]{43}$/u);
    assert.match(state, /^[A-Za-z0-9_-]{43}$/u);
    assert.equal(url.searchParams.get("client_id"), settings.clientId);
    assert.equal(url.searchParams.get("redirect_uri"), settings.redirectUri);
    assert.ok(setCookie);
    assert.match(setCookie, /; HttpOnly/u);
    assert.match(setCookie, /; SameSite=Lax/u);
    assert.match(setCookie, /; Max-Age=600/u);
    assert.doesNotMatch(setCookie, new RegExp(state), "the state is signed into the cookie, not stored in the clear beside it");
  });
});

test("a callback whose state does not match the flow cookie, or has no cookie, is rejected before any code exchange", async () => {
  const { app, google, database } = makeApp();
  await withServer(app, async (base) => {
    const flow = await startFlow(base);
    const code = google.issue(flow.location, claims());
    const wrongState = await callback(base, { state: "x".repeat(43), code }, flow.cookie);
    assert.equal(wrongState.location, "http://localhost:4173/login?error=google_state");
    assert.equal(wrongState.sessionCookie, undefined);
    const noCookie = await callback(base, { state: flow.state, code }, "");
    assert.equal(noCookie.location, "http://localhost:4173/login?error=google_state");
    const tampered = flow.cookie.replace(/.(\.[^.]+)$/u, (match, signature) => `${match[0] === "A" ? "B" : "A"}${signature}`);
    assert.equal((await callback(base, { state: flow.state, code }, tampered)).location, "http://localhost:4173/login?error=google_state");
    assert.equal(database.users.size, 0);
  });
});

test("a code issued for another flow's PKCE challenge is rejected (the verifier is bound to this browser's flow)", async () => {
  const { app, google, database } = makeApp();
  await withServer(app, async (base) => {
    const victim = await startFlow(base);
    const attacker = await startFlow(base);
    const attackerCode = google.issue(attacker.location, claims());
    const result = await callback(base, { state: victim.state, code: attackerCode }, victim.cookie);
    assert.equal(result.location, "http://localhost:4173/login?error=google_failed");
    assert.equal(result.sessionCookie, undefined);
    assert.equal(database.users.size, 0);
  });
});

test("cancelled consent comes back as a friendly error on /login and clears the flow cookie", async () => {
  await withServer(makeApp().app, async (base) => {
    const flow = await startFlow(base);
    const result = await callback(base, { state: flow.state, error: "access_denied" }, flow.cookie);
    assert.equal(result.location, "http://localhost:4173/login?error=google_cancelled");
    assert.match(flowCookie(result.response) ?? "", /Max-Age=0/u);
  });
});

test("an unverified Google email is rejected without creating or signing in an account", async () => {
  const { app, google, database } = makeApp();
  await withServer(app, async (base) => {
    const flow = await startFlow(base);
    const result = await callback(base, { state: flow.state, code: google.issue(flow.location, claims({ emailVerified: false })) }, flow.cookie);
    assert.equal(result.location, "http://localhost:4173/login?error=google_unverified");
    assert.equal(result.sessionCookie, undefined);
    assert.equal(database.users.size, 0);
    assert.equal(database.identities.length, 0);
  });
});

test("Google links an existing customer with the same verified email and signs them in", async () => {
  const { app, google, database } = makeApp();
  const existing = database.addUser({ email: "existing@example.test", display_name: "Existing Customer" });
  await withServer(app, async (base) => {
    const flow = await startFlow(base);
    const result = await callback(base, { state: flow.state, code: google.issue(flow.location, claims({ email: "Existing@Example.test", subject: "sub-existing" })) }, flow.cookie);
    assert.equal(result.location, "http://localhost:4173/login");
    assert.ok(result.sessionCookie, "signed in");
    assert.equal(database.users.size, 1, "no second account");
    assert.deepEqual(database.identities, [{ customer_id: existing.id, provider_subject: "sub-existing", email: "existing@example.test" }]);
    assert.equal(database.users.get(existing.id)?.password_hash, "hash", "the existing password is kept");
    const me = await fetch(`${base}/api/v1/customer/me`, { headers: { cookie: cookiePair(result.sessionCookie) } });
    assert.equal((await me.json()).data.customer.id, existing.id);

    // Signing in again finds the account through the linked identity, even after the Google email changes.
    const again = await startFlow(base);
    const second = await callback(base, { state: again.state, code: google.issue(again.location, claims({ email: "renamed@example.test", subject: "sub-existing" })) }, again.cookie);
    assert.equal(second.location, "http://localhost:4173/login");
    assert.ok(second.sessionCookie);
    assert.equal(database.users.size, 1);
  });
});

test("a new Google email creates the customer through the email sign-up path, without a usable password", async () => {
  const { app, google, database } = makeApp();
  await withServer(app, async (base) => {
    const flow = await startFlow(base, "register");
    const result = await callback(base, { state: flow.state, code: google.issue(flow.location, claims()) }, flow.cookie);
    assert.equal(result.location, "http://localhost:4173/register", "back to the page the customer started on, which continues to onboarding");
    assert.ok(result.sessionCookie);
    const [created] = [...database.users.values()];
    assert.equal(created.email, "new.customer@example.test");
    assert.equal(created.display_name, "New Customer");
    assert.equal(created.platform_role, "client");
    assert.match(created.password_hash, /^\$argon2id\$/u, "an unusable random password; the reset flow can set a real one");
    // The same insert as email registration (database triggers assign the plan, lifecycle and trial), then the plan check.
    const insertIndex = database.statements.findIndex((sql) => sql.startsWith("INSERT INTO public.users (id,email,password_hash,display_name,platform_role)"));
    assert.ok(insertIndex >= 0);
    assert.ok(database.statements[insertIndex + 1]?.includes("FROM public.customer_plan_assignments"));
    assert.deepEqual(database.identities, [{ customer_id: created.id, provider_subject: "google-subject-1", email: "new.customer@example.test" }]);
  });
});

test("suspended, administrator and not-yet-activated accounts cannot sign in with Google", async () => {
  const { app, google, database } = makeApp();
  database.addUser({ email: "suspended@example.test", is_active: false });
  database.addUser({ email: "admin@example.test", platform_role: "admin" });
  database.addUser({ email: "invited@example.test", activation_state: "invited" });
  await withServer(app, async (base) => {
    for (const [email, error] of [["suspended@example.test", "google_suspended"], ["admin@example.test", "google_not_customer"], ["invited@example.test", "google_activation_pending"]] as const) {
      const flow = await startFlow(base);
      const result = await callback(base, { state: flow.state, code: google.issue(flow.location, claims({ email, subject: `sub-${email}` })) }, flow.cookie);
      assert.equal(result.location, `http://localhost:4173/login?error=${error}`, email);
      assert.equal(result.sessionCookie, undefined, email);
    }
    assert.equal(database.identities.length, 0);
  });
});

test("old customer sign-in URLs answer 301 with the query string kept", async () => {
  await withServer(makeApp().app, async (base) => {
    for (const [from, to] of [["/customer/login?next=%2Fcustomer%2Fbilling&x=1", "/login?next=%2Fcustomer%2Fbilling&x=1"], ["/customer/login", "/login"], ["/customer/register/", "/register"], ["/customer/register?plan=basic", "/register?plan=basic"]]) {
      const response = await fetch(`${base}${from}`, { redirect: "manual" });
      assert.equal(response.status, 301, from);
      assert.equal(response.headers.get("location"), to, from);
    }
    const reset = await fetch(`${base}/customer/reset-password`, { redirect: "manual" });
    assert.notEqual(reset.status, 301, "other customer auth pages are untouched");
  });
});

test("/admin/login and admin pages for visitors are the app's not-found page (404); administrators get the app", async () => {
  const directory = await mkdtemp(join(tmpdir(), "habesha-client-"));
  try {
    await writeFile(join(directory, "index.html"), "<!doctype html><div id=\"root\"></div>");
    const clientAppRouter = await createClientAppRouter(directory);
    const { app, database } = makeApp({ clientAppRouter });
    const admin = database.addUser({ email: "admin@example.test", platform_role: "admin" });
    const customer = database.addUser({ email: "customer@example.test" });
    const adminCookie = `habesha_session=${database.addSession(admin.id)}`;
    const customerCookie = `habesha_session=${database.addSession(customer.id)}`;
    await withServer(app, async (base) => {
      const page = (path: string, cookie?: string) => fetch(`${base}${path}`, { redirect: "manual", headers: { accept: "text/html", ...(cookie ? { cookie } : {}) } });
      for (const path of ["/admin/login", "/admin/login/", "/admin", "/admin/customers", "/admin/homepage"]) {
        const response = await page(path);
        assert.equal(response.status, 404, path);
        assert.equal(response.headers.get("location"), null, `${path} does not redirect to a sign-in page`);
        assert.match(await response.text(), /id="root"/u, `${path} renders the app (its not-found page)`);
      }
      assert.equal((await page("/admin/customers", customerCookie)).status, 404, "a customer session does not reveal the admin area");
      assert.equal((await page("/admin/login", adminCookie)).status, 404, "the old sign-in path is gone for everyone");
      assert.equal((await page("/admin/customers", adminCookie)).status, 200);
      assert.equal((await page("/gentesyor/login")).status, 200);
      assert.equal((await page("/login")).status, 200);
    });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

// ---------- ID token verification ----------

function makeSigner() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = (payload: Record<string, unknown>, kid = "test-key") => {
    const head = `${encode({ alg: "RS256", kid, typ: "JWT" })}.${encode(payload)}`;
    return `${head}.${signData("RSA-SHA256", Buffer.from(head), privateKey).toString("base64url")}`;
  };
  return { token, keys: async () => [jwk] };
}

test("Google ID tokens are verified: signature, issuer, audience, expiry, nonce and the email_verified flag", async () => {
  const signer = makeSigner();
  const now = Date.UTC(2026, 11, 19, 12);
  const seconds = Math.floor(now / 1000);
  const base = { iss: "https://accounts.google.com", aud: settings.clientId, sub: "1234567890", email: "person@example.test", email_verified: true, name: "Person", iat: seconds - 10, exp: seconds + 3600, nonce: "n".repeat(43) };
  const verify = (payload: Record<string, unknown>, kid?: string) => verifyGoogleIdToken(signer.token(payload, kid), { clientId: settings.clientId, nonce: "n".repeat(43), now, keys: signer.keys });
  assert.deepEqual(await verify(base), { subject: "1234567890", email: "person@example.test", emailVerified: true, name: "Person" });
  assert.equal((await verify({ ...base, iss: "accounts.google.com" })).subject, "1234567890");
  assert.equal((await verify({ ...base, email_verified: false })).emailVerified, false);
  assert.equal((await verify({ ...base, email_verified: "true" })).emailVerified, false, "only a real true counts as verified");
  await assert.rejects(verify({ ...base, iss: "https://evil.example" }), /issuer/u);
  await assert.rejects(verify({ ...base, aud: "someone-else.apps.googleusercontent.com" }), /another client/u);
  await assert.rejects(verify({ ...base, exp: seconds - 120 }), /expired/u);
  await assert.rejects(verify({ ...base, nonce: "m".repeat(43) }), /nonce/u);
  await assert.rejects(verify({ ...base, nonce: undefined }), /nonce/u);
  await assert.rejects(verify(base, "unknown-key"), /unknown key/u);
  const forged = signer.token(base).split(".");
  forged[1] = Buffer.from(JSON.stringify({ ...base, sub: "attacker" })).toString("base64url");
  await assert.rejects(verifyGoogleIdToken(forged.join("."), { clientId: settings.clientId, nonce: "n".repeat(43), now, keys: signer.keys }), /signature/u);
});

test("Google OAuth settings are optional, validated, paired and derive the callback URL", () => {
  assert.equal(readGoogleOAuthSettings({}, "development", "http://localhost:5173"), undefined);
  const id = settings.clientId;
  assert.deepEqual(readGoogleOAuthSettings({ GOOGLE_OAUTH_CLIENT_ID: id, GOOGLE_OAUTH_CLIENT_SECRET: "GOCSPX-abcdefghijklmnop" }, "development", "http://localhost:5173"),
    { clientId: id, clientSecret: "GOCSPX-abcdefghijklmnop", redirectOrigin: "http://localhost:5173", redirectUri: "http://localhost:5173/api/v1/auth/google/callback" });
  assert.equal(readGoogleOAuthSettings({ GOOGLE_OAUTH_CLIENT_ID: id, GOOGLE_OAUTH_CLIENT_SECRET: "GOCSPX-abcdefghijklmnop", PUBLIC_SITE_ORIGIN: "https://habesha-sites-staging.onrender.com/" }, "production", "https://other.example")?.redirectUri,
    "https://habesha-sites-staging.onrender.com/api/v1/auth/google/callback");
  assert.equal(readGoogleOAuthSettings({ GOOGLE_OAUTH_CLIENT_ID: id, GOOGLE_OAUTH_CLIENT_SECRET: "GOCSPX-abcdefghijklmnop", PUBLIC_SITE_ORIGIN: "https://a.example", GOOGLE_OAUTH_REDIRECT_ORIGIN: "https://b.example" }, "production", "https://c.example")?.redirectOrigin, "https://b.example");
  assert.throws(() => readGoogleOAuthSettings({ GOOGLE_OAUTH_CLIENT_ID: id }, "development", "http://localhost:5173"), /configured together/u);
  assert.throws(() => readGoogleOAuthSettings({ GOOGLE_OAUTH_CLIENT_ID: "not-a-client-id", GOOGLE_OAUTH_CLIENT_SECRET: "GOCSPX-abcdefghijklmnop" }, "development", "http://localhost:5173"), /apps\.googleusercontent\.com/u);
  assert.throws(() => readGoogleOAuthSettings({ GOOGLE_OAUTH_CLIENT_ID: id, GOOGLE_OAUTH_CLIENT_SECRET: "GOCSPX-abcdefghijklmnop", GOOGLE_OAUTH_REDIRECT_ORIGIN: "http://insecure.example" }, "production", "https://c.example"), /HTTPS/u);
  assert.throws(() => readGoogleOAuthSettings({ GOOGLE_OAUTH_CLIENT_ID: id, GOOGLE_OAUTH_CLIENT_SECRET: "GOCSPX-abcdefghijklmnop", GOOGLE_OAUTH_REDIRECT_ORIGIN: "https://b.example/path" }, "production", "https://c.example"), /one HTTP or HTTPS origin/u);
});
