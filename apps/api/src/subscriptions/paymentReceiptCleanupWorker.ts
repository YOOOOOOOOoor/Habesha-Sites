import { resolve } from "node:path";
import { env } from "../config/env.js";
import { getApiDatabasePool } from "../database/pool.js";
import { createLocalMediaStorage, type MediaStorage } from "../media/mediaStorage.js";
import { safeWorkerErrorCategory } from "../database/safeWorkerErrorCategory.js";
import { ABANDONED_PAYMENT_RECEIPT_BATCH_SIZE, cleanupAbandonedPaymentReceipts } from "./paymentService.js";

export interface PaymentReceiptCleanupLogger {
  info(record: Record<string, unknown>): void;
  error(record: Record<string, unknown>): void;
}

export interface PaymentReceiptCleanupWorkerOptions {
  intervalMs?: number;
  batchSize?: number;
  processBatch?: (batchSize: number) => Promise<number>;
  logger?: PaymentReceiptCleanupLogger;
  timers?: { setInterval: typeof setInterval; clearInterval: typeof clearInterval };
}

export function isPaymentReceiptCleanupEnabled(runtimeMode: string, databaseConfigured: boolean): boolean {
  return runtimeMode !== "qa" && databaseConfigured;
}

/** Retryable cleanup worker; payment receipt rows are locked and reference-checked by the processor. */
export function startPaymentReceiptCleanupWorker(options: PaymentReceiptCleanupWorkerOptions = {}): () => Promise<void> {
  if (!isPaymentReceiptCleanupEnabled(env.HABESHA_RUNTIME_MODE, Boolean(env.DATABASE_URL))) {
    return async () => undefined;
  }
  const intervalMs = options.intervalMs ?? 6 * 60 * 60 * 1_000;
  const batchSize = options.batchSize ?? ABANDONED_PAYMENT_RECEIPT_BATCH_SIZE;
  if (!Number.isInteger(intervalMs) || intervalMs < 60_000 || intervalMs > 86_400_000) throw new Error("Receipt cleanup interval must be between 60000 and 86400000 milliseconds.");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) throw new Error("Receipt cleanup batch size must be between 1 and 1000.");
  const logger = options.logger ?? {
    info: (record: Record<string, unknown>) => console.info(JSON.stringify(record)),
    error: (record: Record<string, unknown>) => console.error(JSON.stringify(record)),
  };
  const storage: MediaStorage = createLocalMediaStorage(resolve(env.MEDIA_STORAGE_DIR, "payment-receipts"));
  const processBatch = options.processBatch ?? ((size: number) => cleanupAbandonedPaymentReceipts(storage, getApiDatabasePool, size));
  const setIntervalFn = options.timers?.setInterval ?? setInterval;
  const clearIntervalFn = options.timers?.clearInterval ?? clearInterval;
  let stopped = false;
  let inFlight: Promise<void> | undefined;
  const runBatch = (): Promise<void> => {
    if (stopped || inFlight) return inFlight ?? Promise.resolve();
    const operation = (async () => {
      try {
        const removed = await processBatch(batchSize);
        if (removed) logger.info({ event: "payment_receipt_cleanup.batch_completed", removed, batchSize });
      } catch (error) {
        logger.error({ event: "payment_receipt_cleanup.batch_failed", batchSize, errorCategory: safeWorkerErrorCategory(error) });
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
