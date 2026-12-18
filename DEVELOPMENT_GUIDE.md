# Habesha Sites Development Guide

This handbook describes the repository as it exists today. Habesha Sites is under development; implemented features below are distinguished from production deployment work and roadmap ideas.

Current café website support includes content contract versions 1–3, a page/navigation editor, media library, relational product/category drafts, and published `/products` listing/detail pages. Existing content versions remain readable through their registered renderer. The source migration sequence is `0001`–`0066`; migration `0066_admin_support_unread_notifications.sql` is a local file and has not been applied to any database. Check a specific database's status before deploying code that depends on newer schema.

## 1. Project overview

### Customer-owner suspension and team access

The customer identity is the owner user referenced by `customer_lifecycles.customer_id` and the website's Owner membership. Suspending that account blocks customer access to its websites for Owners, Editors, and Viewers without deactivating team members' separate user accounts. Website lists/dashboard summaries, website-scoped APIs, team operations, analytics/reviews, and public eligibility use the current owner's account state. A team member with memberships under multiple customers can continue accessing websites whose owners remain active. Platform-admin routes retain their separate authorization for administrative review and restoration.

Account restoration changes the selected owner's activation state without reactivating suspended/expired websites, changing website expiry/publication, or overriding subscription/trial eligibility. Existing `lifecycle_suspended` website markers are retained and are not cleared by subscription lifecycle processing. Website administration remains a separate control.

Habesha Sites is a managed website platform in development for Ethiopian businesses. Platform administrators and customer accounts can create/manage sites, edit drafts, preview them, and publish at `/site/:slug`. The system is a modular monolith: one React/Vite web app, one Express API process, shared contracts, and PostgreSQL.

The web workspace contains protected client-rendered admin and customer areas plus public React renderers. The API owns HTTP handling, business rules, authorization, and data access. Shared contracts hold cross-workspace validation/types. SQL migrations and their explicit runner live in `database/`. Website drafts and immutable publication snapshots are separate; public website resolution reads only the current published snapshot and independently checks account lifecycle, website status/expiry, and publication.

## 2. Technology stack

Installed workspace dependencies include Node.js/TypeScript, Express 5, PostgreSQL client `pg`, `pg-connection-string`, dotenv, Helmet and CORS on the API; React 19, React DOM, Vite 8, React Router 8, Tailwind CSS 4, Axios, Sonner, and Lucide React on the web; and Zod 4 for shared contracts. TypeScript, tsx, Vite, and the React Vite plugin support development/build tasks. npm workspaces coordinate packages.

PostgreSQL is the persistence target and SQL migration set, not an automatically started bundled service. The application implements customer and administrator authentication itself; it does not use an external authentication provider. No object-storage provider, ORM, or deployment provider is selected/implemented. Cloudinary and Vercel mentioned in architecture are candidates only. shadcn/ui appears in the blueprint; its presence in `components.json` does not mean a complete component library or product feature exists.

## 3. Repository and workspace structure

- `apps/web`: React application, Vite client and SSR entry points, public template/rendering code, API client, and SSR verification script.
- `apps/api`: Express server, configuration, routes, middleware, database helpers, and public delivery/SSR integration.
- `packages/contracts`: framework-independent shared Zod schemas and inferred types.
- `database/migrations`: 66 sequential SQL source files, `0001`–`0066`, covering website foundation, customers/teams, plans/subscriptions/payments, support/notifications, reviews/analytics, templates, and audit history. `0066` is not applied to any database. Files do not prove any other target's deployment state.
- `apps/api/src/auth`: password verification/provisioning, server-side session, cookie, and login-rate-limit logic.
- `database/scripts`: explicit migration CLI/runner and fake-client migration tests.
- `docs`: supporting design references, phase notes, compatibility documents, and audit reports.
- Root Markdown files: product/technical blueprint, database design, project structure, API architecture, security architecture, this guide, and README entry point.

The root package manifest defines the three npm workspaces. Database scripts are root-level tools rather than an npm workspace.

## 4. Prerequisites

Use Node.js and npm, Git, and PostgreSQL when working on database-dependent behavior. The project does not declare an engines field or minimum Node/npm versions, so check the locally installed versions with `node --version` and `npm --version`. Install a PostgreSQL version supported by the selected local environment; no minimum version is declared here. VS Code is an optional editor.

