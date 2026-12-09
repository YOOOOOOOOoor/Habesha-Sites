import assert from "node:assert/strict";
import test from "node:test";
import { withRollbackTestTransaction, type RollbackTestClient } from "./postgresTestTransaction.js";

function clientFor(rollbackError?: Error) {
  const queries: string[] = [];
  const releases: Array<Error | boolean | undefined> = [];
  const client: RollbackTestClient = {
    async query(sql) {
      queries.push(sql);
      if (sql === "ROLLBACK" && rollbackError) throw rollbackError;
    },
    release(error) { releases.push(error); },
  };
  return { client, queries, releases };
}

test("test transaction rolls back and preserves the operation error when rollback also fails", async () => {
  const primaryError = new Error("assertion or fixture operation failed");
  const rollbackError = new Error("rollback failed");
  const mock = clientFor(rollbackError);

  await assert.rejects(
    withRollbackTestTransaction(mock.client, async () => { throw primaryError; }),
    (error: unknown) => error instanceof AggregateError
      && error.cause === primaryError
      && error.errors[0] === primaryError
      && error.errors[1] === rollbackError,
  );
  assert.deepEqual(mock.queries, ["BEGIN", "ROLLBACK"]);
  assert.equal(mock.releases[0], rollbackError, "a failed rollback discards the client");
});

test("test transaction surfaces rollback failure when the operation succeeded", async () => {
  const rollbackError = new Error("rollback failed");
  const mock = clientFor(rollbackError);

  await assert.rejects(withRollbackTestTransaction(mock.client, async () => "ok"), rollbackError);
  assert.equal(mock.releases[0], rollbackError, "a failed rollback discards the client");
});

test("test transaction preserves the operation error when rollback succeeds", async () => {
  const primaryError = new Error("operation failed");
  const mock = clientFor();

  await assert.rejects(withRollbackTestTransaction(mock.client, async () => { throw primaryError; }), primaryError);
  assert.deepEqual(mock.queries, ["BEGIN", "ROLLBACK"]);
  assert.deepEqual(mock.releases, [undefined]);
});
