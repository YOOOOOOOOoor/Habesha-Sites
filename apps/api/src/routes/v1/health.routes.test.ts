import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import type { Express } from "express";
import { createApp } from "../../app.js";
import {
  createDatabasePoolManager,
  type DatabaseClient,
  type ManagedDatabasePool,
} from "../../database/pool.js";

async function withServer(app: Express, run: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function fakePool(options: {
  connectError?: Error;
  onQuery?: (sql: string) => void;
  onRelease?: (error?: Error) => void;
} = {}): ManagedDatabasePool {
  return {
    async connect(): Promise<DatabaseClient> {
      if (options.connectError) throw options.connectError;
      return {
        async query(sql) {
          options.onQuery?.(sql);
        },
        release(error?: Error) {
          options.onRelease?.(error);
        },
      };
    },
    async end() {},
  };
}

test("liveness succeeds without requesting a database pool", async () => {
  let providerCalls = 0;
  const app = createApp({
    databasePoolProvider() {
      providerCalls += 1;
      throw new Error("liveness must not access the database");
    },
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, data: { status: "ok" } });
    assert.equal(providerCalls, 0);
  });
});

test("CORS grants the configured test origin and withholds access from other origins", async () => {
  const app = createApp();
  await withServer(app, async (baseUrl) => {
    const allowed = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { origin: "http://localhost:4173" },
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:4173");
    assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");
    assert.deepEqual(await allowed.json(), { success: true, data: { status: "ok" } });

    const unconfigured = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { origin: "https://unconfigured.example" },
    });
    assert.equal(unconfigured.status, 200);
    assert.equal(unconfigured.headers.get("access-control-allow-origin"), null);
    assert.deepEqual(await unconfigured.json(), { success: true, data: { status: "ok" } });
  });
});

test("readiness checks the database and releases its client", async () => {
  let queried = "";
  let releaseError: Error | undefined;
  const app = createApp({
    databasePoolProvider: () => fakePool({
      onQuery: (sql) => { queried = sql; },
      onRelease: (error) => { releaseError = error; },
    }),
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, data: { status: "ready" } });
    assert.equal(queried, "SELECT 1");
    assert.equal(releaseError, undefined);
  });
});

test("readiness returns a safe 503 when acquiring a database client fails", async () => {
  const app = createApp({
    databasePoolProvider: () => fakePool({ connectError: new Error("private connection detail") }),
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.success, false);
    assert.equal(body.code, "DATABASE_UNAVAILABLE");
    assert.ok(body.requestId);
    assert.ok(!JSON.stringify(body).includes("private connection detail"));
  });
});

test("readiness returns a safe 503 and releases the client when the probe fails", async () => {
  let releaseError: Error | undefined;
  const app = createApp({
    databasePoolProvider: () => fakePool({
      onRelease: (error) => { releaseError = error; },
      onQuery: () => { throw new Error("private query detail"); },
    }),
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.code, "DATABASE_UNAVAILABLE");
    assert.ok(!JSON.stringify(body).includes("private query detail"));
    assert.equal(releaseError?.message, "Readiness query failed.");
  });
});

test("concurrent readiness requests reuse one lazily-created pool", async () => {
  let created = 0;
  let connected = 0;
  const manager = createDatabasePoolManager(() => "postgresql://fake", () => {
    created += 1;
    return {
      async connect() {
        connected += 1;
        return { async query() {}, release() {} };
      },
      async end() {},
    };
  });
  const app = createApp({ databasePoolProvider: () => manager.getPool() });
  await withServer(app, async (baseUrl) => {
    const responses = await Promise.all(Array.from({ length: 8 }, () =>
      fetch(`${baseUrl}/api/v1/health/ready`),
    ));
    assert.ok(responses.every((response) => response.status === 200));
    assert.equal(created, 1);
    assert.equal(connected, 8);
  });
  await manager.close();
});

test("readiness recovers after a failed query and discards only the failed client", async () => {
  const releaseErrors: Array<Error | undefined> = [];
  let queryNumber = 0;
  const pool: ManagedDatabasePool = {
    async connect() {
      return {
        async query() {
          queryNumber += 1;
          if (queryNumber === 1) throw new Error("private first-query failure");
        },
        release(error?: Error) { releaseErrors.push(error); },
      };
    },
    async end() {},
  };
  const manager = createDatabasePoolManager(() => "postgresql://fake", () => pool);
  const app = createApp({ databasePoolProvider: () => manager.getPool() });
  await withServer(app, async (baseUrl) => {
    const failed = await fetch(`${baseUrl}/api/v1/health/ready`);
    assert.equal(failed.status, 503);
    const recovered = await fetch(`${baseUrl}/api/v1/health/ready`);
    assert.equal(recovered.status, 200);
    assert.equal(releaseErrors[0]?.message, "Readiness query failed.");
    assert.equal(releaseErrors[1], undefined);
  });
  await manager.close();
});

test("a query timeout marks its client for discard", async () => {
  let releaseError: Error | undefined;
  const app = createApp({
    databasePoolProvider: () => fakePool({
      onQuery: () => { throw new Error("Query read timeout"); },
      onRelease: (error) => { releaseError = error; },
    }),
  });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`);
    assert.equal(response.status, 503);
    assert.equal(releaseError?.message, "Readiness query failed.");
  });
});

test("pool manager creates one lazy pool across requests and closes it once", async () => {
  let created = 0;
  let ended = 0;
  const manager = createDatabasePoolManager(
    () => "postgresql://test-only",
    () => {
      created += 1;
      return { ...fakePool(), async end() { ended += 1; } };
    },
  );
  const app = createApp({ databasePoolProvider: () => manager.getPool() });
  await withServer(app, async (baseUrl) => {
    for (let i = 0; i < 2; i += 1) {
      const response = await fetch(`${baseUrl}/api/v1/health/ready`);
      assert.equal(response.status, 200);
    }
    assert.equal(created, 1);
  });
  await manager.close();
  await manager.close();
  assert.equal(ended, 1);
});

test("missing database configuration yields unavailable without creating a pool", async () => {
  let created = 0;
  const manager = createDatabasePoolManager(() => undefined, () => {
    created += 1;
    return fakePool();
  });
  const app = createApp({ databasePoolProvider: () => manager.getPool() });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health/ready`);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "DATABASE_UNAVAILABLE");
    assert.equal(created, 0);
  });
});
