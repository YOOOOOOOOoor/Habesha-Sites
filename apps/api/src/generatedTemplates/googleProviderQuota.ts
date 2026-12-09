import { GoogleAuth } from "google-auth-library";
import { env } from "../config/env.js";

const SERVICE = "generativelanguage.googleapis.com";
const CACHE_MS = 5 * 60_000;
const MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"] as const;
type Category = "Requests" | "Input tokens" | "Unclassified";
type TimeWindow = "per minute" | "per day" | "Unknown";
type Tier = "Free" | "Paid" | "Paid tier 2" | "Paid tier 3" | "Unspecified";
type Quota = { category: Category; tier: Tier; window: TimeWindow; priority: "priority" | "not priority" | "unspecified"; metric: string; unit: string; effectiveLimit: number | null; source: "Google Cloud Service Usage"; retrievedAt: string };
type ModelQuota = { modelId: string; status: "available" | "no_exact_model_quota" | "authentication_failed" | "permission_denied" | "api_error" | "not_configured"; quotas: Quota[] };
type Result = { provider: "google"; models: ModelQuota[]; retrievedAt: string | null };
class QuotaRequestError extends Error {
  constructor(readonly status: "authentication_failed" | "permission_denied" | "api_error", message: string) { super(message); }
}
let cache: { expiresAt: number; result: Result } | undefined;
let pending: Promise<Result> | undefined;
const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform.read-only"] });

async function googleGet(url: string): Promise<Record<string, unknown>> {
  let headers: HeadersInit;
  try {
    const client = await auth.getClient();
    headers = await client.getRequestHeaders(url);
  } catch {
    throw new QuotaRequestError("authentication_failed", "Google Cloud authentication could not be obtained.");
  }
  let response: Response;
  try { response = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) }); }
  catch { throw new QuotaRequestError("api_error", "Google Service Usage request failed."); }
  if (response.status === 401) throw new QuotaRequestError("authentication_failed", "Google Service Usage rejected authentication.");
  if (response.status === 403) throw new QuotaRequestError("permission_denied", "Google Service Usage denied access.");
  if (!response.ok) throw new QuotaRequestError("api_error", `Google Service Usage returned HTTP ${response.status}.`);
  try { return await response.json() as Record<string, unknown>; }
  catch { throw new QuotaRequestError("api_error", "Google Service Usage returned an invalid response."); }
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function categoryFor(metric: string, unit: string): Category {
  const text = `${metric} ${unit}`.toLowerCase();
  if (text.includes("token") && (text.includes("input") || text.includes("prompt"))) return "Input tokens";
  if (text.includes("request") || text.includes("generate_content")) return "Requests";
  return "Unclassified";
}

function windowFor(unit: string): TimeWindow {
  // UCUM time units are slash-delimited and may occur in any component position.
  const components = unit.toLowerCase().split("/").map((part) => part.replace(/[{}]/gu, "").trim());
  const perMinute = components.some((part) => part === "min" || part === "minute" || part === "minutes");
  const perDay = components.some((part) => part === "d" || part === "day" || part === "days");
  if (perMinute === perDay) return "Unknown";
  if (perMinute) return "per minute";
  if (perDay) return "per day";
  return "Unknown";
}

function tierFor(metric: string, dimensions: Record<string, unknown>): Tier {
  const metricName = metric.toLowerCase();
  // Check numbered paid tiers first so their names cannot be reduced to `paid_tier`.
  if (/(^|[^a-z0-9])paid_tier_2($|[^a-z0-9])/u.test(metricName)) return "Paid tier 2";
  if (/(^|[^a-z0-9])paid_tier_3($|[^a-z0-9])/u.test(metricName)) return "Paid tier 3";
  if (/(^|[^a-z0-9])free_tier($|[^a-z0-9])/u.test(metricName)) return "Free";
  if (/(^|[^a-z0-9])paid_tier(?!_[0-9])($|[^a-z0-9])/u.test(metricName)) return "Paid";
  const value = Object.entries(dimensions).find(([key]) => key === "tier" || key === "billing_tier" || key === "billingTier")?.[1];
  if (typeof value !== "string") return "Unspecified";
  const recognized = value.toLowerCase().replace(/[_-]+/gu, " ").trim();
  if (recognized === "free" || recognized === "free tier" || recognized === "free_tier") return "Free";
  if (recognized === "paid" || recognized === "paid tier" || recognized === "paid_tier") return "Paid";
  if (recognized === "paid tier 2") return "Paid tier 2";
  if (recognized === "paid tier 3") return "Paid tier 3";
  return "Unspecified";
}

