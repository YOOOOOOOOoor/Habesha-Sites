import { config as loadDotEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import { assertApprovedQaDatabaseUrl } from "../database/qaDatabase.js";

export const rootEnvPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../.env");
export const qaEnvPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../.env.qa");
const launchingEnvironment = {
  HABESHA_RUNTIME_MODE: process.env.HABESHA_RUNTIME_MODE,
  QA_DATABASE_URL: process.env.QA_DATABASE_URL,
  PGPASSWORD: process.env.PGPASSWORD,
};
// QA must never import the root development DATABASE_URL (or any other root
// secrets). Its launcher supplies the approved target and password directly.
if (process.env.HABESHA_RUNTIME_MODE?.trim() !== "qa") {
  loadDotEnv({ path: rootEnvPath });
}
const runtimeEnvironment: NodeJS.ProcessEnv = { ...process.env };
if (process.env.HABESHA_RUNTIME_MODE?.trim() === "qa") {
  // Read QA settings into an isolated object. The activation key always comes
  // from .env.qa in QA mode; QA never imports root .env secrets for it.
  const qaEnvironment: NodeJS.ProcessEnv = {};
  loadDotEnv({ path: qaEnvPath, processEnv: qaEnvironment });
  runtimeEnvironment.CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY = qaEnvironment.CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY;
  // Keep the existing isolated Gemini fallback behavior for local QA.
  const rootGeminiEnvironment: NodeJS.ProcessEnv = {};
  loadDotEnv({ path: rootEnvPath, processEnv: rootGeminiEnvironment });
  if (!runtimeEnvironment.GEMINI_API_KEY?.trim()) runtimeEnvironment.GEMINI_API_KEY = qaEnvironment.GEMINI_API_KEY?.trim() || rootGeminiEnvironment.GEMINI_API_KEY;
  if (!runtimeEnvironment.GEMINI_MODEL?.trim()) runtimeEnvironment.GEMINI_MODEL = qaEnvironment.GEMINI_MODEL?.trim() || rootGeminiEnvironment.GEMINI_MODEL;
}

type NodeEnvironment = "development" | "test" | "production";
export type HabeshaRuntimeMode = "standard" | "qa";
type CookieSameSite = "lax" | "none";

function readNodeEnvironment(value: string | undefined): NodeEnvironment {
  const normalized = value ?? "development";
  if (normalized === "development" || normalized === "test" || normalized === "production") {
    return normalized;
  }
  throw new Error("NODE_ENV must be development, test, or production.");
}

function readPort(value: string | undefined): number {
  if (value === undefined || value === "") return 3001;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

function readShutdownGracePeriod(value: string | undefined): number {
  if (value === undefined || value === "") return 10_000;
  const milliseconds = Number(value);
  if (!Number.isInteger(milliseconds) || milliseconds < 1_000 || milliseconds > 120_000) {
    throw new Error("SHUTDOWN_GRACE_PERIOD_MS must be an integer between 1000 and 120000.");
  }
  return milliseconds;
}

function readEntitlementOverrideExpiryInterval(value: string | undefined): number {
  if (value === undefined || value === "") return 60_000;
  const milliseconds = Number(value);
  if (!Number.isInteger(milliseconds) || milliseconds < 1_000 || milliseconds > 3_600_000) {
    throw new Error("ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS must be an integer between 1000 and 3600000.");
  }
  return milliseconds;
}

function readEntitlementOverrideExpiryBatchSize(value: string | undefined): number {
  if (value === undefined || value === "") return 100;
  const size = Number(value);
  if (!Number.isInteger(size) || size < 1 || size > 1_000) {
    throw new Error("ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE must be an integer between 1 and 1000.");
  }
  return size;
}

function readCorsOrigin(value: string | undefined, nodeEnvironment: NodeEnvironment): string {
  const origin = value?.trim();
  if (!origin) {
    if (nodeEnvironment === "production") {
      throw new Error("CORS_ORIGIN is required in production.");
    }
    if (nodeEnvironment === "test") {
      throw new Error("CORS_ORIGIN is required in test.");
    }
    return "http://localhost:5173";
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error("CORS_ORIGIN must be a valid absolute origin URL.");
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.origin !== origin) {
    throw new Error("CORS_ORIGIN must contain only one HTTP or HTTPS origin.");
  }
  return origin;
}

export const GOOGLE_OAUTH_CALLBACK_PATH = "/api/v1/auth/google/callback";
export interface GoogleOAuthSettings { clientId: string; clientSecret: string; redirectOrigin: string; redirectUri: string; }

function readRedirectOrigin(name: string, value: string, nodeEnvironment: NodeEnvironment): string {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error(`${name} must be a valid absolute origin URL.`); }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || (parsed.pathname !== "/" && parsed.pathname !== "")
    || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error(`${name} must contain only one HTTP or HTTPS origin.`);
  }
  if (nodeEnvironment === "production" && parsed.protocol !== "https:") throw new Error(`${name} must use HTTPS in production.`);
  return parsed.origin;
}

