# Database scripts

`migrate.ts` is an explicit command-line migration tool; it is not imported by the API server. Available root commands are `npm run db:migrate:status` and `npm run db:migrate`. Both require `--confirm-target HOST:PORT/DATABASE`. Applying migrations requires an explicit `DATABASE_TARGET_CLASS=development|test|production`; production writes additionally require `--allow-production`. This classification is independent of `NODE_ENV`; missing or invalid values fail closed. See the migration README for target parsing and the required pre-connection checklist.

`npm run test:migrations` runs unit and static SQL checks with an in-memory fake client. It does not load `.env`, instantiate the PostgreSQL pool, or contact a server. `npm run typecheck:migrations` checks the scripts without emitting files.

Never add migration execution to package lifecycle hooks, API startup, build scripts, or the regular test suite. Before using a real target, follow the safety checklist in `database/migrations/README.md`.
