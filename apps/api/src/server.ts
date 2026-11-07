import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closeApiDatabasePool } from "./database/pool.js";
import { createSsrRuntime } from "./publicSites/ssrRuntime.js";
import { createShutdownHandler, ShutdownTimeoutError } from "./shutdown.js";

const runtime = await createSsrRuntime(env.NODE_ENV);
const app = createApp({
  publicWebsiteRenderer: runtime.renderer,
  clientAssetsDirectory: runtime.clientAssetsDirectory,
  devMiddleware: runtime.devMiddleware,
});
const server = app.listen(env.PORT, () => {
  console.log(`Habesha Sites API listening on port ${env.PORT} (${env.NODE_ENV}).`);
});

const shutdown = createShutdownHandler({
  server,
  cleanup: [
    () => runtime.close?.(),
    closeApiDatabasePool,
  ],
  gracePeriodMs: env.SHUTDOWN_GRACE_PERIOD_MS,
  onCleanupTimeout: () => {
    console.error("Application cleanup exceeded its deadline; exiting.");
    process.exit(1);
  },
});

function shutDown(signal: string) {
  console.log(`${signal} received; shutting down.`);
  void shutdown().then(
    (forced) => {
      if (forced) console.warn("Shutdown grace period elapsed; remaining HTTP connections were closed.");
    },
    (error: unknown) => {
      console.error(error instanceof ShutdownTimeoutError
        ? "Application shutdown exceeded its deadline."
        : "Application shutdown encountered an error.");
      process.exitCode = 1;
    },
  );
}

process.once("SIGINT", () => shutDown("SIGINT"));
process.once("SIGTERM", () => shutDown("SIGTERM"));
