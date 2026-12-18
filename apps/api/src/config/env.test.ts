import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { env, parseEnvironment, rootEnvPath } from "./env.js";

// Test-only 32-byte key (base64); never used outside tests.
const TEST_ACTIVATION_KEY = Buffer.alloc(32, 7).toString("base64");


function findRepositoryRoot(startDirectory: string): string {
  let directory = startDirectory;
  while (true) {
    try {
      const packageJson = JSON.parse(readFileSync(resolve(directory, "package.json"), "utf8")) as { name?: string };
      if (packageJson.name === "habesha-sites") return directory;
    } catch {
      // Continue upward until the repository package manifest is found.
    }
    const parent = resolve(directory, "..");
    if (parent === directory) throw new Error("Could not locate the Habesha Sites repository root.");
    directory = parent;
  }
}

test("loads the root .env location from the API config directory", () => {
  const repositoryRoot = findRepositoryRoot(dirname(fileURLToPath(import.meta.url)));
  assert.equal(rootEnvPath, resolve(repositoryRoot, ".env"));
});

test("uses documented development defaults and validates supplied values", () => {
  const config = parseEnvironment({ NODE_ENV: "development" });
  assert.equal(config.HABESHA_RUNTIME_MODE, "standard");
  assert.equal(config.CORS_ORIGIN, "http://localhost:5173");
  assert.equal(config.PORT, 3001);
  assert.equal(config.SHUTDOWN_GRACE_PERIOD_MS, 10_000);
  assert.equal(config.ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS, 60_000);
  assert.equal(config.ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE, 100);
  assert.equal(config.MEDIA_STORAGE_DIR, resolve(dirname(rootEnvPath), "var/media"));
  assert.equal(config.GOOGLE_CLOUD_PROJECT_ID, undefined);
  assert.equal(config.GOOGLE_CLOUD_PROJECT_NUMBER, undefined);
  assert.equal(parseEnvironment({ NODE_ENV: "development", MEDIA_STORAGE_DIR: "private/media" }).MEDIA_STORAGE_DIR,
    resolve(dirname(rootEnvPath), "private/media"));
});

test("Google Cloud quota identifiers are optional, validated, and configured as a pair", () => {
  const configured = parseEnvironment({ NODE_ENV: "development", GOOGLE_CLOUD_PROJECT_ID: "unit-test-project", GOOGLE_CLOUD_PROJECT_NUMBER: "123456789012" });
  assert.equal(configured.GOOGLE_CLOUD_PROJECT_ID, "unit-test-project");
  assert.equal(configured.GOOGLE_CLOUD_PROJECT_NUMBER, "123456789012");
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", GOOGLE_CLOUD_PROJECT_ID: "unit-test-project" }), /must be configured together/u);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", GOOGLE_CLOUD_PROJECT_NUMBER: "not-a-number" }), /numeric Google Cloud project number/u);
});

test("QA mode requires an explicitly process-supplied approved QA URL and uses it instead of DATABASE_URL", () => {
  const qaUrl = "postgresql://habesha_migration_test@127.0.0.1:55432/habesha_sites_qa_20261127";
  assert.throws(() => parseEnvironment({
    NODE_ENV: "development",
    HABESHA_RUNTIME_MODE: "qa",
    QA_DATABASE_URL: qaUrl,
  }, {}), /process-supplied runtime mode, QA database URL, and password/u);

  const config = parseEnvironment({
    NODE_ENV: "development",
    HABESHA_RUNTIME_MODE: "qa",
    QA_DATABASE_URL: qaUrl,
    DATABASE_URL: "postgresql://dev-user@localhost:5432/habesha_sites_dev",
  }, { HABESHA_RUNTIME_MODE: "qa", QA_DATABASE_URL: qaUrl, PGPASSWORD: "test-only-password" });
  assert.equal(config.HABESHA_RUNTIME_MODE, "qa");
  assert.equal(config.DATABASE_URL, qaUrl);
});

