import { randomBytes } from "node:crypto";
import * as argon2 from "argon2";
import { AdminPasswordSchema } from "@habesha/contracts";

/** OWASP-recommended minimum Argon2id configuration; tune only with measured deployment data. */
export const ARGON2ID_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
});

const SUPPORTED_ARGON2ID_HASH = /^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/;

export function createRandomDummyPassword(): string {
  return randomBytes(32).toString("base64url");
}

export async function hashAdminPassword(password: string): Promise<string> {
  const validatedPassword = AdminPasswordSchema.parse(password);
  return argon2.hash(validatedPassword, ARGON2ID_OPTIONS);
}

export async function verifyAdminPassword(password: string, encodedHash: string): Promise<boolean> {
  if (!SUPPORTED_ARGON2ID_HASH.test(encodedHash)) return false;
  return argon2.verify(encodedHash, password);
}
