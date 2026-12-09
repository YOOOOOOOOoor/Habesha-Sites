import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { AdminIdentity } from "@habesha/contracts";
import { getApiDatabasePool, type ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { withTransaction } from "../database/transaction.js";

export const SESSION_ABSOLUTE_LIFETIME_SECONDS = 5 * 24 * 60 * 60;
export const SESSION_IDLE_LIFETIME_SECONDS = 3 * 24 * 60 * 60;

export interface AdminSession {
  id: string;
  secretHash: string;
  expiresAt: Date;
  admin: AdminIdentity;
}

export interface UserSession {
  id: string;
  secretHash: string;
  expiresAt: Date;
  user: { id: string; email: string; displayName: string; platformRole: "admin" | "staff" | "client"; createdAt?: string };
}

export interface IssuedAdminSession extends AdminSession {
  secret: string;
}

interface SessionRow {
  id: string;
  secret_hash: string;
  expires_at: Date | string;
  user_id: string;
  email: string;
  display_name: string;
  created_at?: Date | string;
  account_created_at?: Date | string;
  last_seen_at?: Date | string | null;
  platform_role: "admin" | "staff" | "client";
}

/** The database expiry column is the fixed absolute deadline; cookies use this effective deadline. */
export function effectiveSessionExpiry(createdAt: Date, lastSeenAt: Date | null, absoluteExpiresAt: Date): Date {
  const idleBase = lastSeenAt ?? createdAt;
  const idleExpiresAt = new Date(idleBase.getTime() + SESSION_IDLE_LIFETIME_SECONDS * 1000);
  return idleExpiresAt < absoluteExpiresAt ? idleExpiresAt : absoluteExpiresAt;
}

function hashSessionSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

function toAdminSession(row: SessionRow): AdminSession {
  return {
    id: row.id,
    secretHash: row.secret_hash,
    expiresAt: effectiveSessionExpiry(new Date(row.created_at ?? row.expires_at), row.last_seen_at ? new Date(row.last_seen_at) : null, new Date(row.expires_at)),
    admin: {
      id: row.user_id,
      email: row.email,
      displayName: row.display_name,
      platformRole: "admin",
    },
  };
}

export async function createAdminSession(
  userId: string,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
  previousSecret?: string,
): Promise<IssuedAdminSession> {
  const secret = randomBytes(32).toString("base64url");
  const secretHash = hashSessionSecret(secret);
  const sessionId = randomUUID();

  const insertedSession = await withTransaction(async (transaction) => {
    const activeUser = await transaction.query<{ id: string; email: string; display_name: string }>(
      `SELECT id, email, display_name FROM public.users
       WHERE id = $1 AND platform_role = 'admin' AND is_active = true
       FOR UPDATE`,
      [userId],
    );
    if (!activeUser.rows[0]) {
      throw new ApiError(401, "UNAUTHENTICATED", "Authentication is required.");
    }

    if (isSessionSecret(previousSecret)) {
      await transaction.query(
        `UPDATE public.user_sessions
         SET revoked_at = COALESCE(revoked_at, clock_timestamp())
         WHERE user_id = $1 AND secret_hash = $2 AND revoked_at IS NULL`,
        [userId, hashSessionSecret(previousSecret)],
      );
    }

    const inserted = await transaction.query<{ expires_at: Date | string; created_at: Date | string }>(
      `INSERT INTO public.user_sessions (id, user_id, secret_hash, expires_at)
       VALUES ($1, $2, $3, clock_timestamp() + ($4::int * interval '1 second'))
       RETURNING expires_at, created_at`,
      [sessionId, userId, secretHash, SESSION_ABSOLUTE_LIFETIME_SECONDS],
    );
    if (!inserted.rows[0]) throw new Error("Session insert did not return its expiry.");
    return { ...inserted.rows[0], email: activeUser.rows[0].email, display_name: activeUser.rows[0].display_name };
  }, getPool);

  const sessionRow: SessionRow = {
    id: sessionId,
    secret_hash: secretHash,
    expires_at: insertedSession.expires_at,
    created_at: insertedSession.created_at,
    user_id: userId,
    email: insertedSession.email,
    display_name: insertedSession.display_name,
    platform_role: "admin",
  };
  return { ...toAdminSession(sessionRow), secret };
}

export async function createCustomerSession(
  userId: string,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
  previousSecret?: string,
): Promise<{ id: string; secretHash: string; expiresAt: Date; user: UserSession["user"]; secret: string }> {
  const secret = randomBytes(32).toString("base64url");
  const secretHash = hashSessionSecret(secret);
  const sessionId = randomUUID();
  const data = await withTransaction(async (transaction) => {
    const user = await transaction.query<{ id: string; email: string; display_name: string; created_at: Date | string }>(
      `SELECT id, email, display_name, created_at FROM public.users
       WHERE id = $1 AND platform_role = 'client' AND is_active = true FOR UPDATE`, [userId]);
    if (!user.rows[0]) throw new ApiError(401, "UNAUTHENTICATED", "Authentication is required.");
    if (isSessionSecret(previousSecret)) await transaction.query(
      `UPDATE public.user_sessions SET revoked_at = COALESCE(revoked_at, clock_timestamp())
       WHERE user_id = $1 AND secret_hash = $2 AND revoked_at IS NULL`, [userId, hashSessionSecret(previousSecret)]);
    const inserted = await transaction.query<{ expires_at: Date | string; created_at: Date | string }>(
      `INSERT INTO public.user_sessions (id, user_id, secret_hash, expires_at)
       VALUES ($1, $2, $3, clock_timestamp() + ($4::int * interval '1 second')) RETURNING expires_at, created_at`,
      [sessionId, userId, secretHash, SESSION_ABSOLUTE_LIFETIME_SECONDS]);
    const row = inserted.rows[0];
    if (!row) throw new Error("Session insert did not return its expiry.");
    return { ...user.rows[0], expires_at: row.expires_at, session_created_at: row.created_at };
  }, getPool);
  return { id: sessionId, secretHash, expiresAt: effectiveSessionExpiry(new Date(data.session_created_at), null, new Date(data.expires_at)), user: { id: userId, email: data.email, displayName: data.display_name, platformRole: "client", createdAt: new Date(data.created_at).toISOString() }, secret };
}

export function isSessionSecret(value: string | undefined): value is string {
  return value !== undefined && /^[A-Za-z0-9_-]{43}$/u.test(value);
}

export async function resolveAdminSession(
  secret: string,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): Promise<AdminSession | undefined> {
  if (!isSessionSecret(secret)) return undefined;
  const pool = getPool();
  const client = await pool.connect();
  let discard: Error | undefined;
  try {
    const result = await client.query<SessionRow>(
      `WITH touched AS (
         UPDATE public.user_sessions AS session SET last_seen_at = clock_timestamp()
         FROM public.users AS account
         WHERE session.user_id = account.id AND session.secret_hash = $1
           AND session.revoked_at IS NULL AND session.expires_at > clock_timestamp()
           AND COALESCE(session.last_seen_at, session.created_at) > clock_timestamp() - ($2::int * interval '1 second')
           AND account.platform_role = 'admin' AND account.is_active = true
         RETURNING session.id, session.secret_hash, session.expires_at, session.created_at, session.last_seen_at, session.user_id
       )
       SELECT touched.id, touched.secret_hash, touched.expires_at, touched.created_at, touched.last_seen_at,
         account.id AS user_id, account.email, account.display_name, account.platform_role
       FROM touched JOIN public.users AS account ON account.id = touched.user_id LIMIT 1`,
      [hashSessionSecret(secret), SESSION_IDLE_LIFETIME_SECONDS],
    );
    const row = result.rows[0];
    return row ? toAdminSession(row) : undefined;
  } catch (error) {
    discard = error instanceof Error ? error : new Error("Session lookup failed.", { cause: error });
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function resolveUserSession(
  secret: string,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): Promise<UserSession | undefined> {
  if (!isSessionSecret(secret)) return undefined;
  const client = await getPool().connect();
  let discard: Error | undefined;
  try {
    const result = await client.query<SessionRow>(
      `WITH touched AS (
         UPDATE public.user_sessions AS session SET last_seen_at = clock_timestamp()
         FROM public.users AS account
         WHERE session.user_id = account.id AND session.secret_hash = $1
           AND session.revoked_at IS NULL AND session.expires_at > clock_timestamp()
           AND COALESCE(session.last_seen_at, session.created_at) > clock_timestamp() - ($2::int * interval '1 second')
           AND account.platform_role IN ('admin','staff','client') AND account.is_active = true
         RETURNING session.id, session.secret_hash, session.expires_at, session.created_at, session.last_seen_at, session.user_id
       )
       SELECT touched.id, touched.secret_hash, touched.expires_at, touched.created_at, touched.last_seen_at,
         account.id AS user_id, account.email, account.display_name, account.platform_role,
         account.created_at AS account_created_at
       FROM touched JOIN public.users AS account ON account.id = touched.user_id LIMIT 1`,
      [hashSessionSecret(secret), SESSION_IDLE_LIFETIME_SECONDS]);
    const row = result.rows[0];
    if (!row) return undefined;
    return row ? { id: row.id, secretHash: row.secret_hash, expiresAt: effectiveSessionExpiry(new Date(row.created_at ?? row.expires_at), row.last_seen_at ? new Date(row.last_seen_at) : null, new Date(row.expires_at)), user: { id: row.user_id, email: row.email, displayName: row.display_name, platformRole: row.platform_role, ...(row.account_created_at ? { createdAt: new Date(row.account_created_at).toISOString() } : {}) } } : undefined;
  } catch (error) {
    discard = error instanceof Error ? error : new Error("Session lookup failed.", { cause: error });
    throw error;
  } finally { client.release(discard); }
}

export async function revokeAdminSession(
  secret: string,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): Promise<void> {
  if (!isSessionSecret(secret)) return;
  const pool = getPool();
  const client = await pool.connect();
  let discard: Error | undefined;
  try {
    await client.query(
      `UPDATE public.user_sessions
       SET revoked_at = COALESCE(revoked_at, clock_timestamp())
       WHERE secret_hash = $1`,
      [hashSessionSecret(secret)],
    );
  } catch (error) {
    discard = error instanceof Error ? error : new Error("Session revocation failed.", { cause: error });
    throw error;
  } finally {
    client.release(discard);
  }
}

export function createSessionCsrfToken(session: Pick<UserSession, "id" | "secretHash">): string {
  const sessionHashBytes = Buffer.from(session.secretHash, "hex");
  return createHmac("sha256", sessionHashBytes)
    .update(`habesha-sites:csrf:v1:${session.id}`, "utf8")
    .digest("base64url");
}

export function isValidSessionCsrfToken(session: Pick<UserSession, "id" | "secretHash">, token: string | undefined): boolean {
  if (!token || !/^[A-Za-z0-9_-]{43}$/u.test(token)) return false;
  const expected = Buffer.from(createSessionCsrfToken(session), "base64url");
  const received = Buffer.from(token, "base64url");
  return expected.length === received.length && timingSafeEqual(expected, received);
}