test("QA mode rejects missing, malformed, wrong-target, or credential-bearing QA URLs without echoing them", () => {
  const qaUrl = "postgresql://habesha_migration_test@127.0.0.1:55432/habesha_sites_qa_20261127";
  const explicitMode = { HABESHA_RUNTIME_MODE: "qa", PGPASSWORD: "test-only-password" };
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", HABESHA_RUNTIME_MODE: "qa" }, explicitMode), /process-supplied/u);
  assert.throws(() => parseEnvironment({
    NODE_ENV: "development",
    HABESHA_RUNTIME_MODE: "qa",
    QA_DATABASE_URL: qaUrl,
  }, { HABESHA_RUNTIME_MODE: "qa", QA_DATABASE_URL: qaUrl }), /password configuration/u);
  for (const badUrl of [
    "not-a-url",
    "postgresql://habesha_migration_test@localhost:55432/habesha_sites_qa_20261127",
    "postgresql://habesha_migration_test@127.0.0.1:5432/habesha_sites_qa_20261127",
    "postgresql://habesha_migration_test@127.0.0.1:55432/habesha_sites_dev",
    "postgresql://private-user:private-password@127.0.0.1:55432/habesha_sites_qa_20261127",
  ]) {
    assert.throws(() => parseEnvironment({
      NODE_ENV: "development",
      HABESHA_RUNTIME_MODE: "qa",
      QA_DATABASE_URL: badUrl,
    }, { ...explicitMode, QA_DATABASE_URL: badUrl }), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /QA database configuration is invalid/u);
      assert.equal(error.message.includes("private-user"), false);
      assert.equal(error.message.includes("private-password"), false);
      return true;
    });
  }
});

test("DATABASE_TARGET_CLASS=test does not activate QA mode", () => {
  const config = parseEnvironment({
    NODE_ENV: "development",
    DATABASE_TARGET_CLASS: "test",
    DATABASE_URL: "postgresql://test-user@127.0.0.1:55432/some_test_database",
  });
  assert.equal(config.HABESHA_RUNTIME_MODE, "standard");
  assert.equal(config.DATABASE_URL, "postgresql://test-user@127.0.0.1:55432/some_test_database");
});

test("QA ignores root SMTP and media overrides, selecting isolated QA media storage", () => {
  const qaUrl = "postgresql://habesha_migration_test@127.0.0.1:55432/habesha_sites_qa_20261127";
  const config = parseEnvironment({
    NODE_ENV: "development",
    HABESHA_RUNTIME_MODE: "qa",
    QA_DATABASE_URL: qaUrl,
    MAIL_HOST: "smtp.example.test",
    MAIL_USER: "qa-mail-user",
    MAIL_PASSWORD: "qa-mail-password",
    MAIL_FROM: "qa@example.test",
    MEDIA_STORAGE_DIR: "shared-media",
  }, { HABESHA_RUNTIME_MODE: "qa", QA_DATABASE_URL: qaUrl, PGPASSWORD: "test-only-password" });
  assert.equal(config.MAIL, undefined);
  assert.equal(config.MEDIA_STORAGE_DIR, resolve(dirname(rootEnvPath), "var/qa-media"));
  assert.equal(config.STANDARD_MEDIA_STORAGE_DIR, resolve(dirname(rootEnvPath), "shared-media"));
});

test("requires an explicit valid CORS origin in production", () => {
  assert.throws(() => parseEnvironment({ NODE_ENV: "production" }), /CORS_ORIGIN is required in production/);
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "production", CORS_ORIGIN: "*" }),
    /CORS_ORIGIN must be/,
  );
  assert.equal(
    parseEnvironment({
      NODE_ENV: "production",
      CORS_ORIGIN: "https://sites.example.com",
      AUTH_COOKIE_SAME_SITE: "lax",
      SESSION_SECRET: "production-session-secret-at-least-32-bytes-long",
      CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: TEST_ACTIVATION_KEY,
    }).CORS_ORIGIN,
    "https://sites.example.com",
  );
});

