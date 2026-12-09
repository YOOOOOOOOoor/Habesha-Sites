import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseError } from "pg";
import type { DatabaseClient, DatabaseQueryExecutor, ManagedDatabasePool } from "./pool.js";
import {
  withTransaction,
  TransactionRollbackError,
  TransactionCommittedCleanupError,
  registerTransactionRollbackCleanup,
} from "./transaction.js";
import { ApiError } from "../errors/apiError.js";

function postgresError(code: string): DatabaseError {
  const error = new DatabaseError("private database diagnostic", 0, "error");
  error.code = code;
  error.detail = "private conflicting value";
  error.constraint = "private_constraint_name";
  return error;
}

function fakePool(options: {
  connectError?: Error;
  queryError?: (sql: string) => Error | undefined;
  onQuery?: (sql: string, values?: unknown[]) => unknown;
  onRelease?: (error?: Error | boolean) => void;
  onConnect?: () => void;
} = {}): ManagedDatabasePool {
  return {
    async connect() {
      options.onConnect?.();
      if (options.connectError) throw options.connectError;
      const client: DatabaseClient = {
        async query<R extends Record<string, unknown> = Record<string, unknown>>(
          sql: string,
          values?: unknown[],
        ) {
          const error = options.queryError?.(sql);
          if (error) throw error;
          return (options.onQuery?.(sql, values) ?? { rows: [], rowCount: 0 }) as never;
        },
        release(error) { options.onRelease?.(error); },
      } as unknown as DatabaseClient;
      return client;
    },
    async end() {},
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test("success commits, returns the callback value, and releases once", async () => {
  const events: string[] = [];
  let releaseCount = 0;
  const result = await withTransaction(async (tx) => {
    events.push("callback");
    assert.deepEqual(Object.keys(tx), ["query"]);
    await tx.query("UPDATE things SET value = $1", ["updated"]);
    return "done";
  }, () => fakePool({
    onQuery: (sql) => { events.push(sql); },
    onRelease: (error) => { assert.equal(error, undefined); releaseCount += 1; },
  }));
  assert.equal(result, "done");
  assert.deepEqual(events, ["BEGIN", "callback", "UPDATE things SET value = $1", "COMMIT"]);
  assert.equal(releaseCount, 1);
});

test("registered external artifacts are cleaned only after a confirmed transaction rollback", async () => {
  let removed = 0;
  const error = new Error("draft insert failed");
  await assert.rejects(withTransaction(async (tx) => {
    registerTransactionRollbackCleanup(tx, async () => { removed += 1; });
    throw error;
  }, () => fakePool()));
  assert.equal(removed, 1);

  await withTransaction(async (tx) => {
    registerTransactionRollbackCleanup(tx, async () => { removed += 1; });
  }, () => fakePool());
  assert.equal(removed, 1);
});

test("callback failure rolls back, releases normally, and preserves the original error", async () => {
  const operationError = new Error("operation failed");
  const events: string[] = [];
  let releaseCount = 0;
  await assert.rejects(withTransaction(async () => {
    throw operationError;
  }, () => fakePool({
    onQuery: (sql) => { events.push(sql); },
    onRelease: (error) => { assert.equal(error, undefined); releaseCount += 1; },
  })), (error) => error === operationError);
  assert.deepEqual(events, ["BEGIN", "ROLLBACK"]);
  assert.equal(releaseCount, 1);
});

test("rollback failure discards the client and keeps callback failure primary", async () => {
  const operationError = new Error("original operation failure");
  const rollbackError = new Error("private rollback failure");
  let releaseCount = 0;
  let discardedWith: Error | boolean | undefined;
  await assert.rejects(withTransaction(async () => {
    throw operationError;
  }, () => fakePool({
    queryError: (sql) => sql === "ROLLBACK" ? rollbackError : undefined,
    onRelease: (error) => { releaseCount += 1; discardedWith = error; },
  })), (error) => {
    assert.ok(error instanceof TransactionRollbackError);
    assert.equal(error.cause, operationError);
    assert.equal(error.rollbackError, rollbackError);
    return true;
  });
  assert.equal(releaseCount, 1);
  assert.equal(discardedWith, rollbackError);
});

test("connection acquisition failure is normalized without attempting release", async () => {
  const connectError = postgresError("08006");
  let releaseCount = 0;
  let callbackCalled = false;
  await assert.rejects(withTransaction(async () => {
    callbackCalled = true;
  }, () => fakePool({
    connectError,
    onRelease: () => { releaseCount += 1; },
  })), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.statusCode, 503);
    assert.equal(error.code, "DATABASE_UNAVAILABLE");
    assert.equal(error.cause, connectError);
    return true;
  });
  assert.equal(callbackCalled, false);
  assert.equal(releaseCount, 0);
});