## 5. Installation and initial setup

Obtain/clone the repository, change to its root, and install all workspaces and root tools:

```sh
npm install
```

npm links the declared workspaces (`apps/web`, `apps/api`, `packages/contracts`) and installs their dependencies from the root lockfile. Copy `.env.example` to an ignored root `.env` and set only values needed for your task. The frontend and API have separate development commands; there is no combined dev command. Frontend development can run without PostgreSQL. API liveness can run without a configured database; readiness/database-backed operations need an available, intentionally configured PostgreSQL instance.

## 6. Environment configuration

`.env.example` is the source for the current variables. Copy it to `.env` in the repository root (`Habesha-Site/.env`), alongside the root `package.json`. The API resolves that file relative to `apps/api/src/config/env.ts`; Vite also uses the repository root as its env directory. Do not place secrets in `VITE_` variables: those are exposed to browser builds.

| Variable | Purpose / required status | Exposure and default |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Optional browser API base URL. | Browser-exposed by Vite; defaults in code to `/api/v1`. Never put secrets here. |
| `PUBLIC_SITE_ORIGIN` | Optional public website origin used for editor links and the creation page URL preview. | Exposed as a public build value only; set an HTTP(S) origin such as `https://sites.example.com`, with no path. If unset, the app uses the current browser origin. |
| `NODE_ENV` | API mode; optional, accepts `development`, `test`, or `production`. | Server-only; defaults to `development`. |
| `PORT` | API HTTP port. | Server-only; defaults to `3001`. |
| `SHUTDOWN_GRACE_PERIOD_MS` | API graceful-shutdown timeout. | Server-only; defaults to `10000`. |
| `ENTITLEMENT_OVERRIDE_EXPIRY_INTERVAL_MS` | Optional entitlement-override expiry worker interval; values must be 1000–3600000 milliseconds. | Server-only; defaults to `60000`. |
| `ENTITLEMENT_OVERRIDE_EXPIRY_BATCH_SIZE` | Optional maximum rows processed per entitlement-override expiry batch; values must be 1–1000. | Server-only; defaults to `100`. |
| `CORS_ORIGIN` | One exact allowed HTTP(S) origin for API CORS; paths, wildcard values, and multiple origins are invalid. | Server-only; development defaults to `http://localhost:5173`; tests must set an explicit test origin; production requires an explicit valid value and fails startup if it is missing or invalid. |
| `AUTH_COOKIE_SAME_SITE` | Browser cookie cross-site policy. | Server-only; defaults to `lax` outside production; production must explicitly set `lax` or `none`. `none` is production-only and the cookie remains `Secure`. |
| `DATABASE_URL` | PostgreSQL connection URL for API DB operations; optional for liveness. | Server-only secret; blank/unset means no configured DB. Keep credentials in `.env` or a deployment secret manager. |
| `DATABASE_TARGET_CLASS` | Explicit database operator classification: `development`, `test`, or `production`. Required for migration writes and initial-admin provisioning, not ordinary API startup. | Server-only; no safe default. This declaration does not independently prove database identity. |
| `SESSION_SECRET` | HMAC key for privacy-preserving login limiter identifiers. | Server-only; required in production and must contain at least 32 UTF-8 bytes. Keep it stable and identical across API instances; rotating it changes limiter identifiers. Development/test may omit it; do not use a development secret in production. |
| `TRUSTED_PROXY_CIDRS` | Optional comma-separated exact IPs/CIDRs of trusted reverse proxies. | Server-only; unset means Express trusts no proxy. Configure only the actual proxy addresses; forwarded IP/protocol headers otherwise do not establish client identity or HTTPS. |
| `MEDIA_STORAGE_DRIVER` | Media storage provider: `local` or `s3`. | Server-only; defaults to `local`. Any other value fails startup. `s3` is refused in QA mode. |
| `MEDIA_STORAGE_DIR` | Local media storage directory, used by the `local` driver and as the default source for `media:copy-to-s3`. | Server-only; defaults to `<repository-root>/var/media`. |
| `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Bucket location and credentials for `MEDIA_STORAGE_DRIVER=s3`. | Server-only; all four are required with `s3`, and startup fails if any is missing or malformed. `S3_SECRET_ACCESS_KEY` is a secret. |
| `S3_ENDPOINT` | Optional custom endpoint for S3-compatible (non-AWS) providers. | Server-only; absolute URL without credentials, query, or fragment; HTTPS is required in production. Unset uses AWS. |
| `S3_FORCE_PATH_STYLE` | Optional `true`/`false` for providers that require path-style addressing. | Server-only; defaults to `false`. |
| `S3_KEY_PREFIX` | Optional key prefix shared by all media in the bucket. | Server-only; safe characters only, no leading slash or `.`/`..`/empty segments; a trailing `/` is added. |
| `MAIL_HOST`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` | Optional SMTP settings; if any is set, all four are required together for email delivery. | Server-only; `MAIL_PASSWORD` is a secret. Leave all four unset to disable configured SMTP delivery. |
| `MAIL_PORT` | Optional SMTP port when mail settings are configured. | Server-only; defaults to `587`; must be a valid port number. |
| `MAIL_SECURE` | Optional SMTP TLS mode when mail settings are configured. | Server-only; defaults to `true` on port `465`, otherwise `false`. |
| `GEMINI_API_KEY` | Optional credential for Gemini-backed features. | Server-only secret; unset when those features are not configured. |
| `GEMINI_MODEL` | Optional Gemini model identifier. | Server-only; defaults to `gemini-3.8-flash`. |
| `GEMINI_REQUEST_TIMEOUT_MS` | Optional Gemini request timeout; values must be 10000–120000 milliseconds. | Server-only; defaults to `90000`. |

