# PostgreSQL migrations

Migration files are forward-only SQL named with a zero-padded sequence and a short `snake_case` description, for example `0001_create_users.sql`. The runner applies lexical/numeric sequence order, rejects duplicate sequence numbers, stores a SHA-256 checksum in `public.schema_migrations`, and refuses to continue if an applied migration is changed or its file is missing. Do not edit or remove an applied migration; add a later migration instead.

## Inspect status

The command requires an exact `HOST:PORT/DATABASE` confirmation matching the effective target parsed with `pg`'s PostgreSQL connection-string parser. The CLI rejects missing ports, multiple target options, database query overrides, host lists/socket paths, and conflicting URL/query host or port values. Credentials and other secret options are never included in the displayed target. Status inspection does not create or modify the migration history table.

```powershell
npm run db:migrate:status -- --confirm-target db.example.net:5432/habesha_sites
```

## Apply migrations

Review status and the SQL first. Back up the intended database and verify its restore procedure before execution. Then run:

```powershell
npm run db:migrate -- --confirm-target db.example.net:5432/habesha_sites
```

Before applying migrations, explicitly set `DATABASE_TARGET_CLASS` to `development`, `test`, or `production`. This is an operator classification of the configured database target; it is independent of `NODE_ENV`, and there is no hostname/provider guessing. A missing or unsupported classification stops writes. Production writes additionally require `--allow-production`, even when `NODE_ENV` is unset or says `development`. Review that the classification accurately describes the confirmed target. The CLI validates the target and classification before it constructs a pool or opens a connection. It logs the effective host/database target, never the connection URL or credentials. Migrations are not run by `npm install`, app startup, builds, or tests.

Each migration runs in its own transaction while holding a PostgreSQL advisory lock. Its SQL and history row commit together. A failed migration is rolled back and execution stops; earlier successfully committed migrations remain applied. Advisory unlock is confirmed; if cleanup fails, the connection is discarded and a migration error remains the primary error. The runner stops if an earlier local migration is pending while a later one is recorded as applied; it never backfills out of order. No automatic down migration is provided.

## Required checks before any real connection

1. Review every pending SQL file and the status output; investigate checksum mismatches or missing local files instead of bypassing them.
2. Confirm the host and database name shown by the CLI are the intended target. Do not assume a local server or use an unreviewed `.env` value.
3. Verify a current backup and a tested restore procedure. For production, schedule the change and obtain the required operator approval before using `--allow-production`.
4. Use an appropriately restricted database identity; do not use a superuser for routine migrations or application traffic.
5. Confirm whether the target is a fresh schema. This initial migration set does not baseline or adopt pre-existing tables.
6. Run status, review it, then explicitly apply. Stop on any failure and inspect trusted database logs before retrying.

This Step 4.5B work only creates code and SQL files. No database connection or migration has been run.
