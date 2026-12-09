import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResultRow } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "./pool.js";
import {
  approvedQaDatabaseTarget,
  QaDatabaseIdentityError,
  assertApprovedQaDatabaseUrl,
  verifyQaDatabaseIdentity,
} from "./qaDatabase.js";

const validIdentity = {
  login_role: "habesha_migration_test",
  database_name: "habesha_sites_qa_20261127",
  server_address: "127.0.0.1",
  server_port: 55432,
  server_version_num: 170006,
  data_directory: "D:/habesha-postgres-migration-test",
};

function fakePool(options: {
  identity?: typeof validIdentity;
  connectError?: Error;
  queryError?: Error;
} = {}): ManagedDatabasePool {
  const client: DatabaseClient = {
    query: async <Row extends QueryResultRow = QueryResultRow>() => {
      if (options.queryError) throw options.queryError;
      return { rows: [options.identity ?? validIdentity] as Row[], command: "SELECT", rowCount: 1, oid: 0, fields: [] };
    },
    release: () => undefined,
  };
  return {
    connect: async () => {
      if (options.connectError) throw options.connectError;
      return client;
    },
    end: async () => undefined,
  };
}

test("QA URL validation permits only the approved target, role, and password-free URL", () => {
  assert.equal(approvedQaDatabaseTarget(), "127.0.0.1:55432/habesha_sites_qa_20261127");
  assert.doesNotThrow(() => assertApprovedQaDatabaseUrl(
    "postgresql://habesha_migration_test@127.0.0.1:55432/habesha_sites_qa_20261127",
  ));
  for (const url of [
    "postgresql://habesha_migration_test:secret@127.0.0.1:55432/habesha_sites_qa_20261127",
    "postgresql://other-role@127.0.0.1:55432/habesha_sites_qa_20261127",
    "postgresql://habesha_migration_test@127.0.0.1:55432/habesha_sites_dev",
  ]) {
    assert.throws(() => assertApprovedQaDatabaseUrl(url), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes("secret"), false);
      assert.equal(error.message.includes("other-role"), false);
      return true;
    });
  }
});

test("live QA identity verification accepts the approved PostgreSQL server", async () => {
  await assert.doesNotReject(verifyQaDatabaseIdentity(fakePool()));
});

test("live QA identity verification accepts the approved loopback address forms only", async () => {
  await assert.doesNotReject(verifyQaDatabaseIdentity(fakePool({
    identity: { ...validIdentity, server_address: "127.0.0.1/32" },
  })));
  await assert.doesNotReject(verifyQaDatabaseIdentity(fakePool({
    identity: { ...validIdentity, server_address: "127.0.0.1" },
  })));
  await assert.doesNotReject(verifyQaDatabaseIdentity(fakePool({
    identity: { ...validIdentity, server_address: "::ffff:127.0.0.1" },
  })));
  await assert.doesNotReject(verifyQaDatabaseIdentity(fakePool({
    identity: { ...validIdentity, server_address: "0:0:0:0:0:ffff:7f00:1" },
  })));

  for (const server_address of [
    "127.0.0.1/24",
    "127.0.0.2",
    "127.0.0.2/32",
    "::1",
    "::ffff:127.0.0.2",
    "192.0.2.10",
    "192.0.2.10/32",
  ]) {
    await assert.rejects(verifyQaDatabaseIdentity(fakePool({
      identity: { ...validIdentity, server_address },
    })), (error: unknown) => {
      assert.ok(error instanceof QaDatabaseIdentityError);
      assert.deepEqual(error.diagnostic, { kind: "identity_mismatch", failedFields: ["inet_server_addr"] });
      return true;
    });
  }
});

test("connection failures have a distinct safe diagnostic and preserve the cause internally", async () => {
  const cause = Object.assign(new Error("password=private-password user=private-user"), { code: "ECONNREFUSED" });
  await assert.rejects(verifyQaDatabaseIdentity(fakePool({ connectError: cause })), (error: unknown) => {
    assert.ok(error instanceof QaDatabaseIdentityError);
    assert.deepEqual(error.diagnostic, { kind: "connection_failure", errorCategory: "NETWORK_ECONNREFUSED" });
    assert.equal(error.cause, cause);
    assert.equal(error.message.includes("private-password"), false);
    assert.equal(JSON.stringify(error.diagnostic).includes("private-user"), false);
    return true;
  });
});

test("identity query failures are distinct from connection failures and sanitized", async () => {
  const cause = Object.assign(new Error("postgres://private-user:private-password@private-host/db"), { code: "08006" });
  await assert.rejects(verifyQaDatabaseIdentity(fakePool({ queryError: cause })), (error: unknown) => {
    assert.ok(error instanceof QaDatabaseIdentityError);
    assert.deepEqual(error.diagnostic, { kind: "identity_query_failure", errorCategory: "POSTGRES_08006" });
    assert.equal(error.cause, cause);
    const publicDiagnostic = `${error.message} ${JSON.stringify(error.diagnostic)}`;
    for (const secret of ["private-user", "private-password", "private-host", "postgres://"]) {
      assert.equal(publicDiagnostic.includes(secret), false);
    }
    return true;
  });
});

test("identity mismatches report only failed field names, never the actual values", async () => {
  const identity = {
    login_role: "private-user",
    database_name: "private-database",
    server_address: "192.0.2.44",
    server_port: 5432,
    server_version_num: 160000,
    data_directory: "D:/private/postgres-data",
  };
  await assert.rejects(verifyQaDatabaseIdentity(fakePool({ identity })), (error: unknown) => {
    assert.ok(error instanceof QaDatabaseIdentityError);
    assert.deepEqual(error.diagnostic, {
      kind: "identity_mismatch",
      failedFields: [
        "current_user",
        "current_database",
        "inet_server_addr",
        "inet_server_port",
        "postgresql_major_version",
        "data_directory",
      ],
    });
    const publicDiagnostic = `${error.message} ${JSON.stringify(error.diagnostic)}`;
    for (const actualValue of Object.values(identity)) {
      assert.equal(publicDiagnostic.includes(String(actualValue)), false);
    }
    return true;
  });
});
