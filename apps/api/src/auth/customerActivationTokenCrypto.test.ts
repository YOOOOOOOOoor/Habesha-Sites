import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decryptCustomerActivationToken, encryptCustomerActivationToken } from "./customerActivationTokenCrypto.js";

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("activation tokens round-trip and tampering is rejected", () => {
  const sealed = encryptCustomerActivationToken("activation-token-value");
  assert.equal(decryptCustomerActivationToken(sealed.ciphertext, sealed.iv, sealed.authTag), "activation-token-value");
  const tampered = Buffer.from(sealed.ciphertext);
  tampered[0] = (tampered[0] ?? 0) ^ 0xff;
  assert.throws(() => decryptCustomerActivationToken(tampered, sealed.iv, sealed.authTag));
});

test("a missing activation encryption key is reported as a 503 configuration error, not a raw error", () => {
  // Runs in a child process so the frozen env of this process is not affected.
  const moduleUrl = pathToFileURL(resolve(apiRoot, "src/auth/customerActivationTokenCrypto.ts")).href;
  const script = `
    const crypto = await import(${JSON.stringify(moduleUrl)});
    for (const call of [() => crypto.encryptCustomerActivationToken("x"), () => crypto.decryptCustomerActivationToken(Buffer.alloc(1), Buffer.alloc(12), Buffer.alloc(16))]) {
      try { call(); console.log("NO_ERROR"); }
      catch (error) { console.log(JSON.stringify({ name: error.name, statusCode: error.statusCode, code: error.code })); }
    }`;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    cwd: apiRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_ENV: "test",
      CORS_ORIGIN: "http://localhost:4173",
      CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: "",
      DATABASE_URL: "",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split(/\r?\n/u).map((line) => JSON.parse(line) as unknown);
  assert.deepEqual(lines, [
    { name: "ApiError", statusCode: 503, code: "ACTIVATION_TOKEN_ENCRYPTION_UNAVAILABLE" },
    { name: "ApiError", statusCode: 503, code: "ACTIVATION_TOKEN_ENCRYPTION_UNAVAILABLE" },
  ]);
});