/**
 * Customer "Continue with Google". Both credentials or neither: with neither, the sign-in pages hide the
 * Google button. Google redirects back to <origin>/api/v1/auth/google/callback, where <origin> is
 * GOOGLE_OAUTH_REDIRECT_ORIGIN, else PUBLIC_SITE_ORIGIN, else CORS_ORIGIN (the browser-facing origin).
 */
export function readGoogleOAuthSettings(source: NodeJS.ProcessEnv, nodeEnvironment: NodeEnvironment, corsOrigin: string): GoogleOAuthSettings | undefined {
  const clientId = source.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = source.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId && !clientSecret) return undefined;
  if (!clientId || !clientSecret) throw new Error("GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must be configured together.");
  if (!/^[0-9]{6,32}-[a-z0-9]{8,64}\.apps\.googleusercontent\.com$/u.test(clientId)) {
    throw new Error("GOOGLE_OAUTH_CLIENT_ID must be an OAuth client ID ending in .apps.googleusercontent.com.");
  }
  if (!/^[A-Za-z0-9_-]{16,128}$/u.test(clientSecret)) throw new Error("GOOGLE_OAUTH_CLIENT_SECRET must be the client secret from Google Cloud Console.");
  const explicit = source.GOOGLE_OAUTH_REDIRECT_ORIGIN?.trim();
  const publicOrigin = source.PUBLIC_SITE_ORIGIN?.trim();
  const redirectOrigin = explicit
    ? readRedirectOrigin("GOOGLE_OAUTH_REDIRECT_ORIGIN", explicit, nodeEnvironment)
    : publicOrigin
      ? readRedirectOrigin("PUBLIC_SITE_ORIGIN", publicOrigin, nodeEnvironment)
      : readRedirectOrigin("CORS_ORIGIN", corsOrigin, nodeEnvironment);
  return Object.freeze({ clientId, clientSecret, redirectOrigin, redirectUri: `${redirectOrigin}${GOOGLE_OAUTH_CALLBACK_PATH}` });
}

function readCookieSameSite(value: string | undefined, nodeEnvironment: NodeEnvironment): CookieSameSite {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) {
    if (nodeEnvironment === "production") {
      throw new Error("AUTH_COOKIE_SAME_SITE must be explicitly set in production.");
    }
    return "lax";
  }
  if (normalized === "lax") return normalized;
  if (normalized === "none" && nodeEnvironment === "production") return normalized;
  if (normalized === "none") throw new Error("AUTH_COOKIE_SAME_SITE=none is supported only in production, where cookies are Secure.");
  throw new Error("AUTH_COOKIE_SAME_SITE must be lax or none.");
}

function readSessionSecret(value: string | undefined, nodeEnvironment: NodeEnvironment): string | undefined {
  const secret = value?.trim();
  if (!secret) {
    if (nodeEnvironment === "production") throw new Error("SESSION_SECRET is required in production.");
    return undefined;
  }
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 UTF-8 bytes when provided.");
  }
  return secret;
}

