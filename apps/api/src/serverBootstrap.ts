import type { Server } from "node:http";

export type WorkerStop = () => Promise<void> | void;
export type StartupServer = Pick<Server, "listening" | "once" | "off" | "close" | "closeAllConnections">;

export interface StartupRuntime {
  close?: () => Promise<void> | void;
}

export interface StartedApiResources<Runtime extends StartupRuntime> {
  runtime: Runtime;
  server: StartupServer;
  stopWorkers: WorkerStop[];
}

export interface ApiBootstrapOptions<Runtime extends StartupRuntime, App> {
  signal?: AbortSignal;
  preflight: () => Promise<void>;
  initializeSsr: () => Promise<Runtime>;
  createApp: (runtime: Runtime) => App;
  workerStarters: readonly (() => WorkerStop)[];
  listen: (app: App, port: number) => StartupServer;
  port: number;
  onListening?: (resources: StartedApiResources<Runtime>) => Promise<void> | void;
  onCleanupError?: (resource: CleanupResource) => void;
}

type CleanupResource = "listener" | "worker" | "ssr";
type CleanupErrorReporter = (resource: CleanupResource) => void;

export class StartupAbortedError extends Error {
  constructor() {
    super("API startup was interrupted.");
    this.name = "StartupAbortedError";
  }
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new StartupAbortedError();
}

interface ListenerWait {
  promise: Promise<void>;
  cleanup: () => void;
}

function waitForListening(server: StartupServer, signal?: AbortSignal): ListenerWait {
  if (signal?.aborted) return { promise: Promise.reject(new StartupAbortedError()), cleanup: () => undefined };
  if (server.listening) return { promise: Promise.resolve(), cleanup: () => undefined };
  let cleanup: () => void = () => undefined;
  const promise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const removeListeners = () => {
      server.off("listening", onListening);
      server.off("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };
    cleanup = removeListeners;
    const settle = (complete: () => void) => {
      if (settled) return;
      settled = true;
      removeListeners();
      complete();
    };
    const onListening = () => {
      if (settled) return;
      settle(resolve);
    };
    const onError = (error: Error) => {
      if (settled) return;
      settle(() => reject(error));
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      // Keep the server error listener until rollback closes a pending listen.
      signal?.removeEventListener("abort", onAbort);
      reject(new StartupAbortedError());
    };
    server.once("listening", onListening);
    server.once("error", onError);
    signal?.addEventListener("abort", onAbort, { once: true });
    // Cover cancellation between the initial check and listener registration.
    if (signal?.aborted) onAbort();
  });
  return { promise, cleanup: () => cleanup() };
}

async function closeListeningServer(server: StartupServer, cancelPendingListen = false): Promise<void> {
  const wasListening = server.listening;
  if (!wasListening && !cancelPendingListen) return;
  const closed = new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") reject(error);
      else resolve();
    });
  });
  if (wasListening) server.closeAllConnections();
  await closed;
}

async function attemptCleanup(
  cleanup: () => Promise<void> | void,
  resource: CleanupResource,
  report: CleanupErrorReporter | undefined,
): Promise<void> {
  try {
    await cleanup();
  } catch {
    try { report?.(resource); } catch { /* Preserve the startup failure. */ }
  }
}

/** Initializes services in order and rolls back initialized resources on any startup failure. */
export async function bootstrapApi<Runtime extends StartupRuntime, App>(
  options: ApiBootstrapOptions<Runtime, App>,
): Promise<StartedApiResources<Runtime>> {
  let runtime: Runtime | undefined;
  let server: StartupServer | undefined;
  let cleanupListenerWait: (() => void) | undefined;
  const stopWorkers: WorkerStop[] = [];

  try {
    assertNotAborted(options.signal);
    await options.preflight();
    assertNotAborted(options.signal);
    runtime = await options.initializeSsr();
    assertNotAborted(options.signal);
    const app = options.createApp(runtime);
    server = options.listen(app, options.port);
    const listenerWait = waitForListening(server, options.signal);
    cleanupListenerWait = listenerWait.cleanup;
    await listenerWait.promise;
    cleanupListenerWait();
    cleanupListenerWait = undefined;
    assertNotAborted(options.signal);
    for (const startWorker of options.workerStarters) {
      stopWorkers.push(startWorker());
    }

    const resources = { runtime, server, stopWorkers };
    await options.onListening?.(resources);
    return resources;
  } catch (startupError) {
    if (server) {
      await attemptCleanup(
        () => closeListeningServer(server!, startupError instanceof StartupAbortedError),
        "listener",
        options.onCleanupError,
      );
    }
    cleanupListenerWait?.();
    for (const stopWorker of stopWorkers.reverse()) {
      await attemptCleanup(stopWorker, "worker", options.onCleanupError);
    }
    if (runtime?.close) {
      await attemptCleanup(() => runtime!.close?.(), "ssr", options.onCleanupError);
    }
    throw startupError;
  }
}