Development, test, and production need separate databases and credentials. Never reuse a production or shared database for tests. API tests set `NODE_ENV=test`, an explicit test `CORS_ORIGIN`, and a test-only session secret in the test runner setup. Production deployments must set `NODE_ENV=production`, a narrow exact `CORS_ORIGIN`, `AUTH_COOKIE_SAME_SITE`, and `SESSION_SECRET`; startup fails closed when required values are absent or invalid. Production cookie `SameSite=none` is needed only for a genuinely cross-site browser/API deployment and requires HTTPS. The Vite dev server proxies `/api` to `127.0.0.1:3001`; production must deploy a compatible same-origin or explicitly configured cross-origin topology. The migration target class is independent from `NODE_ENV`; inspect the effective target separately before writes.

## 7. Development commands

Run these commands from the repository root unless marked otherwise. Root scripts were checked against `package.json` and workspace scripts.

| Command | Effect / database need |
| --- | --- |
| `npm install` | Install/link dependencies for all workspaces. |
| `npm run workspaces:check` | List/validate installed workspace dependencies (`npm ls --workspaces --depth=0`). |
| `npm run dev` | Start Vite frontend dev server (default Vite port). No DB required. |
| `npm run dev:api` | Start API in tsx watch mode; builds shared contracts first. DB not required for liveness. |
| `npm run build` | Web typecheck, client build, and SSR build; no DB required. |
| `npm run build:client` | Build web client manifest and assets. |
| `npm run build:ssr` | Build the web SSR bundle. |
| `npm run build:api` | Build contracts then compile API. No DB connection/migration. |
| `npm run build:contracts` | Build shared contracts. |
| `npm run start:api` | Start compiled API (`apps/api/dist/server.js`); DB required only for DB-backed readiness/requests. |
| `npm run preview` | Preview built web client assets. |
| `npm run typecheck` | Web TypeScript check. |
| `npm run typecheck:api` / `npm run typecheck:contracts` | API and shared-contract checks. |
| `npm run verify:ssr` | Build SSR and run the web SSR verification script. |
| `npm run test:integration:api` | Builds web client/SSR and API, then runs the API integration/unit set; this command does not by itself establish real PostgreSQL integration. |
| `npm run test:auth --workspace=@habesha/api` | Runs focused authentication, session, cookie, limiter, origin, and local HTTP tests; database behavior is exercised with fakes. |
| `npm run test:auth:postgres --workspace=@habesha/api` | Runs isolated PostgreSQL auth integration tests only when the exact test target and `DATABASE_TARGET_CLASS=test` are configured; otherwise tests are skipped. Never point it at shared or production data. |
| `npm run test:team:postgres --workspace=@habesha/api` | Verifies concurrent invitation acceptance against PostgreSQL on the explicitly guarded isolated test target. Do not run against shared or production data. |
| `npm run test:publishing:postgres --workspace=@habesha/api` | PostgreSQL publishing/public-site tests on the exact guarded isolated test target. Skipped tests do not verify PostgreSQL behavior. |
| `npm run provision:admin --workspace=@habesha/api -- --confirm-target HOST:PORT/DATABASE` | Interactive one-time initial-admin provisioning. Requires `DATABASE_URL`, matching `--confirm-target`, and `DATABASE_TARGET_CLASS=development|test|production`. Production additionally requires `--allow-production`. Target validation completes before pool construction; password entry is masked and never accepted as an argument or environment variable. |
| `npm run test:migrations` | Fake-client/unit and static migration checks; does not connect to PostgreSQL. |
| `npm run typecheck:migrations` | Typecheck migration tooling without emitting output. |
| `npm run test:web-routes` / `npm run test:templates` | Run the listed web route/provider/template unit tests; these are not PostgreSQL tests. |
| `npm run test:contracts` | Test shared contract schemas. |
| `npm run test:trials --workspace=@habesha/api`, `npm run test:lifecycle --workspace=@habesha/api`, `npm run test:subscription-controls --workspace=@habesha/api` | Focused fake-backed lifecycle, payment, and subscription-control checks. |
| `npm run db:migrate:status -- --confirm-target HOST:PORT/DATABASE` | Inspect migration status; requires an intentional target and confirmation. Can connect to DB; follow database safety section. |
| `npm run db:migrate -- --confirm-target HOST:PORT/DATABASE` | Apply migrations after explicit classification/confirmation; database write. Read safety section first. |