function isBatchConcurrencyMetric(metric: string, limitName: string): boolean {
  return /batch.*concurr|concurr.*batch/iu.test(`${metric} ${limitName}`);
}

function priorityFor(dimensions: Record<string, unknown>): Quota["priority"] {
  const value = dimensions.priority;
  if (typeof value !== "string") return "unspecified";
  const normalized = value.toLowerCase().trim();
  if (normalized === "priority") return "priority";
  if (normalized === "standard" || normalized === "non_priority") return "not priority";
  return "unspecified";
}

function failedResult(status: ModelQuota["status"]): Result {
  return { provider: "google", models: MODELS.map((modelId) => ({ modelId, status, quotas: [] })), retrievedAt: null };
}

async function loadQuotas(): Promise<Result> {
  const projectNumber = env.GOOGLE_CLOUD_PROJECT_NUMBER;
  if (!projectNumber) return failedResult("not_configured");
  try {
    const metrics: Record<string, unknown>[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ view: "FULL", pageSize: "500" });
      if (pageToken) query.set("pageToken", pageToken);
      const page = await googleGet(`https://serviceusage.googleapis.com/v1beta1/projects/${encodeURIComponent(projectNumber)}/services/${SERVICE}/consumerQuotaMetrics?${query}`);
      metrics.push(...(Array.isArray(page.metrics) ? page.metrics as Record<string, unknown>[] : []));
      pageToken = typeof page.nextPageToken === "string" ? page.nextPageToken : undefined;
    } while (pageToken);

    const retrievedAt = new Date().toISOString();
    const models = MODELS.map((modelId): ModelQuota => {
      const quotas: Quota[] = [];
      let exactBucketFound = false;
      for (const metric of metrics) {
        const metricName = typeof metric.metric === "string" ? metric.metric : "";
        for (const limit of Array.isArray(metric.consumerQuotaLimits) ? metric.consumerQuotaLimits as Record<string, unknown>[] : []) {
          const unit = typeof limit.unit === "string" ? limit.unit : "";
          for (const bucket of Array.isArray(limit.quotaBuckets) ? limit.quotaBuckets as Record<string, unknown>[] : []) {
            const dimensions = bucket.dimensions && typeof bucket.dimensions === "object" ? bucket.dimensions as Record<string, unknown> : {};
            if (dimensions.model !== modelId) continue;
            exactBucketFound = true;
            const limitName = typeof limit.name === "string" ? limit.name : "";
            if (isBatchConcurrencyMetric(metricName, limitName)) continue;
            quotas.push({ category: categoryFor(metricName, unit), tier: tierFor(metricName, dimensions), window: windowFor(unit), priority: priorityFor(dimensions), metric: metricName, unit, effectiveLimit: numberOrNull(bucket.effectiveLimit), source: "Google Cloud Service Usage", retrievedAt });
          }
        }
      }
      return { modelId, status: exactBucketFound ? "available" : "no_exact_model_quota", quotas };
    });
    return { provider: "google", models, retrievedAt };
  } catch (error) {
    const status = error instanceof QuotaRequestError ? error.status : "api_error";
    return failedResult(status);
  }
}

function isSuccessful(result: Result): boolean {
  return result.models.every(({ status }) => status === "available" || status === "no_exact_model_quota");
}

export function getGoogleProviderQuota(): Promise<Result> {
  if (cache && cache.expiresAt > Date.now()) return Promise.resolve(cache.result);
  if (pending) return pending;
  pending = loadQuotas().then((result) => {
    if (isSuccessful(result)) cache = { result, expiresAt: Date.now() + CACHE_MS };
    return result;
  }).finally(() => { pending = undefined; });
  return pending;
}
