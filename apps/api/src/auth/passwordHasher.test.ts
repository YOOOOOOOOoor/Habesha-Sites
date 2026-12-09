import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADMIN_PASSWORD_MAX_BYTES,
  ADMIN_PASSWORD_MAX_CHARACTERS,
  ADMIN_PASSWORD_MIN_CHARACTERS,
  AdminPasswordSchema,
} from "@habesha/contracts";
import {
  ARGON2ID_OPTIONS,
  hashAdminPassword,
  verifyAdminPassword,
} from "./passwordHasher.js";

test("hashes and verifies passwords using the configured Argon2id parameters", async () => {
  const password = "Correct Horse Battery 17!";
  const encodedHash = await hashAdminPassword(password);

  assert.match(encodedHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await verifyAdminPassword(password, encodedHash), true);
  assert.equal(await verifyAdminPassword("Incorrect Horse Battery 17!", encodedHash), false);
  assert.equal(ARGON2ID_OPTIONS.type, 2);
  assert.equal(ARGON2ID_OPTIONS.memoryCost, 19 * 1024);
  assert.equal(ARGON2ID_OPTIONS.timeCost, 2);
  assert.equal(ARGON2ID_OPTIONS.parallelism, 1);
});

test("passwords are verified exactly as entered without normalization", async () => {
  const password = "  Mixed Case Pass 17!  ";
  const encodedHash = await hashAdminPassword(password);

  assert.equal(await verifyAdminPassword(password, encodedHash), true);
  assert.equal(await verifyAdminPassword(password.trim(), encodedHash), false);
  assert.equal(await verifyAdminPassword(password.toLowerCase(), encodedHash), false);
});

test("rejects malformed or unsupported hashes without treating them as valid", async () => {
  assert.equal(await verifyAdminPassword("some sufficiently long password", "not-a-password-hash"), false);
  assert.equal(await verifyAdminPassword("some sufficiently long password", "$argon2i$v=19$m=1,t=1,p=1$a$b"), false);
});

test("enforces the documented character and UTF-8 byte limits before hashing", () => {
  assert.equal(ADMIN_PASSWORD_MIN_CHARACTERS, 12);
  assert.equal(ADMIN_PASSWORD_MAX_CHARACTERS, 128);
  assert.equal(ADMIN_PASSWORD_MAX_BYTES, 512);
  assert.equal(AdminPasswordSchema.safeParse("a".repeat(11)).success, false);
  assert.equal(AdminPasswordSchema.safeParse("a".repeat(12)).success, true);
  assert.equal(AdminPasswordSchema.safeParse("\u{1F600}".repeat(129)).success, false);
  assert.equal(AdminPasswordSchema.safeParse("\u{1F600}".repeat(128)).success, true);
  assert.equal(AdminPasswordSchema.safeParse("\u{1F600}".repeat(129)).success, false);
});