function readActivationTokenEncryptionKey(value: string | undefined, nodeEnvironment: NodeEnvironment): string | undefined {
  const key = value?.trim();
  if (!key) {
    // Activation, Owner invitation, and team invitation links cannot be issued or recovered without this key.
    if (nodeEnvironment === "production") throw new Error("CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY is required in production.");
    return undefined;
  }
  let decoded: Buffer;
  try { decoded = Buffer.from(key, "base64"); } catch { throw new Error("CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key."); }
  if (decoded.length !== 32 || decoded.toString("base64") !== key) throw new Error("CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

function readTrustedProxyCidrs(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  const entries = value.split(",").map((entry) => entry.trim());
  if (entries.some((entry) => !entry)) throw new Error("TRUSTED_PROXY_CIDRS must contain comma-separated IP addresses or CIDRs.");
  for (const entry of entries) {
    const [address, prefix, ...extra] = entry.split("/");
    const family = isIP(address);
    const maxPrefix = family === 4 ? 32 : family === 6 ? 128 : -1;
    if (maxPrefix < 0 || extra.length > 0) {
      throw new Error("TRUSTED_PROXY_CIDRS entries must be valid IPv4 or IPv6 addresses, optionally with a CIDR prefix.");
    }
    if (prefix !== undefined && (!/^\d+$/u.test(prefix) || Number(prefix) > maxPrefix)) {
      throw new Error("TRUSTED_PROXY_CIDRS contains an invalid CIDR prefix.");
    }
  }
  return [...new Set(entries)];
}

/**
 * Number of reverse proxies in front of the app, counted from the app outwards. Use this instead of
 * TRUSTED_PROXY_CIDRS when the proxy's address is not stable or not known (for example Render).
 */
function readTrustedProxyHops(value: string | undefined): number | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/u.test(trimmed) || Number(trimmed) < 1 || Number(trimmed) > 10) {
    throw new Error("TRUSTED_PROXY_HOPS must be an integer between 1 and 10.");
  }
  return Number(trimmed);
}

function readOptionalBoolean(name: string, value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || normalized === "false") return false;
  if (normalized === "true") return true;
  throw new Error(`${name} must be true or false.`);
}

function readDatabaseUrl(value: string | undefined): string | undefined {
  const databaseUrl = value?.trim();
  if (!databaseUrl) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL when provided.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres or postgresql protocol.");
  }
  return databaseUrl;
}

function readGeminiModel(value: string | undefined): string {
  const model = value?.trim() || "gemini-3.8-flash";
  if (!/^[A-Za-z0-9._-]{1,100}$/u.test(model)) throw new Error("GEMINI_MODEL must be a model identifier of at most 100 letters, numbers, dots, underscores, or hyphens.");
  return model;
}

function readGeminiRequestTimeout(value: string | undefined): number {
  if (value === undefined || value === "") return 90_000;
  const milliseconds = Number(value);
  if (!Number.isInteger(milliseconds) || milliseconds < 10_000 || milliseconds > 120_000) {
    throw new Error("GEMINI_REQUEST_TIMEOUT_MS must be an integer between 10000 and 120000.");
  }
  return milliseconds;
}

function readGoogleCloudProjectId(value: string | undefined): string | undefined {
  const projectId = value?.trim();
  if (!projectId) return undefined;
  if (projectId.length > 63 || !/^[a-z][a-z0-9-]*[a-z0-9]$/u.test(projectId)) throw new Error("GOOGLE_CLOUD_PROJECT_ID must be a valid Google Cloud project ID.");
  return projectId;
}

function readGoogleCloudProjectNumber(value: string | undefined): string | undefined {
  const projectNumber = value?.trim();
  if (!projectNumber) return undefined;
  if (!/^\d{1,20}$/u.test(projectNumber)) throw new Error("GOOGLE_CLOUD_PROJECT_NUMBER must be a numeric Google Cloud project number.");
  return projectNumber;
}

type DatabaseTargetClass = "development" | "test" | "production";

function readDatabaseTargetClass(value: string | undefined): DatabaseTargetClass | undefined {
  if (value === undefined || value === "") return undefined;
  if (value === "development" || value === "test" || value === "production") return value;
  throw new Error("DATABASE_TARGET_CLASS must be development, test, or production when provided.");
}

function readMediaStorageDirectory(value: string | undefined): string {
  const configured = value?.trim();
  return resolve(dirname(rootEnvPath), configured || "var/media");
}

export type MediaStorageSettings =
  | Readonly<{ driver: "local" }>
  | Readonly<{
    driver: "s3";
    endpoint?: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
    keyPrefix: string;
  }>;

