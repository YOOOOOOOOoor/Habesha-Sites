import { createHmac, randomBytes } from "node:crypto";
import { normalizeEmailAddress } from "@habesha/contracts";
import { env } from "../config/env.js";
import { getApiDatabasePool, type ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";

export const LOGIN_RATE_WINDOW_SECONDS = 15 * 60;
export const LOGIN_RATE_PAIR_LIMIT = 5;
export const LOGIN_RATE_SOURCE_LIMIT = 30;

export interface LoginAttemptReservation {
  id: string;
  accountKey: string;
  sourceKey: string;
}

export interface LoginAttemptDecision {
  allowed: boolean;
  reservation?: LoginAttemptReservation;
}

export interface LoginAttemptLimiter {
  reserve(email: string, sourceAddress: string): Promise<LoginAttemptDecision>;
  clearAfterSuccess(reservation: LoginAttemptReservation): Promise<void>;
}

const processLocalSecret = randomBytes(32);

function privacyKey(kind: "account" | "source", value: string): string {
  const secret = env.SESSION_SECRET ? Buffer.from(env.SESSION_SECRET, "utf8") : processLocalSecret;
  return createHmac("sha256", secret).update(`habesha-sites:login-limit:${kind}:v1\0${value}`, "utf8").digest("hex");
}

export class PostgresLoginAttemptLimiter implements LoginAttemptLimiter {
  constructor(private readonly getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool) {}

  async reserve(email: string, sourceAddress: string): Promise<LoginAttemptDecision> {
    const accountKey = privacyKey("account", normalizeEmailAddress(email));
    const sourceKey = privacyKey("source", sourceAddress);

    const reservation = await withTransaction(async (transaction) => {
      // Serialize requests from one source across API instances before checking the rolling window.
      await transaction.query("SELECT pg_advisory_xact_lock(7182301, hashtext($1))", [sourceKey]);
      await transaction.query(
        "DELETE FROM public.auth_login_attempts WHERE attempted_at < clock_timestamp() - interval '24 hours'",
      );
      const counts = await transaction.query<{ source_count: number; pair_count: number }>(
        `SELECT
           count(*)::int AS source_count,
           count(*) FILTER (WHERE account_key = $2)::int AS pair_count
         FROM public.auth_login_attempts
         WHERE source_key = $1
           AND attempted_at >= clock_timestamp() - ($3::int * interval '1 second')`,
        [sourceKey, accountKey, LOGIN_RATE_WINDOW_SECONDS],
      );
      const sourceCount = Number(counts.rows[0]?.source_count ?? 0);
      const pairCount = Number(counts.rows[0]?.pair_count ?? 0);
      if (sourceCount >= LOGIN_RATE_SOURCE_LIMIT || pairCount >= LOGIN_RATE_PAIR_LIMIT) return undefined;

      const inserted = await transaction.query<{ id: string | number }>(
        `INSERT INTO public.auth_login_attempts (account_key, source_key)
         VALUES ($1, $2)
         RETURNING id`,
        [accountKey, sourceKey],
      );
      const id = inserted.rows[0]?.id;
      if (id === undefined) throw new Error("Login attempt reservation was not recorded.");
      return { id: String(id), accountKey, sourceKey };
    }, this.getPool);

    return reservation ? { allowed: true, reservation } : { allowed: false };
  }

  async clearAfterSuccess(reservation: LoginAttemptReservation): Promise<void> {
    await withTransaction(async (transaction) => {
      await transaction.query("SELECT pg_advisory_xact_lock(7182301, hashtext($1))", [reservation.sourceKey]);
      await transaction.query(
        "DELETE FROM public.auth_login_attempts WHERE account_key = $1 AND source_key = $2",
        [reservation.accountKey, reservation.sourceKey],
      );
    }, this.getPool);
  }
}

export const loginAttemptLimiter: LoginAttemptLimiter = new PostgresLoginAttemptLimiter();
