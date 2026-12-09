import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../config/env.js";

function key() {
  const value = env.CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY;
  if (!value) throw new Error("CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY is not configured.");
  return Buffer.from(value, "base64");
}

export function encryptCustomerActivationToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

export function decryptCustomerActivationToken(ciphertext: Buffer, iv: Buffer, authTag: Buffer) {
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
