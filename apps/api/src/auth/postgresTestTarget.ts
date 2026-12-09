import type { PoolConfig } from "pg";
import { parseIntoClientConfig } from "pg-connection-string";

const TARGETS = Object.freeze([
  Object.freeze({
    host: "127.0.0.1",
    port: 55432,
    database: "habesha_sites_migration_test",
    user: "habesha_migration_test",
  }),
  Object.freeze({
    host: "127.0.0.1",
    port: 55432,
    database: "habesha_sites_cash_idempotency_test_20261124",
    user: "habesha_migration_test",
  }),
]);

/**
 * Build a minimal Pool configuration only for explicitly approved isolated
 * test databases. Query options are rejected wholesale so host/service/ssl/options and
 * future parser parameters cannot override the target. Only the parsed password
 * is carried forward; connection routing fields are fixed here.
 */
export function isolatedPostgresTestPoolConfig(
  connectionString: string | undefined,
  targetClass: string | undefined,
): PoolConfig | undefined {
  if (!connectionString || targetClass !== "test") return undefined;

  try {
    const url = new URL(connectionString);
    const target = TARGETS.find((candidate) => url.hostname === candidate.host
      && url.port === String(candidate.port)
      && url.pathname === `/${candidate.database}`
      && url.username === candidate.user);
    if ((url.protocol !== "postgres:" && url.protocol !== "postgresql:")
      || !target
      || url.search !== ""
      || url.hash !== "") {
      return undefined;
    }

    const parsed = parseIntoClientConfig(connectionString);
    if (parsed.host !== target.host
      || String(parsed.port) !== String(target.port)
      || parsed.database !== target.database
      || parsed.user !== target.user
      || typeof parsed.password !== "string"
      || parsed.password.length === 0) {
      return undefined;
    }

    // Do not pass the connection URL or its parser config to pg. In particular,
    // URL options cannot change the target or search_path. Explicit fields also
    // take precedence over libpq-style environment defaults used by pg.
    return {
      host: target.host,
      port: target.port,
      database: target.database,
      user: target.user,
      password: parsed.password,
      ssl: false,
      options: "-c search_path=public",
    };
  } catch {
    return undefined;
  }
}

export function createIsolatedPostgresTestPool<T>(
  connectionString: string | undefined,
  targetClass: string | undefined,
  createPool: (config: PoolConfig) => T,
): T | undefined {
  const config = isolatedPostgresTestPoolConfig(connectionString, targetClass);
  return config === undefined ? undefined : createPool(config);
}