There is no single root command that runs every test suite, and no combined frontend/API development command. Root scripts cover focused web, contracts, and migration suites; additional API-focused and PostgreSQL-gated commands are defined in `apps/api/package.json`.

## 8. Database setup and migration safety

PostgreSQL is the source of truth. The repository's current migration files run sequentially from `0001` through `0066`. Broadly, they define website/auth foundations; customer plans, entitlements, subscriptions, and payments; support, notifications, analytics, and reviews; template/homepage management; and append-only audit/delivery histories. Migration `0066_admin_support_unread_notifications.sql` is present locally and has not been applied to any database. The file set does not establish another target's applied state. SQL lives under `database/migrations`; the explicit CLI and runner live in `database/scripts`. See [database/migrations/README.md](database/migrations/README.md) for migration operations.

Status requires `--confirm-target HOST:PORT/DATABASE` matching the parsed effective target. The read-only status command compares local files with `schema_migrations` when that table exists and reports `pending`, `applied`, `checksum-mismatch`, or `missing-local-file`; it does not create the history table or apply SQL. Applying also requires `DATABASE_TARGET_CLASS=development|test|production`; production additionally requires `--allow-production`. The CLI validates these controls before constructing a connection pool. The class is an operator declaration, not independent identity verification. The runner stores SHA-256 checksums and refuses changed/missing applied files, applies each migration transactionally under an advisory lock, and rejects out-of-order history. API startup never applies migrations.

**Safety rules:**

- Never migrate an unknown database. Verify effective host, port, database name, and user independently before writes.
- Never use production or a shared database for ordinary tests.
- Production migration requires deliberate authorization and the explicit production flag, plus the documented backup/restore review.
- Do not stop, delete, or alter an existing PostgreSQL service or isolated cluster without explicit authorization.
- Do not run a migration command just to see whether PostgreSQL is available. Status itself may connect.

## 9. API development conventions

Express owns business rules and data access. Routes map HTTP requests and responses; domain services own business rules, parameterized SQL, and transaction orchestration. A separate repository layer is not currently used. Shared Zod contracts validate boundaries. JSON API routes use `/api/v1`; public HTML uses `/site/:slug`.

Canonical success envelope:

```json
{
  "success": true,
  "data": {
    "status": "ok"
  }
}
```

Canonical failure envelope:

```json
{
  "success": false,
  "message": "Request failed.",
  "code": "EXAMPLE_ERROR"
}
```

