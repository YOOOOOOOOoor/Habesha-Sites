import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Server } from "node:http";
import { test } from "node:test";
import { bootstrapApi, type StartupServer } from "./serverBootstrap.js";

class FakeServer extends EventEmitter {
  listening = false;
  closeCalls = 0;
  constructor(private readonly events: string[]) { super(); }
  close(callback?: (error?: Error) => void): this {
    this.closeCalls += 1;
    this.events.push("server.close");
    this.listening = false;
    queueMicrotask(() => callback?.());
    return this;
  }
  closeAllConnections(): void { this.events.push("server.closeAllConnections"); }
}

function asStartupServer(server: FakeServer): StartupServer {
  return server as unknown as Server;
}

test("failed QA identity verification prevents SSR, workers, and HTTP listening", async () => {
  const events: string[] = [];
  const identityError = new Error("QA identity mismatch");
  await assert.rejects(bootstrapApi({
    preflight: async () => { events.push("identity"); throw identityError; },
    initializeSsr: async () => { events.push("ssr"); return {}; },
    createApp: () => { events.push("app"); return {}; },
    workerStarters: [() => { events.push("worker"); return () => undefined; }],
    listen: () => { events.push("listen"); return asStartupServer(new FakeServer(events)); },
    port: 3001,
  }), (error: unknown) => error === identityError);
  assert.deepEqual(events, ["identity"]);
});

test("startup cancellation before preflight prevents database and runtime initialization", async () => {
  const events: string[] = [];
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(bootstrapApi({
    signal: controller.signal,
    preflight: async () => { events.push("identity"); },
    initializeSsr: async () => { events.push("ssr"); return {}; },
    createApp: () => { events.push("app"); return {}; },
    workerStarters: [],
    listen: () => { events.push("listen"); return asStartupServer(new FakeServer(events)); },
    port: 3001,
  }), /startup was interrupted/u);
  assert.deepEqual(events, []);
});

test("startup cancellation while listening closes the listener before any worker starts", async () => {
  const events: string[] = [];
  const controller = new AbortController();
  const server = new FakeServer(events);
  await assert.rejects(bootstrapApi({
    signal: controller.signal,
    preflight: async () => { events.push("identity"); },
    initializeSsr: async () => { events.push("ssr"); return { close: async () => { events.push("ssr.close"); } }; },
    createApp: () => { events.push("app"); return {}; },
    workerStarters: [() => { events.push("worker"); return () => undefined; }],
    listen: () => {
      events.push("listen");
      queueMicrotask(() => {
        controller.abort();
        server.listening = true;
        events.push("listening");
        server.emit("listening");
      });
      return asStartupServer(server);
    },
    port: 3001,
  }), /startup was interrupted/u);
  assert.deepEqual(events, ["identity", "ssr", "app", "listen", "listening", "server.close", "server.closeAllConnections", "ssr.close"]);
});

test("startup cancellation during a pending listener wait rolls back and removes listeners", async () => {
  const events: string[] = [];
  const controller = new AbortController();
  const server = new FakeServer(events);
  const signal = controller.signal;
  let abortListenerAdded = false;
  let abortListenerRemoved = false;
  const addAbortListener = signal.addEventListener.bind(signal);
  const removeAbortListener = signal.removeEventListener.bind(signal);
  Object.defineProperty(signal, "addEventListener", {
    value: ((type: string, callback: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
      if (type === "abort") abortListenerAdded = true;
      return addAbortListener(type, callback, options);
    }) as typeof signal.addEventListener,
  });
  Object.defineProperty(signal, "removeEventListener", {
    value: ((type: string, callback: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) => {
      if (type === "abort") abortListenerRemoved = true;
      return removeAbortListener(type, callback, options);
    }) as typeof signal.removeEventListener,
  });

  const startup = bootstrapApi({
    signal,
    preflight: async () => { events.push("identity"); },
    initializeSsr: async () => ({ close: async () => { events.push("ssr.close"); } }),
    createApp: () => ({ }),
    workerStarters: [() => { events.push("worker"); return () => { events.push("worker.stop"); }; }],
    listen: () => { events.push("listen.pending"); return asStartupServer(server); },
    port: 3001,
  });

  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(server.listenerCount("listening"), 1);
  assert.equal(server.listenerCount("error"), 1);
  assert.equal(abortListenerAdded, true);
  controller.abort();

  const outcome = await Promise.race([
    startup.then(() => "resolved", (error: unknown) => error instanceof Error && error.message.includes("interrupted") ? "rejected" : Promise.reject(error)),
    new Promise<string>((resolve) => setTimeout(() => resolve("timed-out"), 100)),
  ]);
  assert.equal(outcome, "rejected");
  assert.equal(server.closeCalls, 1);
  assert.equal(server.listenerCount("listening"), 0);
  assert.equal(server.listenerCount("error"), 0);
  assert.equal(abortListenerRemoved, true);
  assert.deepEqual(events, ["identity", "listen.pending", "server.close", "ssr.close"]);
});

