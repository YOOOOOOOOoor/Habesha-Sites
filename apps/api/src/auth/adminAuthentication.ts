import {
  AdminCredentialInputSchema,
  AdminIdentitySchema,
  normalizeEmailAddress,
  type AdminAuthenticationResult,
  type AdminCredentialInput,
} from "@habesha/contracts";
import { getApiDatabasePool } from "../database/pool.js";
import type { ManagedDatabasePool } from "../database/pool.js";
import { createRandomDummyPassword, hashAdminPassword, verifyAdminPassword } from "./passwordHasher.js";

const INVALID_CREDENTIALS: AdminAuthenticationResult = Object.freeze({
  authenticated: false,
  code: "INVALID_CREDENTIALS",
  message: "Email or password is incorrect.",
});

interface UserCredentialRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  platform_role: string;
  is_active: boolean;
}

let dummyPasswordHash: Promise<string> | undefined;

function getDummyPasswordHash(): Promise<string> {
  dummyPasswordHash ??= hashAdminPassword(createRandomDummyPassword());
  return dummyPasswordHash;
}

function discardError(error: unknown): Error {
  return error instanceof Error ? error : new Error("Admin authentication query failed.", { cause: error });
}

/** Internal credential verification only. This function does not create a session or expose an HTTP route. */
export async function authenticateAdmin(
  credentials: AdminCredentialInput,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): Promise<AdminAuthenticationResult> {
  const parsedCredentials = AdminCredentialInputSchema.parse(credentials);
  const email = normalizeEmailAddress(parsedCredentials.email);
  const client = await getPool().connect();
  let operationFailed = false;
  let connectionDiscardError: Error | undefined;

  try {
    const result = await client.query<UserCredentialRow>(
      `SELECT id, email, display_name, password_hash, platform_role, is_active
       FROM public.users
       WHERE lower(btrim(email)) = $1
       LIMIT 1`,
      [email],
    );
    const user = result.rows[0];
    const encodedHash = user?.password_hash ?? await getDummyPasswordHash();
    const passwordMatches = await verifyAdminPassword(parsedCredentials.password, encodedHash);

    if (!user || !passwordMatches || user.platform_role !== "admin" || !user.is_active) {
      return INVALID_CREDENTIALS;
    }

    return {
      authenticated: true,
      admin: AdminIdentitySchema.parse({
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        platformRole: "admin",
      }),
    };
  } catch (error) {
    operationFailed = true;
    connectionDiscardError = discardError(error);
    throw error;
  } finally {
    try {
      client.release(connectionDiscardError);
    } catch (releaseError) {
      if (!operationFailed) throw releaseError;
    }
  }
}
