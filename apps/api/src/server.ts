import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closeApiDatabasePool, getApiDatabasePool } from "./database/pool.js";
import { QaDatabaseIdentityError, verifyQaDatabaseIdentity } from "./database/qaDatabase.js";
import { assertQaMediaStorageIsolated } from "./media/qaMediaStorage.js";
import { createSsrRuntime } from "./publicSites/ssrRuntime.js";
import { createClientAppRouter } from "./publicSites/clientApp.js";
import { createShutdownHandler, ShutdownTimeoutError } from "./shutdown.js";
import { bootstrapApi, StartupAbortedError } from "./serverBootstrap.js";
import { getDefaultGeneratedTemplateModelId } from "./generatedTemplates/geminiModelRegistry.js";
import { startEntitlementOverrideExpiryWorker } from "./entitlements/entitlementOverrideExpiryWorker.js";
import { startPlanConfigurationWorker } from "./entitlements/planConfigurationWorker.js";
import { startPaymentReceiptCleanupWorker } from "./subscriptions/paymentReceiptCleanupWorker.js";
import { startNotificationEmailDeliveryWorker } from "./customers/notificationEmailDeliveryWorker.js";
import { startCustomerLifecycleWorker } from "./customers/customerLifecycleWorker.js";
import type { Server } from "node:http";

const startupAbortController = new AbortController();
let startupSignal: "SIGINT" | "SIGTERM" | undefined;
const interruptStartup = (signal: "SIGINT" | "SIGTERM") => {
  startupSignal = signal;
  startupAbortController.abort();
};
const onStartupSigint = () => interruptStartup("SIGINT");
const onStartupSigterm = () => interruptStartup("SIGTERM");
process.once("SIGINT", onStartupSigint);
process.once("SIGTERM", onStartupSigterm);

async function bootstrap(): Promise<void> {
  try {
    const workerStarters = env.DATABASE_URL ? [
      startEntitlementOverrideExpiryWorker,
      startPlanConfigurationWorker,
      ...(env.HABESHA_RUNTIME_MODE !== "qa" ? [startPaymentReceiptCleanupWorker] : []),
      ...(env.HABESHA_RUNTIME_MODE !== "qa" && env.MAIL ? [startNotificationEmailDeliveryWorker] : []),
      startCustomerLifecycleWorker,
    ] : [];

    await bootstrapApi({
      signal: startupAbortController.signal,
      preflight: async () => {
        if (env.HABESHA_RUNTIME_MODE !== "qa") return;
        await verifyQaDatabaseIdentity(getApiDatabasePool());
        await assertQaMediaStorageIsolated(env.MEDIA_STORAGE_DIR, env.STANDARD_MEDIA_STORAGE_DIR);
      },
      initializeSsr: async () => {
        const runtime = await createSsrRuntime(env.NODE_ENV);
        const clientAppRouter = runtime.clientRootDirectory
          ? await createClientAppRouter(runtime.clientRootDirectory)
          : undefined;
        return { ...runtime, clientAppRouter };
      },
      createApp: (runtime) => createApp({
        publicWebsiteRenderer: runtime.renderer,
        clientAssetsDirectory: runtime.clientAssetsDirectory,
        clientAppRouter: runtime.clientAppRouter,
        devMiddleware: runtime.devMiddleware,
      }),
      workerStarters,
      listen: (app, port) => app.listen(port),
      port: env.PORT,
      onListening: ({ server, runtime, stopWorkers }) => {
        process.off("SIGINT", onStartupSigint);
        process.off("SIGTERM", onStartupSigterm);
        const shutdown = createShutdownHandler({
          server: server as Server,
          cleanup: [...stopWorkers, () => runtime.close?.(), closeApiDatabasePool],
          gracePeriodMs: env.SHUTDOWN_GRACE_PERIOD_MS,
          onCleanupTimeout: () => {
            console.error("Application cleanup exceeded its deadline; exiting.");
            process.exit(1);
          },
        });

        console.log(`Habesha Sites API listening on port ${env.PORT} (NODE_ENV=${env.NODE_ENV}, HABESHA_RUNTIME_MODE=${env.HABESHA_RUNTIME_MODE}).`);
        console.log(JSON.stringify({ event: "gemini_template_configuration", apiKeyConfigured: Boolean(env.GEMINI_API_KEY), model: getDefaultGeneratedTemplateModelId(env.GEMINI_MODEL) }));
        // Which image host new uploads use, and under which Cloudinary folder prefix (no credentials).
        console.log(JSON.stringify({ event: "image_hosting_configuration", uploadProvider: env.IMAGE_HOSTING.uploadProvider, cloudinaryConfigured: Boolean(env.IMAGE_HOSTING.cloudinary), cloudinaryFolderPrefix: env.IMAGE_HOSTING.cloudinary?.folderPrefix ?? null }));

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
      },
      onCleanupError: (resource) => console.error(`Startup rollback could not close the ${resource} resource.`),
    });
  } catch (error) {
    await closeApiDatabasePool().catch(() => undefined);
    if (error instanceof StartupAbortedError) {
      console.error("API startup interrupted; initialized resources were closed.");
      process.exitCode = startupSignal === "SIGTERM" ? 143 : 130;
      return;
    }
    if (error instanceof QaDatabaseIdentityError) {
      const diagnostic = error.diagnostic;
      if (diagnostic.kind === "identity_mismatch") {
        console.error(`QA API startup failed (IDENTITY_MISMATCH; fields=${diagnostic.failedFields.join(",")}).`);
      } else {
        const category = diagnostic.kind === "connection_failure"
          ? "DATABASE_CONNECTION_FAILED"
          : "IDENTITY_QUERY_FAILED";
        console.error(`QA API startup failed (${category}; ${diagnostic.errorCategory}).`);
      }
      process.exitCode = 1;
      return;
    }
    const possibleCode = typeof error === "object" && error !== null && "code" in error
      && typeof error.code === "string" ? error.code : "";
    const knownCodes = new Set(["EADDRINUSE", "EACCES", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND"]);
    const knownErrorNames = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "QaDatabaseIdentityError"]);
    const code = knownCodes.has(possibleCode) || /^[0-9A-Z]{5}$/u.test(possibleCode)
      ? possibleCode
      : error instanceof Error && knownErrorNames.has(error.name)
        ? error.name
        : "STARTUP_FAILED";
    console.error(env.HABESHA_RUNTIME_MODE === "qa" ? `QA API startup failed (${code}).` : `API startup failed (${code}).`);
    process.exitCode = 1;
  } finally {
    process.off("SIGINT", onStartupSigint);
    process.off("SIGTERM", onStartupSigterm);
  }
}

void bootstrap();