function readS3Endpoint(value: string | undefined, nodeEnvironment: NodeEnvironment): string | undefined {
  const endpoint = value?.trim();
  if (!endpoint) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("S3_ENDPOINT must be a valid absolute HTTP(S) URL when provided.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("S3_ENDPOINT must be a valid absolute HTTP(S) URL when provided.");
  if (parsed.protocol === "http:" && nodeEnvironment === "production") throw new Error("S3_ENDPOINT must use HTTPS in production.");
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error("S3_ENDPOINT must not contain credentials, a query, or a fragment.");
  return parsed.toString().replace(/\/$/u, "");
}

function readS3KeyPrefix(value: string | undefined): string {
  const prefix = value?.trim() ?? "";
  if (!prefix) return "";
  if (
    prefix.length > 200
    || !/^[A-Za-z0-9!_.*'()/-]+$/u.test(prefix)
    || prefix.startsWith("/")
    || prefix.split("/").some((segment, index, segments) => segment === "." || segment === ".." || (segment === "" && index < segments.length - 1))
  ) {
    throw new Error("S3_KEY_PREFIX must be at most 200 safe characters (letters, numbers, and !_.*'()/-), without a leading slash, empty segments, or . / .. segments.");
  }
  return prefix.endsWith("/") ? prefix : `${prefix}/`;
}

export type ImageUploadProvider = "storage" | "cloudinary";

/** Cloudinary account for public website images. The API secret is server-only and never sent to a browser. */
export interface CloudinarySettings {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  /** Optional first folder segment (e.g. "dev"), so environments sharing one account keep separate folders. */
  folderPrefix?: string;
}

export interface ImageHostingSettings {
  /** Where new website, template-default and homepage images are uploaded. Payment receipts never use this. */
  uploadProvider: ImageUploadProvider;
  /** Present whenever the account is configured, also with uploadProvider=storage, so existing Cloudinary images keep working. */
  cloudinary?: CloudinarySettings;
}

function readImageHostingSettings(source: NodeJS.ProcessEnv, runtimeMode: HabeshaRuntimeMode): ImageHostingSettings {
  const provider = source.IMAGE_UPLOAD_PROVIDER?.trim().toLowerCase() || "storage";
  if (provider !== "storage" && provider !== "cloudinary") throw new Error("IMAGE_UPLOAD_PROVIDER must be storage or cloudinary.");
  const names = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const;
  const present = names.filter((name) => source[name]?.trim());
  const folderPrefixValue = source.CLOUDINARY_FOLDER_PREFIX?.trim();
  if (present.length === 0) {
    if (provider === "cloudinary") throw new Error(`IMAGE_UPLOAD_PROVIDER=cloudinary requires ${names.join(", ")}.`);
    if (folderPrefixValue) throw new Error("CLOUDINARY_FOLDER_PREFIX requires the Cloudinary account settings.");
    return Object.freeze({ uploadProvider: provider });
  }
  if (present.length !== names.length) throw new Error(`${names.join(", ")} must be configured together.`);
  // QA keeps its isolated local media; it must never upload into a real Cloudinary account.
  if (runtimeMode === "qa") throw new Error("Cloudinary image hosting is not supported in QA mode.");
  const cloudName = source.CLOUDINARY_CLOUD_NAME!.trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/u.test(cloudName)) throw new Error("CLOUDINARY_CLOUD_NAME must contain only letters, numbers, underscores, and hyphens.");
  const apiKey = source.CLOUDINARY_API_KEY!.trim();
  if (!/^[0-9]{6,32}$/u.test(apiKey)) throw new Error("CLOUDINARY_API_KEY must be the numeric API key from the Cloudinary console.");
  const apiSecret = source.CLOUDINARY_API_SECRET!.trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/u.test(apiSecret)) throw new Error("CLOUDINARY_API_SECRET must be the API secret from the Cloudinary console.");
  if (folderPrefixValue !== undefined && folderPrefixValue !== "" && !/^[a-z0-9][a-z0-9-]{0,39}$/u.test(folderPrefixValue)) {
    throw new Error("CLOUDINARY_FOLDER_PREFIX must be 1-40 lowercase letters, numbers, or hyphens.");
  }
  return Object.freeze({
    uploadProvider: provider,
    cloudinary: Object.freeze({ cloudName, apiKey, apiSecret, ...(folderPrefixValue ? { folderPrefix: folderPrefixValue } : {}) }),
  });
}

