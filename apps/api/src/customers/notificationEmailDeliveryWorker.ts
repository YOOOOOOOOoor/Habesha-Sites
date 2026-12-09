import { env } from "../config/env.js";
import { getApiDatabasePool } from "../database/pool.js";
import { createSmtpNotificationEmailProvider } from "./notificationEmailProvider.js";
import { createNotificationEmailDeliveryStore, EMAIL_DELIVERY_BATCH_SIZE, processNotificationEmailBatch } from "./notificationEmailService.js";

export interface NotificationEmailWorkerLogger {
  info(record: Record<string, unknown>): void;
  error(record: Record<string, unknown>): void;
}

export function isNotificationEmailDeliveryEnabled(runtimeMode: string, mailConfigured: boolean): boolean {
  return runtimeMode !== "qa" && mailConfigured;
}

export function startNotificationEmailDeliveryWorker(options: {
  intervalMs?: number;
  processBatch?: () => Promise<{ claimed: number; accepted: number; retrying: number; failed: number; uncertain: number }>;
  logger?: NotificationEmailWorkerLogger;
  timers?: { setInterval: typeof setInterval; clearInterval: typeof clearInterval };
} = {}): () => Promise<void> {
  if (!isNotificationEmailDeliveryEnabled(env.HABESHA_RUNTIME_MODE, Boolean(env.MAIL))) {
    return async () => undefined;
  }
  const intervalMs = options.intervalMs ?? 15_000;
  if (!Number.isInteger(intervalMs) || intervalMs < 1_000 || intervalMs > 300_000) throw new Error("Notification email worker interval must be between 1000 and 300000 milliseconds.");
  const logger = options.logger ?? {
    info: (record: Record<string, unknown>) => console.info(JSON.stringify(record)),
    error: (record: Record<string, unknown>) => console.error(JSON.stringify(record)),
  };
  const store = createNotificationEmailDeliveryStore(getApiDatabasePool);
  const provider = createSmtpNotificationEmailProvider();
  const processBatch = options.processBatch ?? (() => processNotificationEmailBatch({ store, provider, limit: EMAIL_DELIVERY_BATCH_SIZE, appOrigin: env.CORS_ORIGIN }));
  const setIntervalFn = options.timers?.setInterval ?? setInterval;
  const clearIntervalFn = options.timers?.clearInterval ?? clearInterval;
  let stopped = false;
  let inFlight: Promise<void> | undefined;
  const runBatch = (): Promise<void> => {
    if (stopped || inFlight) return inFlight ?? Promise.resolve();
    const operation = (async () => {
      try {
        const result = await processBatch();
        if (result.claimed) logger.info({ event: "notification_email.batch_completed", ...result });
      } catch {
        logger.error({ event: "notification_email.batch_failed", message: "Worker operation failed; pending work will be retried." });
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