test("BEGIN failure discards the client and never invokes the callback", async () => {
  const beginError = postgresError("08006");
  let releaseCount = 0;
  let discardedWith: Error | boolean | undefined;
  let callbackCalled = false;
  await assert.rejects(withTransaction(async () => {
    callbackCalled = true;
  }, () => fakePool({
    queryError: (sql) => sql === "BEGIN" ? beginError : undefined,
    onRelease: (error) => { releaseCount += 1; discardedWith = error; },
  })), (error) => error === beginError);
  assert.equal(callbackCalled, false);
  assert.equal(releaseCount, 1);
  assert.equal(discardedWith, beginError);
});

test("COMMIT failure discards the client without rollback or retry", async () => {
  const commitError = postgresError("08006");
  const events: string[] = [];
  let releaseCount = 0;
  let discardedWith: Error | boolean | undefined;
  await assert.rejects(withTransaction(async () => "not committed", () => fakePool({
    queryError: (sql) => { events.push(sql); return sql === "COMMIT" ? commitError : undefined; },
    onRelease: (error) => { releaseCount += 1; discardedWith = error; },
  })), (error) => error === commitError);
  assert.deepEqual(events, ["BEGIN", "COMMIT"]);
  assert.equal(releaseCount, 1);
  assert.equal(discardedWith, commitError);
});

test("query parameters, typed result rows, and one transaction client are preserved", async () => {
  const events: string[] = [];
  let connectCount = 0;
  await withTransaction(async (tx) => {
    const first = await tx.query<{ value: string }>("SELECT $1::text AS value", ["typed"]);
    const value: string = first.rows[0].value;
    assert.equal(value, "typed");
    await tx.query("UPDATE values_table SET value = $1", [value]);
  }, () => fakePool({
    onConnect: () => { connectCount += 1; },
    onQuery: (sql, values) => {
      events.push(`${sql}:${JSON.stringify(values ?? [])}`);
      return sql.startsWith("SELECT")
        ? { rows: [{ value: values?.[0] }], rowCount: 1 }
        : { rows: [], rowCount: 1 };
    },
  }));
  assert.equal(connectCount, 1);
  assert.deepEqual(events, [
    "BEGIN:[]",
    "SELECT $1::text AS value:[\"typed\"]",
    "UPDATE values_table SET value = $1:[\"typed\"]",
    "COMMIT:[]",
  ]);
});

test("repositories compose through the supplied executor and one checked-out client", async () => {
  const events: string[] = [];
  let connectCount = 0;
  const updateRepository = async (executor: import("./pool.js").DatabaseQueryExecutor) => {
    await executor.query("UPDATE websites SET name = $1 WHERE id = $2", ["Cafe", "site-1"]);
  };

  await withTransaction(async (executor) => updateRepository(executor), () => fakePool({
    onConnect: () => { connectCount += 1; },
    onQuery: (sql, values) => { events.push(`${sql}:${JSON.stringify(values ?? [])}`); },
  }));

  assert.equal(connectCount, 1);
  assert.deepEqual(events, [
    "BEGIN:[]",
    "UPDATE websites SET name = $1 WHERE id = $2:[\"Cafe\",\"site-1\"]",
    "COMMIT:[]",
  ]);
});

test("an unawaited successful executor query settles before COMMIT", async () => {
  const queryStarted = deferred<void>();
  const queryGate = deferred<{ rows: []; rowCount: number }>();
  const events: string[] = [];
  const transaction = withTransaction(async (tx) => {
    void tx.query("SELECT delayed_success");
  }, () => fakePool({
    onQuery: (sql) => {
      events.push(sql);
      if (sql === "SELECT delayed_success") {
        queryStarted.resolve();
        return queryGate.promise;
      }
      return undefined;
    },
  }));

  await queryStarted.promise;
  assert.equal(events.includes("COMMIT"), false);
  queryGate.resolve({ rows: [], rowCount: 0 });
  await transaction;
  assert.deepEqual(events, ["BEGIN", "SELECT delayed_success", "COMMIT"]);
});

