import { randomUUID } from "node:crypto";
import {
  AdminCredentialInputSchema,
  CustomerIdentitySchema,
  CustomerRegistrationInputSchema,
  normalizeEmailAddress,
  type CustomerIdentity,
} from "@habesha/contracts";
import { getApiDatabasePool } from "../database/pool.js";
import type { ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { hashAdminPassword, verifyAdminPassword, createRandomDummyPassword } from "./passwordHasher.js";
import { withTransaction } from "../database/transaction.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
interface UserRow { id: string; email: string; display_name: string; password_hash: string; platform_role: string; is_active: boolean; created_at: Date | string; }
let dummyHash: Promise<string> | undefined;
const INVALID = { authenticated: false as const };

type Transaction = Parameters<Parameters<typeof withTransaction>[0]>[0];

/**
 * The one way a self-registered customer account is created, for email sign-up and Google sign-in alike.
 * Database triggers on public.users give the account its default plan, lifecycle (trial rules) and
 * subscription period; this checks the plan arrived. Website type and onboarding follow in the client.
 */
export async function insertSelfRegisteredCustomer(
  transaction: Transaction,
  account: { email: string; displayName: string; passwordHash: string },
): Promise<CustomerIdentity> {
  const result = await transaction.query<{ id: string; email: string; display_name: string; platform_role: string; created_at: Date | string }>(
    `INSERT INTO public.users (id,email,password_hash,display_name,platform_role)
     VALUES ($1,$2,$3,$4,'client')
     RETURNING id,email,display_name,platform_role,created_at`,
    [randomUUID(), normalizeEmailAddress(account.email), account.passwordHash, account.displayName]);
  const row = result.rows[0];
  if (!row) throw new Error("Customer registration did not return its account.");
  const plan = await transaction.query<{ plan_key: string }>(
    `SELECT assignment.plan_key
     FROM public.customer_plan_assignments AS assignment
     JOIN public.customer_plans AS plan ON plan.plan_key = assignment.plan_key
     WHERE assignment.user_id = $1`, [row.id]);
  if (plan.rows[0]?.plan_key !== "legacy_free") {
    throw new ApiError(503, "CUSTOMER_PLAN_UNAVAILABLE", "The default customer plan could not be assigned.");
  }
  return CustomerIdentitySchema.parse({ id: row.id, email: row.email, displayName: row.display_name, platformRole: "client", createdAt: new Date(row.created_at).toISOString() });
}

export function isDuplicateCustomerEmail(error: unknown): boolean {
  return (error as { code?: string })?.code === "23505"
    && ["users_email_key", "users_email_normalized_unique_idx"].includes((error as { constraint?: string }).constraint ?? "");
}

export async function registerCustomer(input: unknown, getPool: GetPool = getApiDatabasePool): Promise<CustomerIdentity> {
  const data = CustomerRegistrationInputSchema.parse(input);
  const passwordHash = await hashAdminPassword(data.password);
  try {
    return await withTransaction((transaction) => insertSelfRegisteredCustomer(transaction, { email: data.email, displayName: data.displayName, passwordHash }), getPool);
  } catch (error) {
    if (isDuplicateCustomerEmail(error)) {
      throw new ApiError(409, "EMAIL_ALREADY_REGISTERED", "An account with this email address already exists.");
    }
    throw error;
  }
}

export async function authenticateCustomer(credentials: unknown, getPool: GetPool = getApiDatabasePool): Promise<{ authenticated: true; customer: CustomerIdentity } | typeof INVALID> {
  const parsed = AdminCredentialInputSchema.parse(credentials);
  const client = await getPool().connect();
  let discard: Error | undefined;
  try {
    const result = await client.query<UserRow>(
      `SELECT id,email,display_name,password_hash,platform_role,is_active,created_at
       FROM public.users u WHERE lower(btrim(u.email)) = $1 AND NOT EXISTS (
         SELECT 1 FROM public.customer_lifecycles lifecycle WHERE lifecycle.customer_id=u.id AND lifecycle.activation_state='invited'
       ) LIMIT 1`, [normalizeEmailAddress(parsed.email)]);
    const user = result.rows[0];
    dummyHash ??= hashAdminPassword(createRandomDummyPassword());
    const matches = await verifyAdminPassword(parsed.password, user?.password_hash ?? await dummyHash);
    if (!user || !matches || user.platform_role !== "client" || !user.is_active) return INVALID;
    return { authenticated: true, customer: CustomerIdentitySchema.parse({ id: user.id, email: user.email, displayName: user.display_name, platformRole: "client", createdAt: new Date(user.created_at).toISOString() }) };
  } catch (error) { discard = error instanceof Error ? error : new Error("Customer authentication query failed.", { cause: error }); throw error; }
  finally { client.release(discard); }
}