test("requires explicit production cookie policy and a strong session secret", () => {
  assert.throws(() => parseEnvironment({
    NODE_ENV: "production", CORS_ORIGIN: "https://sites.example.com",
  }), /AUTH_COOKIE_SAME_SITE must be explicitly set/);
  assert.throws(() => parseEnvironment({
    NODE_ENV: "production",
    CORS_ORIGIN: "https://sites.example.com",
    AUTH_COOKIE_SAME_SITE: "lax",
  }), /SESSION_SECRET is required/);
  assert.throws(() => parseEnvironment({
    NODE_ENV: "production",
    CORS_ORIGIN: "https://sites.example.com",
    AUTH_COOKIE_SAME_SITE: "lax",
    SESSION_SECRET: "short",
  }), /at least 32 UTF-8 bytes/);
  assert.equal(parseEnvironment({
    NODE_ENV: "production",
    CORS_ORIGIN: "https://sites.example.com",
    AUTH_COOKIE_SAME_SITE: "none",
    SESSION_SECRET: "production-session-secret-at-least-32-bytes-long",
    CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: TEST_ACTIVATION_KEY,
  }).AUTH_COOKIE_SAME_SITE, "none");
});

test("requires a valid customer activation token encryption key in production only", () => {
  const production = {
    NODE_ENV: "production",
    CORS_ORIGIN: "https://sites.example.com",
    AUTH_COOKIE_SAME_SITE: "lax",
    SESSION_SECRET: "production-session-secret-at-least-32-bytes-long",
  };
  assert.throws(() => parseEnvironment(production), /CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY is required in production/);
  assert.throws(() => parseEnvironment({ ...production, CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: "   " }), /required in production/);
  assert.throws(
    () => parseEnvironment({ ...production, CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString("base64") }),
    /base64-encoded 32-byte key/,
  );
  assert.equal(
    parseEnvironment({ ...production, CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: TEST_ACTIVATION_KEY }).CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY,
    TEST_ACTIVATION_KEY,
  );
  assert.equal(parseEnvironment({ NODE_ENV: "development" }).CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY, undefined);
});

test("requires tests to provide their explicit test origin", () => {
  assert.throws(() => parseEnvironment({ NODE_ENV: "test" }), /CORS_ORIGIN is required in test/);
  assert.equal(env.NODE_ENV, "test");
  assert.equal(env.CORS_ORIGIN, "http://localhost:4173");
});

test("rejects invalid environment configuration", () => {
  assert.throws(() => parseEnvironment({ NODE_ENV: "staging" }), /NODE_ENV must be/);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", PORT: "0" }), /PORT must be/);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS: "999" }), /ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS/u);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE: "1001" }), /ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE/u);
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "development", CORS_ORIGIN: "https://example.com/path" }),
    /CORS_ORIGIN must contain only one HTTP or HTTPS origin/,
  );
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_CIDRS: "proxy.internal" }),
    /valid IPv4 or IPv6/,
  );
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "development", AUTH_COOKIE_SAME_SITE: "none" }),
    /supported only in production/,
  );
  assert.deepEqual(parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_CIDRS: "127.0.0.1, 10.0.0.0/8" }).TRUSTED_PROXY_CIDRS,
    ["127.0.0.1", "10.0.0.0/8"]);
});

