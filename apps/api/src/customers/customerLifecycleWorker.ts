import { env } from "../config/env.js";
import { getApiDatabasePool } from "../database/pool.js";
import { safeWorkerErrorCategory } from "../database/safeWorkerErrorCategory.js";
import { CUSTOMER_LIFECYCLE_WORKER_BATCH_SIZE, processDueCustomerLifecycles } from "./customerLifecycleService.js";

export interface CustomerLifecycleWorkerLogger {
  info(record: Record<string, unknown>): void;
  error(record: Record<string, unknown>): void;
}

export function startCustomerLifecycleWorker(options: {
  intervalMs?: number;
  batchSize?: number;
  processBatch?: (batchSize: number) => Promise<number>;
  logger?: CustomerLifecycleWorkerLogger;
  timers?: { setInterval: typeof setInterval; clearInterval: typeof clearInterval };
} = {}): () => Promise<void> {
  const intervalMs = options.intervalMs ?? 15_000;
  const batchSize = options.batchSize ?? CUSTOMER_LIFECYCLE_WORKER_BATCH_SIZE;
  if (!Number.isInteger(intervalMs) || intervalMs < 1_000 || intervalMs > 3_600_000) throw new Error("Customer lifecycle worker interval must be between 1000 and 3600000 milliseconds.");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) throw new Error("Customer lifecycle batch size must be between 1 and 1000.");
  const logger = options.logger ?? {
    info: (record: Record<string, unknown>) => console.info(JSON.stringify(record)),
    error: (record: Record<string, unknown>) => console.error(JSON.stringify(record)),
  };
  const processBatch = options.processBatch ?? ((size: number) => processDueCustomerLifecycles(size, getApiDatabasePool));
  const setIntervalFn = options.timers?.setInterval ?? setInterval;
  const clearIntervalFn = options.timers?.clearInterval ?? clearInterval;
  let stopped = false;
  let inFlight: Promise<void> | undefined;
  const runBatch = (): Promise<void> => {
    if (stopped || inFlight) return inFlight ?? Promise.resolve();
    const operation = (async () => {
      try {
        const processed = await processBatch(batchSize);
        logger.info({ event: "customer_lifecycle.batch_completed", processed, batchSize });
      } catch (error) {
        logger.error({ event: "customer_lifecycle.batch_failed", batchSize, errorCategory: safeWorkerErrorCategory(error) });
      } finally { inFlight = undefined; }
    })();
    inFlight = operation;
    return operation;
  };
  const timer = setIntervalFn(() => { void runBatch(); }, intervalMs);
  if (typeof timer === "object" && timer !== null && "unref" in timer && typeof timer.unref === "function") timer.unref();
  void runBatch();
  return async () => {
    if (!stopped) { stopped = true; clearIntervalFn(timer); }
    await inFlight;
  };
}