function readMediaStorageSettings(source: NodeJS.ProcessEnv, nodeEnvironment: NodeEnvironment, runtimeMode: HabeshaRuntimeMode): MediaStorageSettings {
  const driver = source.MEDIA_STORAGE_DRIVER?.trim().toLowerCase() || "local";
  if (driver !== "local" && driver !== "s3") throw new Error("MEDIA_STORAGE_DRIVER must be local or s3.");
  if (driver === "local") return Object.freeze({ driver });
  // QA keeps its isolated local media root; it must never share a bucket with a real deployment.
  if (runtimeMode === "qa") throw new Error("MEDIA_STORAGE_DRIVER=s3 is not supported in QA mode.");

  const required = ["S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;
  const missing = required.filter((name) => !source[name]?.trim());
  if (missing.length > 0) throw new Error(`MEDIA_STORAGE_DRIVER=s3 requires ${missing.join(", ")}.`);

  const region = source.S3_REGION!.trim();
  if (!/^[a-z0-9-]{1,64}$/u.test(region)) throw new Error("S3_REGION must contain only lowercase letters, numbers, and hyphens.");
  const bucket = source.S3_BUCKET!.trim();
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(bucket) || bucket.includes("..")) {
    throw new Error("S3_BUCKET must be a valid bucket name (3-63 lowercase letters, numbers, dots, or hyphens).");
  }
  const forcePathStyleValue = source.S3_FORCE_PATH_STYLE?.trim().toLowerCase();
  if (forcePathStyleValue && forcePathStyleValue !== "true" && forcePathStyleValue !== "false") {
    throw new Error("S3_FORCE_PATH_STYLE must be true or false.");
  }

  return Object.freeze({
    driver,
    endpoint: readS3Endpoint(source.S3_ENDPOINT, nodeEnvironment),
    region,
    bucket,
    accessKeyId: source.S3_ACCESS_KEY_ID!.trim(),
    // Secrets are used as given; only surrounding whitespace from env files is dropped.
    secretAccessKey: source.S3_SECRET_ACCESS_KEY!.trim(),
    forcePathStyle: forcePathStyleValue === "true",
    keyPrefix: readS3KeyPrefix(source.S3_KEY_PREFIX),
  });
}

function readMailSettings(source: NodeJS.ProcessEnv) {
  const host = source.MAIL_HOST?.trim();
  const user = source.MAIL_USER?.trim();
  const password = source.MAIL_PASSWORD;
  const from = source.MAIL_FROM?.trim();
  if (!host && !user && !password && !from) return undefined;
  if (!host || !user || !password || !from) throw new Error("MAIL_HOST, MAIL_USER, MAIL_PASSWORD, and MAIL_FROM must be configured together.");
  const portValue = source.MAIL_PORT?.trim();
  const port = portValue ? Number(portValue) : 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("MAIL_PORT must be an integer between 1 and 65535.");
  const secureValue = source.MAIL_SECURE?.trim().toLowerCase();
  if (secureValue && secureValue !== "true" && secureValue !== "false") throw new Error("MAIL_SECURE must be true or false.");
  return Object.freeze({ host, port, secure: secureValue ? secureValue === "true" : port === 465, user, password, from });
}

