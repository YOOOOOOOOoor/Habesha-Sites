import type { QueryResult } from "pg";
import type { DatabaseQueryExecutor } from "../src/database/pool.js";

declare const executor: DatabaseQueryExecutor;

const parameterized: Promise<QueryResult<{ value: string }>> = executor.query<{ value: string }>(
  "SELECT $1::text AS value",
  ["safe"],
);
void parameterized;

// @ts-expect-error Callback-based queries are not part of the transaction executor.
executor.query("SELECT 1", (error: Error | null) => { void error; });

// @ts-expect-error Submittable/stream-style queries are not part of the executor.
executor.query({ submit() {} });

// @ts-expect-error The executor does not expose client release.
executor.release();

// @ts-expect-error The executor does not expose pool connection acquisition.
executor.connect();
