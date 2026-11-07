import assert from "node:assert/strict";
import { createServer, get, type IncomingMessage, type Server } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { createShutdownHandler, ShutdownTimeoutError } from "./shutdown.js";

async function listen(server: Server): Promise<number> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return address.port;
}

function countCloseCalls(server: Server) {
  let count = 0;
  const close = server.close.bind(server);
  Object.defineProperty(server, "close", {
    configurable: true,
    value: (callback?: (error?: Error) => void) => {
      count += 1;
      return close(callback);
    },
  });
  return () => count;
}

test("repeated shutdown signals share one promise and close resources once", async () => {
  const server = createServer();
  await listen(server);
  const closeCount = countCloseCalls(server);
  let databasePoolCleanupCount = 0;
  const shutdown = createShutdownHandler({
    server,
    gracePeriodMs: 2_000,
    cleanup: [async () => { databasePoolCleanupCount += 1; }],
  });

  const firstSignal = shutdown();
  const secondSignal = shutdown();
  assert.equal(firstSignal, secondSignal);
  assert.equal(await firstSignal, false);
  assert.equal(closeCount(), 1);
  assert.equal(databasePoolCleanupCount, 1);
});

test("normal shutdown completes without waiting for the grace deadline", async () => {
  const server = createServer();
  await listen(server);
  let closeAllCount = 0;
  const closeAllConnections = server.closeAllConnections.bind(server);
  Object.defineProperty(server, "closeAllConnections", {
    configurable: true,
    value: () => { closeAllCount += 1; closeAllConnections(); },
  });
  let graceTimerCleared = false;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  const shutdown = createShutdownHandler({
    server,
    gracePeriodMs: 2_000,
    cleanup: [],
    timers: {
      setTimeout(callback, delay) {
        const handle = setTimeout(callback, delay);
        if (delay === 2_000) graceTimer = handle;
        return handle;
      },
      clearTimeout(handle) {
        if (handle === graceTimer) graceTimerCleared = true;
        clearTimeout(handle);
      },
    },
  });
  const startedAt = Date.now();
  assert.equal(await shutdown(), false);
  assert.ok(Date.now() - startedAt < 1_000);
  assert.equal(graceTimerCleared, true);
  assert.equal(closeAllCount, 0);
});

test("active HTTP connections are force-closed after the grace deadline", async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200);
    response.write("request remains active");
  });
  const port = await listen(server);
  let closeAllCount = 0;
  let closeCount = 0;
  let cleanupCount = 0;
  let forwardServerCloseCallback: ((error?: Error) => void) | undefined;
  let notifyNodeCloseCallback!: (error?: Error) => void;
  const nodeCloseCallbackObserved = new Promise<Error | undefined>((resolve) => {
    notifyNodeCloseCallback = resolve;
  });
  const actualClose = server.close.bind(server);
  Object.defineProperty(server, "close", {
    configurable: true,
    value: (callback?: (error?: Error) => void) => {
      closeCount += 1;
      return actualClose((error) => {
        forwardServerCloseCallback = callback;
        notifyNodeCloseCallback(error);
      });
    },
  });
  const closeAllConnections = server.closeAllConnections.bind(server);
  Object.defineProperty(server, "closeAllConnections", {
    configurable: true,
    value: () => { closeAllCount += 1; closeAllConnections(); },
  });
  const shutdown = createShutdownHandler({
    server,
    gracePeriodMs: 40,
    cleanup: [() => { cleanupCount += 1; }],
  });

  let response: IncomingMessage | undefined;
  const responseStarted = new Promise<void>((resolve, reject) => {
    const outgoing = get(`http://127.0.0.1:${port}`, (incoming) => {
      response = incoming;
      incoming.once("data", () => resolve());
      incoming.once("error", reject);
    });
    outgoing.once("error", reject);
  });
  await responseStarted;
  assert.ok(response);
  const responseAborted = once(response, "aborted");
  const shutdownPromise = shutdown();
  assert.equal(shutdown(), shutdownPromise);
  await responseAborted;
  const actualCloseError = await nodeCloseCallbackObserved;
  assert.equal(closeAllCount, 1);
  assert.equal(closeCount, 1);
  assert.equal(cleanupCount, 0);
  let shutdownSettled = false;
  void shutdownPromise.finally(() => { shutdownSettled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(shutdownSettled, false, "shutdown must wait for the server.close callback");

  assert.ok(forwardServerCloseCallback);
  forwardServerCloseCallback(actualCloseError);
  assert.equal(await shutdownPromise, true);
  assert.equal(cleanupCount, 1, "cleanup starts after Node reports HTTP closure");
});

test("an already-closed server is treated as closed and cleaned up once", async () => {
  const server = createServer();
  let closeCount = 0;
  const actualClose = server.close.bind(server);
  Object.defineProperty(server, "close", {
    configurable: true,
    value: (callback?: (error?: Error) => void) => {
      closeCount += 1;
      return actualClose(callback);
    },
  });
  let cleanupCount = 0;
  const shutdown = createShutdownHandler({
    server,
    gracePeriodMs: 2_000,
    cleanup: [() => { cleanupCount += 1; }],
  });
  assert.equal(await shutdown(), false);
  assert.equal(closeCount, 1);
  assert.equal(cleanupCount, 1);
});

test("a genuine server-close error is reported after cleanup", async () => {
  let cleanupCount = 0;
  const fakeServer = {
    close(callback?: (error?: Error) => void) {
      const error = Object.assign(new Error("close failed"), { code: "E_CLOSE_FAILED" });
      callback?.(error);
    },
    closeAllConnections() {},
  } as unknown as Server;
  const shutdown = createShutdownHandler({
    server: fakeServer,
    gracePeriodMs: 2_000,
    cleanup: [() => { cleanupCount += 1; }],
  });
  await assert.rejects(shutdown(), AggregateError);
  assert.equal(cleanupCount, 1);
});

test("shutdown completes cleanup and reports cleanup errors", async () => {
  const server = createServer();
  await listen(server);
  let secondCleanupRan = false;
  const shutdown = createShutdownHandler({
    server,
    gracePeriodMs: 2_000,
    cleanup: [
      async () => { throw new Error("pool close failed"); },
      async () => { secondCleanupRan = true; },
    ],
  });
  await assert.rejects(shutdown(), AggregateError);
  assert.equal(secondCleanupRan, true);
});

test("a stuck cleanup is bounded and invokes the configured fatal-timeout handler", async () => {
  const server = createServer();
  await listen(server);
  let timeoutHandlerCalls = 0;
  const shutdown = createShutdownHandler({
    server,
    gracePeriodMs: 2_000,
    cleanupTimeoutMs: 30,
    cleanup: [() => new Promise<void>(() => undefined)],
    onCleanupTimeout: () => { timeoutHandlerCalls += 1; },
  });
  await assert.rejects(shutdown(), ShutdownTimeoutError);
  assert.equal(timeoutHandlerCalls, 1);
});