export function parseEnvironment(
  source: NodeJS.ProcessEnv,
  launchingSource: { HABESHA_RUNTIME_MODE?: string; QA_DATABASE_URL?: string; PGPASSWORD?: string } = source,
) {
  const NODE_ENV = readNodeEnvironment(source.NODE_ENV);
  const requestedRuntimeMode = source.HABESHA_RUNTIME_MODE?.trim();
  if (requestedRuntimeMode && requestedRuntimeMode !== "qa") {
    throw new Error("HABESHA_RUNTIME_MODE must be qa when provided.");
  }
  const HABESHA_RUNTIME_MODE: HabeshaRuntimeMode = requestedRuntimeMode === "qa" ? "qa" : "standard";
  const MEDIA_STORAGE = readMediaStorageSettings(source, NODE_ENV, HABESHA_RUNTIME_MODE);
  let DATABASE_URL: string | undefined;
  if (HABESHA_RUNTIME_MODE === "qa") {
    const explicitQaUrl = launchingSource.QA_DATABASE_URL?.trim();
    if (launchingSource.HABESHA_RUNTIME_MODE?.trim() !== "qa" || !explicitQaUrl || !launchingSource.PGPASSWORD) {
      throw new Error("QA mode requires process-supplied runtime mode, QA database URL, and password configuration.");
    }
    try {
      DATABASE_URL = readDatabaseUrl(explicitQaUrl);
      if (!DATABASE_URL) throw new Error("Missing QA database URL.");
      assertApprovedQaDatabaseUrl(DATABASE_URL);
    } catch {
      throw new Error("QA database configuration is invalid or does not match the approved target.");
    }
  } else {
    DATABASE_URL = readDatabaseUrl(source.DATABASE_URL);
  }
  const STANDARD_MEDIA_STORAGE_DIR = readMediaStorageDirectory(source.MEDIA_STORAGE_DIR);
  const MEDIA_STORAGE_DIR = HABESHA_RUNTIME_MODE === "qa"
    ? resolve(dirname(rootEnvPath), "var/qa-media")
    : STANDARD_MEDIA_STORAGE_DIR;
  const GOOGLE_CLOUD_PROJECT_ID = readGoogleCloudProjectId(source.GOOGLE_CLOUD_PROJECT_ID);
  const GOOGLE_CLOUD_PROJECT_NUMBER = readGoogleCloudProjectNumber(source.GOOGLE_CLOUD_PROJECT_NUMBER);
  if (Boolean(GOOGLE_CLOUD_PROJECT_ID) !== Boolean(GOOGLE_CLOUD_PROJECT_NUMBER)) {
    throw new Error("GOOGLE_CLOUD_PROJECT_ID and GOOGLE_CLOUD_PROJECT_NUMBER must be configured together.");
  }
  const TRUSTED_PROXY_CIDRS = readTrustedProxyCidrs(source.TRUSTED_PROXY_CIDRS);
  const TRUSTED_PROXY_HOPS = readTrustedProxyHops(source.TRUSTED_PROXY_HOPS);
  if (TRUSTED_PROXY_CIDRS.length > 0 && TRUSTED_PROXY_HOPS !== undefined) {
    throw new Error("Set either TRUSTED_PROXY_CIDRS or TRUSTED_PROXY_HOPS, not both.");
  }
  const CORS_ORIGIN = readCorsOrigin(source.CORS_ORIGIN, NODE_ENV);
  return Object.freeze({
    NODE_ENV,
    HABESHA_RUNTIME_MODE,
    PORT: readPort(source.PORT),
    SHUTDOWN_GRACE_PERIOD_MS: readShutdownGracePeriod(source.SHUTDOWN_GRACE_PERIOD_MS),
    ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS: readEntitlementOverrideExpiryInterval(source.ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS),
    ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE: readEntitlementOverrideExpiryBatchSize(source.ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE),
    CORS_ORIGIN,
    AUTH_COOKIE_SAME_SITE: readCookieSameSite(source.AUTH_COOKIE_SAME_SITE, NODE_ENV),
    SESSION_SECRET: readSessionSecret(source.SESSION_SECRET, NODE_ENV),
    CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY: readActivationTokenEncryptionKey(source.CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY, NODE_ENV),
    TRUSTED_PROXY_CIDRS,
    TRUSTED_PROXY_HOPS,
    /** Temporary diagnostics: logs proxy addressing for admin login requests. */
    DEBUG_LOGIN_PROXY_HEADERS: readOptionalBoolean("DEBUG_LOGIN_PROXY_HEADERS", source.DEBUG_LOGIN_PROXY_HEADERS),
    DATABASE_URL,
    DATABASE_TARGET_CLASS: readDatabaseTargetClass(source.DATABASE_TARGET_CLASS),
    MEDIA_STORAGE_DIR,
    STANDARD_MEDIA_STORAGE_DIR,
    MEDIA_STORAGE,
    IMAGE_HOSTING: readImageHostingSettings(source, HABESHA_RUNTIME_MODE),
    MAIL: HABESHA_RUNTIME_MODE === "qa" ? undefined : readMailSettings(source),
    GEMINI_API_KEY: source.GEMINI_API_KEY?.trim() || undefined,
    GEMINI_MODEL: readGeminiModel(source.GEMINI_MODEL),
    GEMINI_REQUEST_TIMEOUT_MS: readGeminiRequestTimeout(source.GEMINI_REQUEST_TIMEOUT_MS),
    GOOGLE_CLOUD_PROJECT_ID,
    GOOGLE_CLOUD_PROJECT_NUMBER,
    /** Customer Google sign-in; undefined hides the "Continue with Google" button. QA never signs in with Google. */
    GOOGLE_OAUTH: HABESHA_RUNTIME_MODE === "qa" ? undefined : readGoogleOAuthSettings(source, NODE_ENV, CORS_ORIGIN),
  });
}

export const env = parseEnvironment(runtimeEnvironment, launchingEnvironment);
if (env.HABESHA_RUNTIME_MODE === "qa" && !env.CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY) {
  throw new Error("QA requires CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY in the repository-root .env.qa file.");
}
