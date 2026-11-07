import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import { env } from "../config/env.js";
import { ApiError } from "../errors/apiError.js";

/** Promise-only SQL capability used by application repositories. */
export interface DatabaseQueryExecutor {
  query<Row extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>>;
}

export interface DatabaseClient extends DatabaseQueryExecutor {
  /** Passing an error tells pg-pool to discard rather than reuse this client. */
  release(error?: Error | boolean): void;
}

export interface ManagedDatabasePool {
  connect(): Promise<DatabaseClient>;
  end(): Promise<void>;
}

export function createDatabasePoolManager(
  getConnectionString: () => string | undefined,
  makePool: (connectionString: string) => ManagedDatabasePool = createDatabasePool,
) {
  let pool: ManagedDatabasePool | undefined;

  return {
    getPool(): ManagedDatabasePool {
      if (pool) return pool;
      const connectionString = getConnectionString();
      if (!connectionString) {
        throw new ApiError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable.");
      }
      pool = makePool(connectionString);
      return pool;
    },
    async close(): Promise<void> {
      const currentPool = pool;
      pool = undefined;
      await currentPool?.end();
    },
  };
}

const apiPoolManager = createDatabasePoolManager(() => env.DATABASE_URL);

/** Returns the lazily-created singleton pool used by this API process. */
export function getApiDatabasePool(): ManagedDatabasePool {
  return apiPoolManager.getPool();
}

/** Closes the API pool if readiness has initialized it. */
export function closeApiDatabasePool(): Promise<void> {
  return apiPoolManager.close();
}

/**
 * Creates a pool for an explicitly requested database operation. The API uses
 * one lazy singleton manager; migration commands may create their own pool in
 * their separate process. Constructing a Pool does not open a connection.
 */
export function createDatabasePool(connectionString = env.DATABASE_URL): ManagedDatabasePool {
  if (!connectionString) {
    throw new ApiError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable.");
  }
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
  });
  pool.on("error", () => {
    console.error("PostgreSQL pool reported an idle client error.");
  });
  return pool;
}