test("trusts proxies by hop count as an alternative to CIDRs, never both", () => {
  const unset = parseEnvironment({ NODE_ENV: "development" });
  assert.equal(unset.TRUSTED_PROXY_HOPS, undefined);
  assert.deepEqual(unset.TRUSTED_PROXY_CIDRS, []);
  assert.equal(parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_HOPS: " 1 " }).TRUSTED_PROXY_HOPS, 1);
  assert.equal(parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_HOPS: "10" }).TRUSTED_PROXY_HOPS, 10);
  assert.equal(parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_HOPS: "" }).TRUSTED_PROXY_HOPS, undefined);
  for (const value of ["0", "11", "-1", "1.5", "one", "true", "1e1"]) {
    assert.throws(() => parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_HOPS: value }), /TRUSTED_PROXY_HOPS must be an integer between 1 and 10/u, value);
  }
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_CIDRS: "10.0.0.0/8", TRUSTED_PROXY_HOPS: "1" }),
    /either TRUSTED_PROXY_CIDRS or TRUSTED_PROXY_HOPS, not both/u,
  );
  assert.deepEqual(parseEnvironment({ NODE_ENV: "development", TRUSTED_PROXY_CIDRS: " ", TRUSTED_PROXY_HOPS: "1" }).TRUSTED_PROXY_HOPS, 1);
});

test("login proxy debug logging is off unless explicitly enabled", () => {
  assert.equal(parseEnvironment({ NODE_ENV: "development" }).DEBUG_LOGIN_PROXY_HEADERS, false);
  assert.equal(parseEnvironment({ NODE_ENV: "development", DEBUG_LOGIN_PROXY_HEADERS: "false" }).DEBUG_LOGIN_PROXY_HEADERS, false);
  assert.equal(parseEnvironment({ NODE_ENV: "development", DEBUG_LOGIN_PROXY_HEADERS: "TRUE" }).DEBUG_LOGIN_PROXY_HEADERS, true);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", DEBUG_LOGIN_PROXY_HEADERS: "1" }), /DEBUG_LOGIN_PROXY_HEADERS must be true or false/u);
});

test("validates optional SMTP configuration as a complete tuple", () => {
  assert.equal(parseEnvironment({ NODE_ENV: "development" }).MAIL, undefined);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", MAIL_HOST: "smtp.example.test" }), /must be configured together/u);
  const config = parseEnvironment({ NODE_ENV: "development", MAIL_HOST: "smtp.example.test", MAIL_USER: "sender", MAIL_PASSWORD: "secret", MAIL_FROM: "Habesha <no-reply@example.test>" });
  assert.equal(config.MAIL?.port, 587);
  assert.equal(config.MAIL?.secure, false);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", MAIL_HOST: "smtp.example.test", MAIL_USER: "sender", MAIL_PASSWORD: "secret", MAIL_FROM: "no-reply@example.test", MAIL_PORT: "70000" }), /MAIL_PORT/u);
});

test("Gemini configuration is optional at startup and has a validated model default", () => {
  const config = parseEnvironment({ NODE_ENV: "development" });
  assert.equal(config.GEMINI_API_KEY, undefined);
  assert.equal(config.GEMINI_MODEL, "gemini-3.8-flash");
  assert.equal(config.GEMINI_REQUEST_TIMEOUT_MS, 90_000);
  const override = parseEnvironment({ NODE_ENV: "development", GEMINI_API_KEY: "  server-secret  ", GEMINI_MODEL: "gemini-custom-flash" });
  assert.equal(override.GEMINI_API_KEY, "server-secret");
  assert.equal(override.GEMINI_MODEL, "gemini-custom-flash");
  assert.equal(parseEnvironment({ NODE_ENV: "development", GEMINI_REQUEST_TIMEOUT_MS: "60000" }).GEMINI_REQUEST_TIMEOUT_MS, 60_000);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", GEMINI_REQUEST_TIMEOUT_MS: "999999" }), /GEMINI_REQUEST_TIMEOUT_MS/u);
  assert.throws(() => parseEnvironment({ NODE_ENV: "development", GEMINI_MODEL: "invalid model;" }), /GEMINI_MODEL/u);
});

