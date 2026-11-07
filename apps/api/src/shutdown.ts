import type { Server } from "node:http";

export class ShutdownTimeoutError extends Error {
  constructor() {
    super("Application cleanup exceeded its shutdown deadline.");
    this.name = "ShutdownTimeoutError";
  }
}

type ShutdownResult = { error?: unknown };

function isServerAlreadyClosed(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "code" in error && error.code === "ERR_SERVER_NOT_RUNNING";
}

/** Creates one idempotent shutdown operation for the HTTP server and resources. */
export function createShutdownHandler(options: {
  server: Server;
  cleanup: Array<() => Promise<void> | void>;
  gracePeriodMs: number;
  cleanupTimeoutMs?: number;
  onCleanupTimeout?: () => void;
  timers?: {
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  };
}): () => Promise<boolean> {
  let shutdownPromise: Promise<boolean> | undefined;

  return function shutdown(): Promise<boolean> {
    if (shutdownPromise) return shutdownPromise;

    const serverClosed = new Promise<ShutdownResult>((resolve) => {
      try {
        options.server.close((error) => resolve({ error }));
      } catch (error) {
        resolve({ error });
      }
    });

    let forced = false;
    let forcedCloseError: unknown;
    const schedule = options.timers?.setTimeout ?? setTimeout;
    const cancel = options.timers?.clearTimeout ?? clearTimeout;
    const graceTimer = schedule(() => {
      forced = true;
      try {
        options.server.closeAllConnections();
      } catch (error) {
        forcedCloseError = error;
      }
    }, options.gracePeriodMs);

    shutdownPromise = (async () => {
      // closeAllConnections() only initiates socket closure. Node's close
      // callback is the sole signal that HTTP shutdown has completed.
      const closeResult = await serverClosed;
      cancel(graceTimer);

      const cleanupOperations = Promise.allSettled(
        options.cleanup.map((cleanup) => Promise.resolve().then(cleanup)),
      );
      const cleanupTimeoutMs = options.cleanupTimeoutMs ?? 5_000;
      let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
      const cleanupTimeout = new Promise<"timeout">((resolve) => {
        cleanupTimer = setTimeout(() => resolve("timeout"), cleanupTimeoutMs);
      });
      const cleanupResult = await Promise.race([cleanupOperations, cleanupTimeout]);
      if (cleanupTimer) clearTimeout(cleanupTimer);
      if (cleanupResult === "timeout") {
        options.onCleanupTimeout?.();
        throw new ShutdownTimeoutError();
      }

      const cleanupErrors = cleanupResult
        .filter((result): result is PromiseRejectedResult => result.status === "rejected")
        .map((result) => result.reason);
      const closeError = isServerAlreadyClosed(closeResult.error) ? undefined : closeResult.error;
      const errors = [closeError, forcedCloseError, ...cleanupErrors]
        .filter((error) => error !== undefined);
      if (errors.length > 0) {
        throw new AggregateError(errors, "Application shutdown encountered cleanup errors.");
      }
      return forced;
    })();

    return shutdownPromise;
  };
}