Responses may include `requestId` for correlating a response with safe server diagnostics. Validation failures may include allowlisted field details (`source`, `path`, `code`, safe `message`). Central error middleware maps failures to the flat envelope and must not disclose SQL, credentials, stack traces, or internal causes. See [API_ARCHITECTURE.md](API_ARCHITECTURE.md) and `packages/contracts/README.md` for contract details.

## 10. Frontend development conventions

The web workspace uses React, Vite, TypeScript, and React Router. Shared Zod contracts are imported from `packages/contracts`. Axios is configured with `withCredentials: true` and a base URL of `VITE_API_BASE_URL` or `/api/v1`; it sends the in-memory CSRF token in `X-CSRF-Token` for unsafe methods. Vite loads root environment configuration and proxies `/api` to the local API during development. The auth provider keeps identity and CSRF state in memory and never reads or persists the HTTP-only session cookie.

Frontend owns presentation and browser interaction; it must not own authorization, SQL, or lifecycle decisions. Public sites have an SSR renderer/template path, while the authenticated admin dashboard is client-rendered. Website management uses the authenticated `/api/v1/websites` endpoints; the server remains authoritative for validation, lifecycle state, authorization, and persistence. Hiding a button or route in the UI never grants or enforces authorization.

## 11. Authentication and security rules

The security architecture specifies HTTP-only cookies and opaque server-side sessions, with no auth tokens in `localStorage` or `sessionStorage`. Step 12 provides Argon2id password hashing (19 MiB, 2 iterations, parallelism 1), shared email/password validation, generic credential-failure results, active platform-admin verification, and an interactive one-time provisioning command. Passwords are limited to 12–128 Unicode code points and at most 512 UTF-8 bytes. Provisioning normalizes email, refuses an existing platform administrator or normalized email collision, and serializes the check/insert in a transaction using a PostgreSQL advisory transaction lock. It prints no password or hash. It performs no schema migrations. Initial-admin provisioning also requires an exact `--confirm-target HOST:PORT/DATABASE` argument and an explicit `DATABASE_TARGET_CLASS`; production provisioning additionally requires `--allow-production`. The CLI compares the confirmation to the parsed effective target before constructing a pool and displays only the host, port, and database name.

Administrator and customer authentication use separate route families with Argon2id password verification, opaque hashed server-side sessions, cookie issuance/clearing, active-account checks, exact-origin protections, and session-bound CSRF for unsafe browser requests. Session policy uses 12-hour absolute expiry, 30-minute idle expiry, and last-seen touches no more often than every 5 minutes. The login limiter permits 5 attempts per normalized account/source pair and 30 per source in a rolling 15-minute window; stale rows older than 24 hours are pruned during reservations. Password recovery and account suspension audit flows are implemented. Production deployment review, compromised-password screening, pepper policy, and deployment parameter tuning remain open. Every protected operation still needs server-side authorization, and every website-owned database operation must be scoped by `website_id`.

Website content, publication, and team operations record activity events. Customer team invitations and notifications use membership-scoped routes and private customer APIs. A migration file does not mean its schema is deployed. See [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) for remaining decisions and limitations.

## 12. Testing strategy

Current checks include API unit/service/route tests, web route and template tests, contract tests, media/service tests, migration runner tests with fake clients/static SQL checks, and an SSR verifier. Root commands include `test:migrations`, `test:contracts`, `test:web-routes`, and `test:templates`; API commands are listed in `apps/api/package.json`. PostgreSQL integration suites are target-gated and verify database behavior only when actually run against the configured isolated test target. A skipped test is not verification.

Future database-backed tests must use a disposable, isolated database with separate test credentials and explicit setup/teardown. Never target production or a shared development database. Record the exact checks run in each implementation report; fake-client tests do not establish real PostgreSQL behavior.

## 13. Current implementation status