const PRODUCTION_BASE = {
  NODE_ENV: "production",
  CORS_ORIGIN: "https://sites.example.com",
  AUTH_COOKIE_SAME_SITE: "lax",
  SESSION_SECRET: "production-session-secret-at-least-32-bytes-long",
  CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: TEST_ACTIVATION_KEY,
};
// Placeholder test values only; no real bucket or credentials.
const S3_SETTINGS = {
  MEDIA_STORAGE_DRIVER: "s3",
  S3_ENDPOINT: "https://objects.example.test/",
  S3_REGION: "us-east-1",
  S3_BUCKET: "habesha-media-test",
  S3_ACCESS_KEY_ID: "test-access-key",
  S3_SECRET_ACCESS_KEY: "test-secret-key",
};

test("media storage defaults to the local driver and rejects unknown drivers", () => {
  assert.deepEqual(parseEnvironment(PRODUCTION_BASE).MEDIA_STORAGE, { driver: "local" });
  assert.deepEqual(parseEnvironment({ ...PRODUCTION_BASE, MEDIA_STORAGE_DRIVER: " LOCAL " }).MEDIA_STORAGE, { driver: "local" });
  assert.throws(() => parseEnvironment({ ...PRODUCTION_BASE, MEDIA_STORAGE_DRIVER: "gcs" }), /MEDIA_STORAGE_DRIVER must be local or s3/u);
});

test("the s3 media driver parses endpoint, path style, and a normalized key prefix", () => {
  const settings = parseEnvironment({ ...PRODUCTION_BASE, ...S3_SETTINGS, S3_FORCE_PATH_STYLE: "TRUE", S3_KEY_PREFIX: "prod/habesha" }).MEDIA_STORAGE;
  assert.deepEqual(settings, {
    driver: "s3",
    endpoint: "https://objects.example.test",
    region: "us-east-1",
    bucket: "habesha-media-test",
    accessKeyId: "test-access-key",
    secretAccessKey: "test-secret-key",
    forcePathStyle: true,
    keyPrefix: "prod/habesha/",
  });
  const defaults = parseEnvironment({ ...PRODUCTION_BASE, ...S3_SETTINGS, S3_ENDPOINT: "" }).MEDIA_STORAGE;
  assert.equal(defaults.driver, "s3");
  if (defaults.driver === "s3") {
    assert.equal(defaults.endpoint, undefined);
    assert.equal(defaults.forcePathStyle, false);
    assert.equal(defaults.keyPrefix, "");
  }
});

