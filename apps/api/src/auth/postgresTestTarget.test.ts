import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createIsolatedPostgresTestPool,
  isolatedPostgresTestPoolConfig,
} from "./postgresTestTarget.js";

const approvedUrl = "postgresql://habesha_migration_test:unit-test-password@127.0.0.1:55432/habesha_sites_migration_test";
const approvedCashUrl = "postgresql://habesha_migration_test:unit-test-password@127.0.0.1:55432/habesha_sites_cash_idempotency_test_20261124";

test("accepts only the effective approved PostgreSQL test target and pins public search_path", () => {
  const config = isolatedPostgresTestPoolConfig(approvedUrl, "test");
  assert.ok(config);
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 55432);
  assert.equal(config.database, "habesha_sites_migration_test");
  assert.equal(config.user, "habesha_migration_test");
  assert.equal(config.ssl, false);
  assert.equal(config.options, "-c search_path=public");
  assert.equal(config.password, "unit-test-password");
  assert.equal(isolatedPostgresTestPoolConfig(approvedUrl, "development"), undefined);

  const cashConfig = isolatedPostgresTestPoolConfig(approvedCashUrl, "test");
  assert.ok(cashConfig);
  assert.equal(cashConfig.host, "127.0.0.1");
  assert.equal(cashConfig.port, 55432);
  assert.equal(cashConfig.database, "habesha_sites_cash_idempotency_test_20261124");
  assert.equal(cashConfig.user, "habesha_migration_test");
  assert.equal(cashConfig.options, "-c search_path=public");
});

test("rejects target, service, credential, and search_path URL overrides before pool construction", () => {
  const rejectedUrls = [
    `${approvedUrl}?host=example.com`,
    `${approvedUrl}?port=5432`,
    `${approvedUrl}?host=127.0.0.1&port=5432`,
    `${approvedUrl}?hostaddr=192.0.2.10`,
    `${approvedUrl}?database=other_database`,
    `${approvedUrl}?user=other_user`,
    `${approvedUrl}?service=other_service`,
    `${approvedUrl}?options=-csearch_path%3Dother_schema`,
    `${approvedUrl}?sslmode=require`,
    approvedUrl.replace("habesha_sites_migration_test", "habesha_sites_dev"),
    approvedUrl.replace("habesha_sites_migration_test", "habesha_sites_cash_idempotency_test_20261125"),
    approvedCashUrl.replace(":55432/", ":5432/"),
    approvedCashUrl.replace("127.0.0.1", "localhost"),
    approvedCashUrl.replace("habesha_migration_test", "other_role"),
  ];
  let poolFactoryCalls = 0;
  let databaseConnectionCalls = 0;

  for (const connectionString of rejectedUrls) {
    const pool = createIsolatedPostgresTestPool(connectionString, "test", () => {
      poolFactoryCalls += 1;
      return { connect() { databaseConnectionCalls += 1; } };
    });
    assert.equal(pool, undefined);
  }

  assert.equal(poolFactoryCalls, 0);
  assert.equal(databaseConnectionCalls, 0);
});

test("rejects multiple-host, multiple-port, malformed, and incomplete connection URLs", () => {
  const ambiguousUrls = [
    "postgresql://habesha_migration_test:pw@127.0.0.1:55432,example.com:5432/habesha_sites_migration_test",
    "postgresql://habesha_migration_test:pw@127.0.0.1:55432:5433/habesha_sites_migration_test",
    "postgresql://habesha_migration_test:pw@127.0.0.1/habesha_sites_migration_test",
    "not-a-postgres-url",
  ];
  let poolFactoryCalls = 0;

  for (const connectionString of ambiguousUrls) {
    const pool = createIsolatedPostgresTestPool(connectionString, "test", () => {
      poolFactoryCalls += 1;
      return {};
    });
    assert.equal(pool, undefined);
  }

  assert.equal(poolFactoryCalls, 0);
});