| Area | Current status |
| --- | --- |
| API foundation | Express server, health/readiness, validation/error middleware, PostgreSQL pool/transaction helpers exist. |
| Frontend foundation | React/Vite app, route shell, client and SSR build paths exist. |
| PostgreSQL schema/migrations | The repository contains 66 sequential migration files, `0001`–`0066`. `0066_admin_support_unread_notifications.sql` is local and has not been applied to any database. Applied state is target-specific and must be checked with the explicit status command. |
| Authentication and accounts | Separate customer and platform-admin auth routes use Argon2id password hashing, opaque hashed server-side sessions, cookies, CSRF/origin protections, and database-backed login limiting. Customer registration, onboarding, activation, password recovery, and admin provisioning are implemented. |
| Customer plans and website access | Customer dashboard, website creation, owner/editor/viewer memberships, invitations, owner invitations, and owner-scoped website operations are implemented. Plan entitlements and limits are enforced server-side. |
| Subscription and billing | Services cover trials, canonical subscription periods, grace, renewals, scheduled cancellation/downgrade, pricing/configuration, plan-change requests, payment requests and administrator review, and idempotent cash-payment records. These do not include an external payment gateway. |
| Account suspension | Admin account suspension/restoration uses the owner user's activation state and audit history. Suspension blocks all members from that owner's customer resources without deactivating team-member user records. Restoration changes the account flag only. |
| Website administration and lifecycle | Admins can manage website settings, expiry, and administrative suspend/reactivate state. Website status/expiry remain separate from subscription/account lifecycle. Expiration does not delete website data. |
| Customer editing and publication | Customer owners/editors can access permitted drafts and media; Owner-only operations include website settings, team management, and publishing. Draft changes remain private. Publishing validates saved content and creates immutable versions. |
| Templates and products | Café contracts and renderers support versions 1, 2, and 3, generated design configurations, and website-scoped product/category drafts. Published products have listing/detail routes. Other business-specific template families are not represented as completed. |
| Support and notifications | Customer/admin support conversations, in-app notifications, delivery records, and email-delivery administration are implemented. The `support_customer_message` notification constraint and unread uniqueness require migration 0066; that migration is currently unapplied. Actual SMTP delivery depends on deployment configuration. |
| Analytics and reviews | Website analytics, public engagement, customer review libraries/selections, and platform analytics exist with entitlement/owner checks. These are application features, not a claim of production analytics operations or retention policy. |
| Public website resolver | `/site/:slug` renders only the current immutable snapshot. Public eligibility checks account/subscription/trial lifecycle, website administrative status, website expiry, and publication state. Suspended/expired response pages are distinct branded 503 responses; missing/unpublished sites return 404. |
| Media storage | API upload/list/read/delete uses UUID storage keys and local filesystem storage. JPEG/PNG uploads are limited to 5 MiB, 6000 pixels per side, and 25 megapixels. Production object storage, malware scanning, and durable retention/backup operations are not configured. |

### Template system status and boundaries

The versioned contracts in `packages/contracts/src/cafeTemplate.ts` and renderer registry preserve café template versions 1, 2, and 3. Later versions support visual design settings, ordered sections/pages, navigation, relational product/category drafts, and published product routes. Existing snapshots use their registered contract and renderer; reading them does not silently rewrite their content. Image fields accept validated HTTP(S), bundled `/assets/...`, or UUID `/media/:id` references; API writes verify media ownership. Uploads remain JPEG/PNG and use the limits described above.

The authenticated editor is available at `/admin/websites/:websiteId/editor`. It reads and updates content through `GET`/`PUT /api/v1/websites/:websiteId/content`; the update includes `expectedRevision`, content, and expiry and commits website/draft changes plus an actor activity event in one transaction. A stale revision returns `409 WEBSITE_REVISION_CONFLICT`. Draft saves do not publish content.

Database-backed test commands are defined separately and must be run against the isolated test database before claiming PostgreSQL integration behavior is verified. Fake-backed tests do not replace that verification.

Media management uses `GET`/`POST /api/v1/websites/:websiteId/media`, authenticated `GET /api/v1/websites/:websiteId/media/:assetId`, and `DELETE` for unused media. Raw JPEG/PNG uploads are limited to 5 MiB, 6000 pixels per side, and 25 megapixels total. MIME labels and filenames are not trusted for detected type. Media bytes are kept outside PostgreSQL, while metadata is stored in the existing table. Storage keys are generated `<uuid>.jpg|png` names, and both providers reject any other key.

`MEDIA_STORAGE_DRIVER` selects the provider. Every media consumer (website media, review photos, template-default and Home page media, and payment receipts) goes through the same `MediaStorage` interface, created by `apps/api/src/media/configuredMediaStorage.ts`. There are three namespaces:

