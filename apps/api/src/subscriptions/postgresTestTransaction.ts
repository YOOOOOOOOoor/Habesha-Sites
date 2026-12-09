export interface RollbackTestClient {
  query(sql: string): Promise<unknown>;
  release(error?: Error | boolean): void;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error("PostgreSQL test transaction failed.", { cause: error });
}

/** Rolls back a test transaction, discarding a client if rollback cannot be confirmed. */
export async function withRollbackTestTransaction<T, Client extends RollbackTestClient>(
  client: Client,
  operation: () => Promise<T>,
): Promise<T> {
  let transactionStarted = false;
  let operationFailed = false;
  let operationError: unknown;

  try {
    await client.query("BEGIN");
    transactionStarted = true;
    return await operation();
  } catch (error) {
    operationFailed = true;
    operationError = error;
    throw error;
  } finally {
    if (!transactionStarted) {
      client.release(operationFailed ? asError(operationError) : undefined);
    } else {
      try {
        await client.query("ROLLBACK");
        client.release();
      } catch (rollbackError) {
        client.release(asError(rollbackError));
        if (operationFailed) {
          throw new AggregateError(
            [operationError, rollbackError],
            "PostgreSQL test operation and rollback both failed.",
            { cause: operationError },
          );
        }
        throw rollbackError;
      }
    }
  }
}