test("successful preflight waits for HTTP listening before starting workers", async () => {
  const events: string[] = [];
  const server = new FakeServer(events);
  const result = await bootstrapApi({
    preflight: async () => { events.push("identity"); },
    initializeSsr: async () => { events.push("ssr"); return { close: async () => { events.push("ssr.close"); } }; },
    createApp: () => { events.push("app"); return {}; },
    workerStarters: [
      () => { events.push("worker.one"); return async () => { events.push("worker.one.stop"); }; },
      () => { events.push("worker.two"); return async () => { events.push("worker.two.stop"); }; },
    ],
    listen: (_app, port) => {
      assert.equal(port, 3001);
      events.push("listen");
      queueMicrotask(() => { server.listening = true; events.push("listening"); server.emit("listening"); });
      return asStartupServer(server);
    },
    port: 3001,
    onListening: () => { events.push("ready"); },
  });
  assert.equal(result.server, asStartupServer(server));
  assert.deepEqual(events, ["identity", "ssr", "app", "listen", "listening", "worker.one", "worker.two", "ready"]);
});

test("partial worker startup failure stops earlier workers and closes initialized SSR", async () => {
  const events: string[] = [];
  const server = new FakeServer(events);
  const workerError = new Error("worker initialization failed");
  await assert.rejects(bootstrapApi({
    preflight: async () => { events.push("identity"); },
    initializeSsr: async () => { events.push("ssr"); return { close: async () => { events.push("ssr.close"); } }; },
    createApp: () => { events.push("app"); return {}; },
    workerStarters: [
      () => { events.push("worker.one"); return async () => { events.push("worker.one.stop"); throw new Error("cleanup failure"); }; },
      () => { events.push("worker.two"); throw workerError; },
    ],
    listen: () => {
      events.push("listen");
      queueMicrotask(() => { server.listening = true; events.push("listening"); server.emit("listening"); });
      return asStartupServer(server);
    },
    port: 3001,
    onCleanupError: (resource) => events.push(`cleanup.warning.${resource}`),
  }), (error: unknown) => error === workerError);
  assert.deepEqual(events, ["identity", "ssr", "app", "listen", "listening", "worker.one", "worker.two", "server.close", "server.closeAllConnections", "worker.one.stop", "cleanup.warning.worker", "ssr.close"]);
});

test("asynchronous HTTP listener error rejects startup before workers and closes SSR", async () => {
  const events: string[] = [];
  const server = new FakeServer(events);
  const listenError = Object.assign(new Error("Address already in use"), { code: "EADDRINUSE" });
  await assert.rejects(bootstrapApi({
    preflight: async () => { events.push("identity"); },
    initializeSsr: async () => { events.push("ssr"); return { close: async () => { events.push("ssr.close"); } }; },
    createApp: () => { events.push("app"); return {}; },
    workerStarters: [() => { events.push("worker"); return async () => { events.push("worker.stop"); }; }],
    listen: () => {
      events.push("listen");
      queueMicrotask(() => server.emit("error", listenError));
      return asStartupServer(server);
    },
    port: 3001,
  }), (error: unknown) => error === listenError);
  assert.deepEqual(events, ["identity", "ssr", "app", "listen", "ssr.close"]);
  assert.equal(server.closeCalls, 0);
});

test("failure after listening closes the HTTP server and rolls back initialized resources", async () => {
  const events: string[] = [];
  const server = new FakeServer(events);
  const readyError = new Error("shutdown hook initialization failed");
  await assert.rejects(bootstrapApi({
    preflight: async () => { events.push("identity"); },
    initializeSsr: async () => { events.push("ssr"); return { close: async () => { events.push("ssr.close"); } }; },
    createApp: () => { events.push("app"); return {}; },
    workerStarters: [() => { events.push("worker"); return async () => { events.push("worker.stop"); }; }],
    listen: () => {
      events.push("listen");
      queueMicrotask(() => { server.listening = true; events.push("listening"); server.emit("listening"); });
      return asStartupServer(server);
    },
    port: 3001,
    onListening: () => { throw readyError; },
  }), (error: unknown) => error === readyError);
  assert.deepEqual(events, ["identity", "ssr", "app", "listen", "listening", "worker", "server.close", "server.closeAllConnections", "worker.stop", "ssr.close"]);
  assert.equal(server.closeCalls, 1);
});