| Namespace | `local` driver | `s3` driver |
| --- | --- | --- |
| Website and customer media | `MEDIA_STORAGE_DIR/` | `<S3_KEY_PREFIX>media/` |
| Template-default and Home page media | `MEDIA_STORAGE_DIR/template-defaults/` | `<S3_KEY_PREFIX>template-defaults/` |
| Payment receipts | `MEDIA_STORAGE_DIR/payment-receipts/` | `<S3_KEY_PREFIX>payment-receipts/` |

- **local** (default): `MEDIA_STORAGE_DIR` defaults to `<repository-root>/var/media`; relative values resolve from the repository root. Files are created exclusively. Keep the directory private and persistent, and do not use it on a host whose filesystem is reset on redeploy.
- **s3**: any S3-compatible provider (custom `S3_ENDPOINT`, optional `S3_FORCE_PATH_STYLE`). The bucket must stay private. The API reads objects server-side and serves them through the existing routes, so authorization, lifecycle checks, size limits, and response headers (`no-store`, `nosniff`, `inline`) are unchanged, and no public or redirect URLs are issued. A missing object is reported to callers exactly like a missing local file, so it still returns 404. Keys are random UUIDs, so writes do not send conditional (`If-None-Match`) requests, which some providers do not support.

Moving existing local media to a bucket: set `MEDIA_STORAGE_DRIVER=s3` and the `S3_*` values, run `npm run media:copy-to-s3 --workspace=@habesha/api -- --dry-run` to list what would be copied, then run it again without `--dry-run`. `--source <dir>` reads another local media root. The script uploads only generated media files, skips objects that already exist (so it can be re-run safely), and does not read or change the database. Production still needs backups, monitoring, and a cleanup/reconciliation plan for the bucket.

