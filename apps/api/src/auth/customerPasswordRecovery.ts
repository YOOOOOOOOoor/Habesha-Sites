import { createHash, randomBytes } from "node:crypto";
import { CustomerPasswordResetCompleteSchema, CustomerPasswordResetRequestSchema, normalizeEmailAddress } from "@habesha/contracts";
import { withTransaction } from "../database/transaction.js";
import type { ManagedDatabasePool } from "../database/pool.js";
import { getApiDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { hashAdminPassword } from "./passwordHasher.js";
import type { CustomerPasswordRecoveryMailer } from "./passwordRecoveryMailer.js";

export const CUSTOMER_PASSWORD_RESET_LIFETIME_MINUTES = 20;
type GetPool = () => Pick<ManagedDatabasePool, "connect">;

function hashResetToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export async function requestCustomerPasswordReset(
  input: unknown,
  mailer: CustomerPasswordRecoveryMailer,
  publicOrigin: string,
  getPool: GetPool = getApiDatabasePool,
): Promise<void> {
  const { email } = CustomerPasswordResetRequestSchema.parse(input);
  if (!mailer.configured) throw new ApiError(503, "PASSWORD_RECOVERY_UNAVAILABLE", "Password recovery is temporarily unavailable. Please try again later.");

  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashResetToken(token);
  const account = await withTransaction(async (transaction) => {
    const user = await transaction.query<{ id: string; email: string }>(
      `SELECT id, email FROM public.users
       WHERE lower(btrim(email)) = $1 AND platform_role = 'client' AND is_active = true
       FOR UPDATE`, [normalizeEmailAddress(email)]);
    const customer = user.rows[0];
    if (!customer) return undefined;
    await transaction.query(
      `UPDATE public.customer_password_reset_tokens SET used_at = clock_timestamp()
       WHERE user_id = $1 AND used_at IS NULL`, [customer.id]);
    await transaction.query(
      `INSERT INTO public.customer_password_reset_tokens (token_hash, user_id, expires_at)
       VALUES ($1, $2, clock_timestamp() + ($3::int * interval '1 minute'))`,
      [tokenHash, customer.id, CUSTOMER_PASSWORD_RESET_LIFETIME_MINUTES]);
    return customer;
  }, getPool);

  if (!account) return;
  const resetUrl = new URL("/customer/reset-password", publicOrigin);
  resetUrl.searchParams.set("token", token);
  void mailer.sendResetLink(account.email, resetUrl.toString()).catch(async () => {
    try {
      await withTransaction(async (transaction) => {
        await transaction.query(
          "UPDATE public.customer_password_reset_tokens SET used_at = clock_timestamp() WHERE token_hash = $1 AND used_at IS NULL",
          [tokenHash]);
      }, getPool);
    } catch {
      // The unmailed token remains short-lived and only its hash is stored.
    }
    console.error("Customer password recovery email delivery failed.");
  });
}

export async function resetCustomerPassword(input: unknown, getPool: GetPool = getApiDatabasePool): Promise<boolean> {
  const { token, password } = CustomerPasswordResetCompleteSchema.parse(input);
  const passwordHash = await hashAdminPassword(password);
  return withTransaction(async (transaction) => {
    const result = await transaction.query<{ user_id: string }>(
      `SELECT reset.user_id
       FROM public.customer_password_reset_tokens AS reset
       JOIN public.users AS customer ON customer.id = reset.user_id
       WHERE reset.token_hash = $1 AND reset.used_at IS NULL AND reset.expires_at > clock_timestamp()
         AND customer.platform_role = 'client' AND customer.is_active = true
       FOR UPDATE OF reset, customer`, [hashResetToken(token)]);
    const userId = result.rows[0]?.user_id;
    if (!userId) return false;

    const updated = await transaction.query(
      `UPDATE public.users SET password_hash = $2, updated_at = clock_timestamp()
       WHERE id = $1 AND platform_role = 'client' AND is_active = true`, [userId, passwordHash]);
    if (updated.rowCount !== 1) return false;
    await transaction.query(
      "UPDATE public.customer_password_reset_tokens SET used_at = clock_timestamp() WHERE user_id = $1 AND used_at IS NULL", [userId]);
    await transaction.query(
      `UPDATE public.user_sessions SET revoked_at = COALESCE(revoked_at, clock_timestamp())
       WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
    return true;
  }, getPool);
}