test("the s3 media driver fails startup when required settings are missing", () => {
  for (const name of ["S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const) {
    assert.throws(
      () => parseEnvironment({ ...PRODUCTION_BASE, ...S3_SETTINGS, [name]: " " }),
      new RegExp(`MEDIA_STORAGE_DRIVER=s3 requires ${name}`, "u"),
      name,
    );
  }
  assert.throws(() => parseEnvironment({ ...PRODUCTION_BASE, MEDIA_STORAGE_DRIVER: "s3" }), /requires S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY/u);
});

test("the s3 media driver rejects unsafe or malformed settings", () => {
  const invalid: [Record<string, string>, RegExp][] = [
    [{ S3_ENDPOINT: "ftp://objects.example.test" }, /S3_ENDPOINT must be a valid absolute HTTP\(S\) URL/u],
    [{ S3_ENDPOINT: "not a url" }, /S3_ENDPOINT must be a valid absolute HTTP\(S\) URL/u],
    [{ S3_ENDPOINT: "http://objects.example.test" }, /S3_ENDPOINT must use HTTPS in production/u],
    [{ S3_ENDPOINT: "https://user:pass@objects.example.test" }, /must not contain credentials/u],
    [{ S3_BUCKET: "Bad_Bucket" }, /S3_BUCKET must be a valid bucket name/u],
    [{ S3_REGION: "US EAST" }, /S3_REGION must contain only/u],
    [{ S3_FORCE_PATH_STYLE: "yes" }, /S3_FORCE_PATH_STYLE must be true or false/u],
    [{ S3_KEY_PREFIX: "/leading" }, /S3_KEY_PREFIX/u],
    [{ S3_KEY_PREFIX: "a/../b" }, /S3_KEY_PREFIX/u],
    [{ S3_KEY_PREFIX: "a//b" }, /S3_KEY_PREFIX/u],
    [{ S3_KEY_PREFIX: "has space" }, /S3_KEY_PREFIX/u],
  ];
  for (const [override, message] of invalid) {
    assert.throws(() => parseEnvironment({ ...PRODUCTION_BASE, ...S3_SETTINGS, ...override }), message, JSON.stringify(override));
  }
  // Plain HTTP endpoints (for example a local MinIO) are allowed outside production.
  const development = parseEnvironment({ NODE_ENV: "development", ...S3_SETTINGS, S3_ENDPOINT: "http://127.0.0.1:9000" }).MEDIA_STORAGE;
  assert.equal(development.driver === "s3" && development.endpoint, "http://127.0.0.1:9000");
});

test("QA mode refuses the s3 media driver so QA never shares a bucket", () => {
  // The media check runs before QA database validation, so this placeholder URL is never used.
  const qaUrl = "postgresql://qa@127.0.0.1:55432/placeholder";
  const launch = { HABESHA_RUNTIME_MODE: "qa", QA_DATABASE_URL: qaUrl, PGPASSWORD: "test-only-password" };
  assert.throws(
    () => parseEnvironment({ NODE_ENV: "development", ...launch, ...S3_SETTINGS }, launch),
    /MEDIA_STORAGE_DRIVER=s3 is not supported in QA mode/u,
  );
});

test("image hosting defaults to storage and validates the Cloudinary keys as a set", () => {
  const cloudinary = { CLOUDINARY_CLOUD_NAME: "demo-cloud", CLOUDINARY_API_KEY: "123456789012345", CLOUDINARY_API_SECRET: "s3cr3t-Value_ForTests-Only1" };
  assert.deepEqual(parseEnvironment({ NODE_ENV: "development" }).IMAGE_HOSTING, { uploadProvider: "storage" });
  const enabled = parseEnvironment({ NODE_ENV: "development", IMAGE_UPLOAD_PROVIDER: "cloudinary", ...cloudinary, CLOUDINARY_FOLDER_PREFIX: "staging" }).IMAGE_HOSTING;
  assert.equal(enabled.uploadProvider, "cloudinary");
  assert.deepEqual(enabled.cloudinary, { cloudName: "demo-cloud", apiKey: "123456789012345", apiSecret: "s3cr3t-Value_ForTests-Only1", folderPrefix: "staging" });
  // Keys without the switch keep existing Cloudinary images served while new uploads go to storage.
  assert.equal(parseEnvironment({ NODE_ENV: "development", ...cloudinary }).IMAGE_HOSTING.cloudinary?.cloudName, "demo-cloud");
  for (const [overrides, pattern] of [
    [{ IMAGE_UPLOAD_PROVIDER: "cloudinary" }, /CLOUDINARY/u],
    [{ IMAGE_UPLOAD_PROVIDER: "s3" }, /IMAGE_UPLOAD_PROVIDER/u],
    [{ ...cloudinary, CLOUDINARY_API_SECRET: "" }, /CLOUDINARY/u],
    [{ ...cloudinary, CLOUDINARY_CLOUD_NAME: "bad/name" }, /CLOUDINARY_CLOUD_NAME/u],
    [{ ...cloudinary, CLOUDINARY_API_KEY: "not-a-key" }, /CLOUDINARY_API_KEY/u],
    [{ ...cloudinary, CLOUDINARY_FOLDER_PREFIX: "../platform" }, /CLOUDINARY_FOLDER_PREFIX/u],
  ] as const) {
    assert.throws(() => parseEnvironment({ NODE_ENV: "development", ...overrides }), (error) => error instanceof Error && pattern.test(error.message) && !error.message.includes("s3cr3t"));
  }
});