test("an unawaited rejected executor query prevents COMMIT and rolls back", async () => {
  const queryStarted = deferred<void>();
  const queryGate = deferred<{ rows: []; rowCount: number }>();
  const queryError = new Error("query failed");
  const events: string[] = [];
  const transaction = withTransaction(async (tx) => {
    void tx.query("SELECT delayed_failure");
  }, () => fakePool({
    onQuery: (sql) => {
      events.push(sql);
      if (sql === "SELECT delayed_failure") {
        queryStarted.resolve();
        return queryGate.promise;
      }
      return undefined;
    },
  }));

  await queryStarted.promise;
  assert.equal(events.includes("COMMIT"), false);
  queryGate.reject(queryError);
  await assert.rejects(transaction, (error) => error === queryError);
  assert.deepEqual(events, ["BEGIN", "SELECT delayed_failure", "ROLLBACK"]);
});

test("multiple pending executor queries all settle before COMMIT", async () => {
  const firstStarted = deferred<void>();
  const secondStarted = deferred<void>();
  const firstGate = deferred<{ rows: []; rowCount: number }>();
  const secondGate = deferred<{ rows: []; rowCount: number }>();
  const events: string[] = [];
  const transaction = withTransaction(async (tx) => {
    void tx.query("SELECT first_pending");
    void tx.query("SELECT second_pending");
  }, () => fakePool({
    onQuery: (sql) => {
      events.push(sql);
      if (sql === "SELECT first_pending") {
        firstStarted.resolve();
        return firstGate.promise;
      }
      if (sql === "SELECT second_pending") {
        secondStarted.resolve();
        return secondGate.promise;
      }
      return undefined;
    },
  }));

  await Promise.all([firstStarted.promise, secondStarted.promise]);
  secondGate.resolve({ rows: [], rowCount: 0 });
  assert.equal(events.includes("COMMIT"), false);
  firstGate.resolve({ rows: [], rowCount: 0 });
  await transaction;
  assert.deepEqual(events, ["BEGIN", "SELECT first_pending", "SELECT second_pending", "COMMIT"]);
});

