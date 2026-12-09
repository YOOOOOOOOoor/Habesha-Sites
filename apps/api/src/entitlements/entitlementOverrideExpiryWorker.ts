import { env } from "../config/env.js";
import { getApiDatabasePool } from "../database/pool.js";
import { safeWorkerErrorCategory } from "../database/safeWorkerErrorCategory.js";
import { processExpiredEntitlementOverrides } from "./entitlementService.js";

export interface ExpiryWorkerLogger {
  info(record: Record<string, unknown>): void;
  error(record: Record<string, unknown>): void;
}

export interface EntitlementOverrideExpiryWorkerOptions {
  intervalMs?: number;
  batchSize?: number;
  processBatch?: (batchSize: number) => Promise<number>;
  logger?: ExpiryWorkerLogger;
  timers?: {
    setInterval: typeof setInterval;
    clearInterval: typeof clearInterval;
  };
}

/** Start a retryable, non-overlapping worker. Database locks coordinate API instances. */
export function startEntitlementOverrideExpiryWorker(options: EntitlementOverrideExpiryWorkerOptions = {}): () => Promise<void> {
  const intervalMs = options.intervalMs ?? env.ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS;
  const batchSize = options.batchSize ?? env.ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE;
  if (!Number.isInteger(intervalMs) || intervalMs < 1_000 || intervalMs > 3_600_000) throw new Error("Expiry worker interval must be between 1000 and 3600000 milliseconds.");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) throw new Error("Expiry worker batch size must be between 1 and 1000.");

  const logger = options.logger ?? {
    info: (record: Record<string, unknown>) => console.info(JSON.stringify(record)),
    error: (record: Record<string, unknown>) => console.error(JSON.stringify(record)),
  };
  const processBatch = options.processBatch ?? ((size: number) => processExpiredEntitlementOverrides(size, getApiDatabasePool));
  const setIntervalFn = options.timers?.setInterval ?? setInterval;
  const clearIntervalFn = options.timers?.clearInterval ?? clearInterval;
  let stopped = false;
  let inFlight: Promise<void> | undefined;

  const runBatch = (): Promise<void> => {
    if (stopped || inFlight) return inFlight ?? Promise.resolve();
    const operation = (async () => {
      try {
        const processed = await processBatch(batchSize);
        logger.info({ event: "entitlement_override_expiry.batch_completed", processed, batchSize });
      } catch (error) {
        logger.error({
          event: "entitlement_override_expiry.batch_failed",
          batchSize,
          errorCategory: safeWorkerErrorCategory(error),
        });
      } finally {
        inFlight = undefined;
      }
    })();
    inFlight = operation;
    return operation;
  };

  const timer = setIntervalFn(() => { void runBatch(); }, intervalMs);
  if (typeof timer === "object" && timer !== null && "unref" in timer && typeof timer.unref === "function") timer.unref();
  void runBatch();

  return async () => {
    if (!stopped) {
      stopped = true;
      clearIntervalFn(timer);
    }
    await inFlight;
  };
}
