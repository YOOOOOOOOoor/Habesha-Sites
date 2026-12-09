const SAFE_NETWORK_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
]);

/** Returns a short diagnostic category without including raw database error text. */
export function safeWorkerErrorCategory(error: unknown): string {
  if (typeof error !== "object" || error === null || !("code" in error) || typeof error.code !== "string") {
    return "UNCLASSIFIED";
  }
  if (/^[0-9A-Z]{5}$/iu.test(error.code)) return `POSTGRES_${error.code.toUpperCase()}`;
  if (SAFE_NETWORK_ERROR_CODES.has(error.code)) return `NETWORK_${error.code}`;
  return "UNCLASSIFIED";
}
