import type { QueryResult, QueryResultRow } from "pg";
import type { DatabaseClient, DatabaseQueryExecutor, ManagedDatabasePool } from "./pool.js";
import { getApiDatabasePool } from "./pool.js";
import { mapPostgresError } from "./postgresError.js";
import { TransactionCommittedCleanupError, TransactionRollbackError } from "./transactionErrors.js";

export { TransactionRollbackError, TransactionCommittedCleanupError } from "./transactionErrors.js";

function asDiscardError(error: unknown): Error {
  return error instanceof Error ? error : new Error("Database transaction failed.");
}

function withSecondaryFailure(primary: unknown, secondary: unknown, message: string): AggregateError {
  return new AggregateError([primary, secondary], message, { cause: primary });
}

interface PendingQuery {
  settled: Promise<void>;
  markSettled(): void;
}

interface TrackedQueryFailure {
  sequence: number;
  error: unknown;
}

const rollbackCleanups = new WeakMap<DatabaseQueryExecutor, Array<() => Promise<void>>>();

/** Register external temporary artifacts that should be removed after a confirmed rollback. */
export function registerTransactionRollbackCleanup(executor: DatabaseQueryExecutor, cleanup: () => Promise<void>): void {
  const cleanups = rollbackCleanups.get(executor) ?? [];
  cleanups.push(cleanup);
  rollbackCleanups.set(executor, cleanups);
}

async function runRollbackCleanups(executor: DatabaseQueryExecutor): Promise<void> {
  const cleanups = rollbackCleanups.get(executor) ?? [];
  rollbackCleanups.delete(executor);
  await Promise.allSettled(cleanups.map((cleanup) => cleanup()));
}

function observedRejection<T>(error: unknown): Promise<T> {
  const rejected = Promise.reject<T>(error);
  void rejected.catch(() => undefined);
  return rejected;
}

function createTrackedExecutor(client: DatabaseClient): {
  executor: DatabaseQueryExecutor;
  close(): void;
  drain(): Promise<unknown[]>;
} {
  let active = true;
  let nextSequence = 0;
  const pending = new Map<number, PendingQuery>();
  const failures: TrackedQueryFailure[] = [];

  const executor: DatabaseQueryExecutor = Object.freeze({
    query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<Row>> {
      if (!active) return observedRejection(new Error("The transaction executor is no longer active."));
      if (typeof sql !== "string" || (values !== undefined && !Array.isArray(values))) {
        return observedRejection(new TypeError("Transaction queries require SQL text and an optional parameter array."));
      }

      const sequence = nextSequence++;
      let markSettled!: () => void;
      const settled = new Promise<void>((resolve) => { markSettled = resolve; });
      const entry: PendingQuery = { settled, markSettled };
      // Register before calling pg so even synchronous client failures are tracked.
      pending.set(sequence, entry);

      let clientQuery: Promise<QueryResult<Row>>;
      try {
        clientQuery = Promise.resolve(client.query<Row>(sql, values));
      } catch (error) {
        clientQuery = Promise.reject(error);
      }

      const observed: Promise<QueryResult<Row>> = clientQuery.then(
        (result): QueryResult<Row> => {
          pending.delete(sequence);
          entry.markSettled();
          return result;
        },
        (error: unknown): never => {
          failures.push({ sequence, error });
          pending.delete(sequence);
          entry.markSettled();
          throw error;
        },
      );
      // This observer prevents an unawaited executor query from becoming an
      // unhandled rejection while preserving rejection for callers that await it.
      void observed.catch(() => undefined);
      return observed;
    },
  });

  return {
    executor,
    close() { active = false; },
    async drain() {
      while (pending.size > 0) {
        await Promise.all([...pending.values()].map((query) => query.settled));
      }
      return failures
        .sort((left, right) => left.sequence - right.sequence)
        .map((failure) => failure.error);
    },
  };
}

/**
 * Runs one operation on one checked-out client. Nested transactions are unsupported:
 * repositories in the operation must receive and use this executor rather than
 * acquiring another pool client. This is a composition convention, not a guard
 * against code explicitly importing and using the global pool.
 * Every executor query must be awaited, and callbacks must not schedule detached
 * transaction work. Queries started through the executor are drained before
 * COMMIT or rollback completion; work scheduled after the callback returns cannot
 * be detected by this helper. If callback and query failures coexist, the callback
 * failure remains primary and query failures are retained as secondary errors. If
 * only queries fail, the earliest-started failing query is primary.
 */
export async function withTransaction<T>(
  operation: (executor: DatabaseQueryExecutor) => Promise<T>,
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): Promise<T> {
  let client: DatabaseClient;
  try {
    client = await getPool().connect();
  } catch (error) {
    throw mapPostgresError(error) ?? error;
  }

  let released = false;
  const releaseOnce = (error?: Error): void => {
    if (released) return;
    released = true;
    client.release(error);
  };

  try {
    await client.query("BEGIN");
  } catch (beginError) {
    try {
      releaseOnce(asDiscardError(beginError));
    } catch (releaseError) {
      throw withSecondaryFailure(beginError, releaseError, "Transaction BEGIN failed and client discard also failed.");
    }
    throw beginError;
  }

  const tracked = createTrackedExecutor(client);
  let result!: T;
  let callbackFailed = false;
  let callbackError: unknown;
  try {
    result = await operation(tracked.executor);
  } catch (error) {
    callbackFailed = true;
    callbackError = error;
  }

  // Close the capability before draining: delayed detached work cannot begin a
  // query after the callback completes, and all already-started work is settled
  // before the client can be rolled back, committed, or released.
  tracked.close();
  const queryErrors = await tracked.drain();
  const additionalQueryErrors = callbackFailed
    ? queryErrors.filter((error) => error !== callbackError)
    : queryErrors;
  const operationFailed = callbackFailed || queryErrors.length > 0;
  const operationError = callbackFailed
    ? additionalQueryErrors.length > 0
      ? new AggregateError(
        [callbackError, ...additionalQueryErrors],
        "The transaction callback and one or more executor queries failed.",
        { cause: callbackError },
      )
      : callbackError
    : queryErrors[0];

  if (operationFailed) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      let releaseError: unknown;
      try {
        releaseOnce(asDiscardError(rollbackError));
      } catch (error) {
        releaseError = error;
      }
      throw new TransactionRollbackError(operationError, rollbackError, releaseError);
    }

    await runRollbackCleanups(tracked.executor);

    try {
      releaseOnce();
    } catch (releaseError) {
      throw withSecondaryFailure(operationError, releaseError, "Transaction failed and client release also failed.");
    }
    throw operationError;
  }

  try {
    await client.query("COMMIT");
  } catch (commitError) {
    try {
      releaseOnce(asDiscardError(commitError));
    } catch (releaseError) {
      throw withSecondaryFailure(commitError, releaseError, "Transaction COMMIT failed and client discard also failed.");
    }
    throw commitError;
  }

  rollbackCleanups.delete(tracked.executor);

  try {
    releaseOnce();
  } catch (releaseError) {
    throw new TransactionCommittedCleanupError(releaseError);
  }
  return result;
}
