# Database scripts

`migrate.ts` is an explicit command-line migration tool; it is not imported by the API server. Available root commands are `npm run db:migrate:status` and `npm run db:migrate`. Both require `--confirm-target HOST:PORT/DATABASE`. Applying migrations requires an explicit `DATABASE_TARGET_CLASS=development|test|production`; production writes additionally require `--allow-production`. This classification is independent of `NODE_ENV`; missing or invalid values fail closed. QA must use `apps/api/scripts/migrate-qa.ps1`, which verifies live QA database identity before status or application. See the migration README for the QA workflow, target parsing, and required pre-connection checklist.

Migration `0009` adds the `auth_login_attempts` table used by the PostgreSQL-backed admin login limiter. Login requires that migration to be applied on its database. The source migration file is not evidence of deployment; status must be checked through the explicit, target-confirmed CLI. The migration runner discards its client when rollback fails during either migration execution or history-table initialization.

Migration `0018` adds the manual payment review foundation and a disabled-by-default publication approval control. It creates no payment-account configuration and must be reviewed and applied explicitly with the same target-confirmed commands described in `database/migrations/README.md`.

`npm run test:migrations` runs unit and static SQL checks with an in-memory fake client. It covers migration and history-table initialization rollback handling, client discard after rollback failure (including successful advisory unlock), missing local migration history, and target rejection before the pool factory runs. It does not load `.env`, instantiate the PostgreSQL pool, or contact a server. `npm run typecheck:migrations` checks the scripts without emitting files.

`npm run test:migration:account-subscriptions` runs source-level checks for migrations `0044` and `0045`, including the immutable cash-payment snapshot and the event-period link repair scenarios. The event-link scenarios are static contract tests; PostgreSQL integration is run separately against an explicitly isolated database.

Never add migration execution to package lifecycle hooks, API startup, build scripts, or the regular test suite. Before using a real target, follow the safety checklist in `database/migrations/README.md`.