The bundled default cafe hero at `apps/web/public/assets/ethiopian-coffee-ceremony.webp` is a local WebP copy of [Zeynep S.'s Ethiopian coffee ceremony photograph on Unsplash](https://unsplash.com/photos/black-ceramic-teapot-on-brown-woven-table-WcWvmyG73yU). The photo page identifies the scene as a coffee ceremony from Ethiopia and marks it free to use under the [Unsplash License](https://unsplash.com/license), which allows free commercial and non-commercial use. The local copy is 1039 × 1500 pixels and approximately 160 KiB (converted to WebP, quality 84); it is served from the application and creates no remote image dependency at runtime. The alt text describes the coffee being poured. The renderer keeps its illustrated fallback for a missing URL or image load failure.

The web template registry in `apps/web/src/templates/registry.ts` resolves exact `(templateId, templateVersion)` pairs for café v1, v2, and v3. Unknown templates or unsupported versions fail closed. The React renderer consumes validated content only; it does not access PostgreSQL. Existing snapshots retain their registered rendering path; customer saves update drafts, and publication creates immutable versions. In custom development SSR documents, `main.tsx` imports the React plugin preamble before modules transformed for Fast Refresh; this is needed because Express renders the document without Vite's HTML transform. Its global and café stylesheet imports are injected by Vite's CSS module runtime. Production SSR emits CSS and JavaScript URLs from the client manifest.

Publication status is available at `GET /api/v1/websites/:websiteId/publication`; it returns the validated snapshot for the current published version (or `null` before first publication), allowing authorized editors to compare public content with the draft. `POST /api/v1/websites/:websiteId/publish` is available to authorized administrators and customer Owners under their respective server-side policies, with origin/CSRF protections for browser mutations and a current `expectedRevision`. Publishing validates the saved template content and referenced uploaded assets, inserts a new immutable version, advances the current pointer, and records the actor transactionally. Re-publication creates a new version linked to the previous live version; failures leave the old version current.

The editor preview controls use fixed viewport widths of 1440px (desktop), 768px (tablet), and 390px (mobile). A horizontally scrollable preview pane contains wider viewports without widening the editor page. The iframe is sandboxed without script permission; the registered React renderer is mounted into it and draft media URLs use the authenticated website media route. Preview device and section navigation changes do not save or publish.

Public SSR resolves only the current `website_versions.content_snapshot`, applies suspension and expiry before rendering, validates the registered template, and never reads draft content. Uploaded public media is served only when an active, unexpired site's current immutable published snapshot references it; the admin editor reads media through an authenticated, website-scoped route. The renderer keeps its bundled/illustrated hero fallback when no uploaded image is selected or an image fails to load. Media bytes come from the configured provider (`MEDIA_STORAGE_DRIVER`); production needs a durable private store (such as the `s3` driver), backups, monitoring, and an explicit retention/cleanup plan.

## 14. Development workflow for Codex and contributors

1. Read the relevant approved architecture document, including `SECURITY_ARCHITECTURE.md`.
2. Inspect the current source and configuration rather than assuming the plan exists in code.
3. Identify the exact roadmap step and its allowed scope.
4. Explain the proposed change before implementation.
5. Work only within that scope; avoid unrelated refactoring.
6. Run relevant tests/checks and report exactly what ran.
7. Report exact files changed and verification results.
8. Request human review before marking a roadmap step complete.

Architecture approval does not authorize automatic implementation of every future feature. The security architecture is approved, while its open decisions remain open and many specified controls have not yet been implemented.

## 15. Troubleshooting

- **Missing/invalid environment values:** compare with `.env.example`; API validates `NODE_ENV`, `PORT`, `SHUTDOWN_GRACE_PERIOD_MS`, `CORS_ORIGIN`, and optional PostgreSQL URL/classification at startup/use. Do not paste secrets into logs or issues.
- **API startup failure:** check the API terminal output and validated configuration. `DATABASE_URL` is optional for liveness; readiness returns unavailable when PostgreSQL is not configured/reachable.
- **Frontend/API connection issue:** confirm the Vite origin matches server `CORS_ORIGIN`, inspect `VITE_API_BASE_URL`, and check both processes are running. Default API client base path is `/api/v1`.
- **PostgreSQL connection failure:** verify the intended local service and effective URL independently. Do not change or stop an existing cluster as a troubleshooting shortcut.
- **Migration target confirmation failure:** compare the confirmation string with effective `HOST:PORT/DATABASE`; review parser restrictions and migration README. Do not bypass confirmation.
- **TypeScript/build failure:** run the relevant workspace typecheck/build and use the first reported file/error to locate the issue; contracts are built by API/web lifecycle scripts.
- **SSR build/asset manifest issue:** verify both web client and SSR outputs are built; `verify:ssr` rebuilds SSR then runs `apps/web/scripts/verify-ssr.mjs`. The client build produces the Vite manifest used by production integration.
- **Port conflict:** inspect which local process owns the configured port and stop only a process you own. API defaults to `3001`; Vite selects/reports its dev port.

## 16. Documentation index and maintenance

### Customer authentication foundation

Customer auth endpoints are separate from administrator auth: `/api/v1/customer/register`, `/login`, `/logout`, and `/me`. Registration uses the shared session infrastructure and database-backed login limiter; current plan assignment behavior includes the later `legacy_free` unpaid-draft plan rather than only migration 0013's original Free seed. Customers save onboarding progress and create sites through authenticated endpoints. Website/draft/Owner membership/activity/idempotency/onboarding completion are transactionally connected. Website routes enforce `website_memberships` server-side; dashboards show membership roles and owner-scoped usage. Migration 0020 introduced team invitations and private notifications; later migrations extend notification types and delivery. Migration 0066 is a local file only and remains unapplied to every database. No local or production database is implicitly selected by the application.

- [TECHNICAL_BLUEPRINT.md](TECHNICAL_BLUEPRINT.md): approved product scope and high-level technical decisions.
- [DATABASE_DESIGN.md](DATABASE_DESIGN.md): approved database/domain design.
- [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md): approved code organization and boundaries.
- [API_ARCHITECTURE.md](API_ARCHITECTURE.md): approved API design and response conventions.
- [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md): approved security architecture, open decisions, and rules. Approval does not itself implement controls or authorize every future security feature.
- [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md): contributor/Codex handbook (implementation guidance, not a replacement architecture).
- [README.md](README.md): concise repository entry point.
- `database/migrations/README.md`, `database/scripts/README.md`, and `packages/contracts/README.md`: focused operational/contract guidance.

Changes to approved architecture documents require review; do not silently alter them to fit an implementation. If current source conflicts with a decision, document the conflict and resolve it through review.
