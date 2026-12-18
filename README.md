# Habesha Sites

Habesha Sites is an under-development managed website platform for Ethiopian businesses. The current application supports platform administrators and customer accounts managing café and restaurant websites, editing drafts, previewing changes, and publishing immutable website versions. Public pages render from the current published snapshot; drafts are not served publicly.

## Architecture

The repository is a modular-monolith npm workspaces project: a React/Vite web app, one Express API, shared Zod contracts, and explicit PostgreSQL SQL migrations. The API owns authorization, business rules, and persistence. Public HTML is rendered through the React SSR bundle; the browser-facing admin/customer application is client-rendered. The API is not split into independently deployed services.

The registered café content contracts support versions 1, 2, and 3. Current editor capabilities include structured pages and navigation, appearance controls, galleries and media, relational product/category drafts, and published `/products` listing and detail pages. Existing snapshots retain their registered renderer. Website editing, publication, customer access, and public delivery each apply server-side authorization and lifecycle rules.

| Workspace | Responsibility |
| --- | --- |
| `apps/web` | React/Vite admin and customer applications, café renderers, and public page UI |
| `apps/api` | Express routes/services, authentication, authorization, PostgreSQL access, media, and public SSR delivery |
| `packages/contracts` | Shared Zod request, response, and website-content contracts |
| `database/migrations` | Ordered PostgreSQL schema changes |
| `database/scripts` | Explicit migration CLI/runner and source-level migration tests |

## Current product capabilities

- Platform administrators can manage websites and customers, plan configuration and entitlements, subscription/payment operations, support, publishing controls, templates, and platform settings.
- Customer registration includes resumable onboarding and website creation. Customer owners can manage their account and websites, invite editors/viewers, edit unpublished content, and use plan-enabled analytics and review features. Website ownership is represented by `website_memberships`; a separate user account can belong to multiple websites.
- Subscription lifecycle, trials, grace periods, billing periods, renewal/cancellation/downgrade controls, payment requests, manual cash records, and expiry reminders are represented by application services and migrations. Cash/payment review is administrative; no external payment gateway is integrated.
- Website administrator status and expiry are separate from customer account/subscription lifecycle. Public delivery checks account eligibility, website status/expiry, and publication state independently.
- Support conversations, in-app notifications, email-delivery records, website analytics, and customer reviews have API-backed implementations. Email delivery requires deployment configuration and a provider; local media uses filesystem storage.

This is not a claim that the system is production deployed or that every database contains the current schema. Deployment hosting, durable object storage, backup/restore operations, malware scanning, and a permanent-deletion/data-export workflow remain unimplemented or undecided. See [TECHNICAL_BLUEPRINT.md](TECHNICAL_BLUEPRINT.md), [API_ARCHITECTURE.md](API_ARCHITECTURE.md), and [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) for broader decisions and remaining requirements.

Website creation starts with an unpublished draft; saving and publishing are separate actions. The editor can preview unsaved content privately. Admin website settings show and copy the full public URL. Set `PUBLIC_SITE_ORIGIN` to the public HTTP(S) origin at build time when it differs from the admin app origin; when unset, the browser origin is used.

## Database and migration status

The repository currently contains a sequential source migration set from `0001` through `0072`. The presence of migration files does not establish which migrations are applied to development, QA, or production databases; check a specific, confirmed target with the appropriate read-only status command before planning a migration. For QA, use only the dedicated workflow documented in `database/migrations/README.md`; the generic commands use the root `.env` target outside QA mode.

The migration runner discovers numbered SQL files, orders them by migration number, records names and SHA-256 checksums in `public.schema_migrations`, and reports pending, applied, checksum-mismatch, or missing-local-file states. Status requires an explicit `--confirm-target HOST:PORT/DATABASE`; applying migrations also requires `DATABASE_TARGET_CLASS=development|test|production`, and production additionally requires `--allow-production`. Each migration runs transactionally under an advisory lock. API startup does not apply migrations.

## Prerequisites and setup

Use Node.js, npm, and Git. PostgreSQL is needed for database-backed local development, but no server is started by the project. The repository does not declare a Node.js/npm engines minimum; check local versions with `node --version` and `npm --version`.

From the repository root:

```sh
npm install
```

Copy `.env.example` to an ignored root `.env` and configure only the values needed for your task. Keep credentials out of source control and browser-exposed `VITE_` variables. Start the web and API processes separately:

```sh
npm run dev
npm run dev:api
```

API liveness can run without a database configuration; readiness and database-backed features require PostgreSQL. No combined development command is defined.

Uploaded images use JPEG/PNG validation, a 5 MiB per-file limit, and bounded dimensions. `MEDIA_STORAGE_DRIVER` selects where the bytes live:

- `local` (default): files under `MEDIA_STORAGE_DIR` (defaults to repository-root `var/media`, with `template-defaults/` and `payment-receipts/` subfolders). Suitable for local development.
- `s3`: a private S3-compatible bucket configured by `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, and `S3_KEY_PREFIX` (see `.env.example`). Use this on hosts whose disk does not survive redeploys.

Either way, media is served only through the API's authorized routes such as `/media/:assetId`; the bucket stays private and no public or redirect URLs are issued. To move existing local files into a bucket, configure the `s3` settings and run `npm run media:copy-to-s3 --workspace=@habesha/api -- --dry-run`, then run it again without `--dry-run`. Existing objects are never overwritten, and database rows need no change.

## Common checks

```sh
npm run build
npm run build:api
npm run test:migrations
npm run typecheck:migrations
npm run test:integration:api
npm run test:web-routes
npm run test:templates
npm run verify:ssr
```

The migration tests use fake clients and static SQL checks; they do not verify a live PostgreSQL schema. PostgreSQL integration commands are separately defined in `apps/api/package.json` and require the intended isolated test database and target guards.

To inspect the migration state of a deliberately selected database:

```sh
npm run db:migrate:status -- --confirm-target HOST:PORT/DATABASE
```

This command connects to the specified effective target. Do not use it against an unknown database. QA must use `apps/api/scripts/migrate-qa.ps1 -Operation Status`; applying to QA must use `apps/api/scripts/migrate-qa.ps1 -Operation Apply`. The QA workflow checks the live server identity and lists all pending migrations before confirmation. Do not use the generic commands for QA. Applying to development or another explicitly selected target remains a separate operation:

```sh
npm run db:migrate -- --confirm-target HOST:PORT/DATABASE
```

Read [database/migrations/README.md](database/migrations/README.md) before either operation. Never assume any migration is applied based only on the repository.

## Documentation

- [Technical Blueprint](TECHNICAL_BLUEPRINT.md) — product scope and high-level technical decisions.
- [Database Design](DATABASE_DESIGN.md) — database/domain design and current implementation notes.
- [Project Structure](PROJECT_STRUCTURE.md) — code organization and boundaries.
- [API Architecture](API_ARCHITECTURE.md) — API conventions, contracts, and server boundaries.
- [Security Architecture](SECURITY_ARCHITECTURE.md) — implemented controls, remaining requirements, and deployment decisions.
- [Development Guide](DEVELOPMENT_GUIDE.md) — setup, commands, testing, and migration safety.

Architecture approval does not itself implement planned functionality. Verify the source and current migration history before relying on any feature or database state.
