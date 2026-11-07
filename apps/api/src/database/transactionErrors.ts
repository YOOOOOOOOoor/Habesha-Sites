export class TransactionRollbackError extends Error {
  readonly rollbackError: unknown;
  readonly releaseError?: unknown;

  constructor(operationError: unknown, rollbackError: unknown, releaseError?: unknown) {
    super("The transaction operation failed and rollback could not be confirmed.", { cause: operationError });
    this.name = "TransactionRollbackError";
    this.rollbackError = rollbackError;
    this.releaseError = releaseError;
  }
}

/** The transaction committed; only returning its connection to the pool failed. */
export class TransactionCommittedCleanupError extends Error {
  readonly committed = true;

  constructor(releaseError: unknown) {
    super("The transaction committed, but database client cleanup failed.", { cause: releaseError });
    this.name = "TransactionCommittedCleanupError";
  }
}