test("an unawaited rejected query is observed without an unhandled rejection", async () => {
  const queryError = new Error("private unawaited query failure");
  const unhandled: unknown[] = [];
  const onUnhandled = (error: unknown) => { unhandled.push(error); };
  process.on("unhandledRejection", onUnhandled);
  try {
    await assert.rejects(withTransaction(async (tx) => {
      void tx.query("SELECT rejected_unawaited");
    }, () => fakePool({
      queryError: (sql) => sql === "SELECT rejected_unawaited" ? queryError : undefined,
    })), (error) => error === queryError);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("awaited query failure preserves the original error", async () => {
  const queryError = new Error("awaited query failure");
  await assert.rejects(withTransaction(async (tx) => {
    await tx.query("SELECT awaited_failure");
  }, () => fakePool({
    queryError: (sql) => sql === "SELECT awaited_failure" ? queryError : undefined,
  })), (error) => error === queryError);
});

test("callback failure waits for started queries before rollback and release", async () => {
  const queryStarted = deferred<void>();
  const queryGate = deferred<{ rows: []; rowCount: number }>();
  const callbackError = new Error("callback failure");
  const events: string[] = [];
  const transaction = withTransaction(async (tx) => {
    void tx.query("UPDATE pending_before_rollback");
    throw callbackError;
  }, () => fakePool({
    onQuery: (sql) => {
      events.push(sql);
      if (sql === "UPDATE pending_before_rollback") {
        queryStarted.resolve();
        return queryGate.promise;
      }
      return undefined;
    },
    onRelease: () => { events.push("RELEASE"); },
  }));

  await queryStarted.promise;
  assert.deepEqual(events, ["BEGIN", "UPDATE pending_before_rollback"]);
  queryGate.resolve({ rows: [], rowCount: 0 });
  await assert.rejects(transaction, (error) => error === callbackError);
  assert.deepEqual(events, ["BEGIN", "UPDATE pending_before_rollback", "ROLLBACK", "RELEASE"]);
});

test("multiple query failures choose the earliest-started query deterministically", async () => {
  const firstStarted = deferred<void>();
  const secondStarted = deferred<void>();
  const firstGate = deferred<{ rows: []; rowCount: number }>();
  const secondGate = deferred<{ rows: []; rowCount: number }>();
  const firstError = new Error("first query failure");
  const secondError = new Error("second query failure");
  const events: string[] = [];
  const transaction = withTransaction(async (tx) => {
    void tx.query("SELECT first_failure");
    void tx.query("SELECT second_failure");
  }, () => fakePool({
    onQuery: (sql) => {
      events.push(sql);
      if (sql === "SELECT first_failure") {
        firstStarted.resolve();
        return firstGate.promise;
      }
      if (sql === "SELECT second_failure") {
        secondStarted.resolve();
        return secondGate.promise;
      }
      return undefined;
    },
  }));

  await Promise.all([firstStarted.promise, secondStarted.promise]);
  secondGate.reject(secondError);
  assert.equal(events.includes("COMMIT"), false);
  firstGate.reject(firstError);
  await assert.rejects(transaction, (error) => error === firstError);
  assert.deepEqual(events, ["BEGIN", "SELECT first_failure", "SELECT second_failure", "ROLLBACK"]);
});

test("callback failure remains primary when a tracked query also fails", async () => {
  const queryError = new Error("tracked query failure");
  const callbackError = new Error("callback failure");
  await assert.rejects(withTransaction(async (tx) => {
    void tx.query("SELECT query_failure");
    throw callbackError;
  }, () => fakePool({
    queryError: (sql) => sql === "SELECT query_failure" ? queryError : undefined,
  })), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, callbackError);
    assert.deepEqual(error.errors, [callbackError, queryError]);
    return true;
  });
});

test("executor rejects queries after transaction completion without using the client", async () => {
  let savedExecutor: DatabaseQueryExecutor | undefined;
  const events: string[] = [];
  await withTransaction(async (tx) => { savedExecutor = tx; }, () => fakePool({
    onQuery: (sql) => { events.push(sql); },
  }));

  assert.ok(savedExecutor);
  await assert.rejects(savedExecutor.query("SELECT after_completion"), /no longer active/);
  assert.deepEqual(events, ["BEGIN", "COMMIT"]);
});

test("normal release failure after COMMIT is explicitly reported as committed", async () => {
  const releaseError = new Error("private pool cleanup failure");
  const events: string[] = [];
  let releaseAttempts = 0;

  await assert.rejects(withTransaction(async () => "committed-value", () => fakePool({
    onQuery: (sql) => { events.push(sql); },
    onRelease: () => { releaseAttempts += 1; throw releaseError; },
  })), (error) => {
    assert.ok(error instanceof TransactionCommittedCleanupError);
    assert.equal(error.committed, true);
    assert.equal(error.cause, releaseError);
    return true;
  });

  assert.deepEqual(events, ["BEGIN", "COMMIT"]);
  assert.equal(releaseAttempts, 1);
});

test("discard release failure preserves callback and rollback failures with one attempt", async () => {
  const operationError = new Error("original callback failure");
  const rollbackError = postgresError("08006");
  const releaseError = new Error("private discard cleanup failure");
  let releaseAttempts = 0;
  let discardedWith: Error | boolean | undefined;

  await assert.rejects(withTransaction(async () => { throw operationError; }, () => fakePool({
    queryError: (sql) => sql === "ROLLBACK" ? rollbackError : undefined,
    onRelease: (error) => { releaseAttempts += 1; discardedWith = error; throw releaseError; },
  })), (error) => {
    assert.ok(error instanceof TransactionRollbackError);
    assert.equal(error.cause, operationError);
    assert.equal(error.rollbackError, rollbackError);
    assert.equal(error.releaseError, releaseError);
    return true;
  });

  assert.equal(discardedWith, rollbackError);
  assert.equal(releaseAttempts, 1);
});

test("exactly one client release occurs on every transaction failure path", async () => {
  const cases = [
    { name: "callback", queryError: () => undefined, operation: async () => { throw new Error("callback"); } },
    { name: "begin", queryError: (sql: string) => sql === "BEGIN" ? new Error("begin") : undefined, operation: async () => undefined },
    { name: "commit", queryError: (sql: string) => sql === "COMMIT" ? new Error("commit") : undefined, operation: async () => undefined },
  ];
  for (const scenario of cases) {
    let releases = 0;
    await assert.rejects(withTransaction(scenario.operation, () => fakePool({
      queryError: scenario.queryError,
      onRelease: () => { releases += 1; },
    })));
    assert.equal(releases, 1, `${scenario.name} path releases once`);
  }
});
