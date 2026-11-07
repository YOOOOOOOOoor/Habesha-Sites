# Habesha Sites Development Guide

This handbook describes the repository as it exists today. Habesha Sites is under development; the approved product and architecture describe a target MVP, not a claim that those features already work.

## 1. Project overview

Habesha Sites is intended to be a managed website platform for Ethiopian businesses. A platform operator is expected to create and manage business sites, initially using a structured cafe/restaurant template, then preview and publish them at `/site/:slug`. The system is a modular monolith: one React/Vite web app, one Express API process, shared contracts, and PostgreSQL.

The web workspace contains the client-rendered admin shell foundation and public React renderer. The API owns HTTP handling, business rules, and data access. Shared contracts hold cross-workspace validation/types. SQL migrations and their explicit runner live in `database/`. At present the repository has frontend/API foundations, public SSR scaffolding, health/readiness endpoints, transaction and error-handling helpers, contracts, and an initial nine-table schema. Authentication, authorization, and the core website-management workflow remain unimplemented.

## 2. Technology stack

Installed workspace dependencies include Node.js/TypeScript, Express 5, PostgreSQL client `pg`, `pg-connection-string`, dotenv, Helmet and CORS on the API; React 19, React DOM, Vite 8, React Router 8, Tailwind CSS 4, Axios, Sonner, and Lucide React on the web; and Zod 4 for shared contracts. TypeScript, tsx, Vite, and the React Vite plugin support development/build tasks. npm workspaces coordinate packages.

PostgreSQL is the persistence target and SQL migration set, not an automatically started bundled service. No object-storage provider, authentication provider, ORM, or deployment provider is selected/implemented. Cloudinary and Vercel mentioned in architecture are candidates only. shadcn/ui appears in the blueprint; its presence in `components.json` does not mean a complete component library or product feature exists.

## 3. Repository and workspace structure

- `apps/web`: React application, Vite client and SSR entry points, public template/rendering code, API client, and SSR verification script.
- `apps/api`: Express server, configuration, routes, middleware, database helpers, and public delivery/SSR integration.
- `packages/contracts`: framework-independent shared Zod schemas and inferred types.
- `database/migrations`: ordered SQL files (`0001`–`0008` currently; nine tables are created across these migrations) and migration safety notes.
- `database/scripts`: explicit migration CLI/runner and fake-client migration tests.
- `docs`: supporting-documentation area. Current subdirectories are `docs/api` and `docs/development` (no files are currently present there).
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
| `PUBLIC_SITE_ORIGIN` | Present in the example for public web configuration. | No current application use was found; setting it has no established effect. |
| `NODE_ENV` | API mode; optional, accepts `development`, `test`, or `production`. | Server-only; defaults to `development`. |
| `PORT` | API HTTP port. | Server-only; defaults to `3001`. |
| `SHUTDOWN_GRACE_PERIOD_MS` | API graceful-shutdown timeout. | Server-only; defaults to `10000`. |
| `CORS_ORIGIN` | One exact allowed HTTP(S) origin for API CORS; paths, wildcard values, and multiple origins are invalid. | Server-only; development defaults to `http://localhost:5173`; tests must set an explicit test origin; production requires an explicit valid value and fails startup if it is missing or invalid. |
| `DATABASE_URL` | PostgreSQL connection URL for API DB operations; optional for liveness. | Server-only secret; blank/unset means no configured DB. Keep credentials in `.env` or a deployment secret manager. |
| `DATABASE_TARGET_CLASS` | Explicit migration operator classification: `development`, `test`, or `production`. Required for migration writes, not ordinary API startup. | Server-only; no safe default. This declaration does not independently prove database identity. |
| `SESSION_SECRET` | Placeholder in `.env.example`. | No current source use was found; no authentication/session flow is implemented. Do not assume setting it enables sessions. |

Development, test, and production need separate databases and credentials. Never reuse a production or shared database for tests. API tests set `NODE_ENV=test` and `CORS_ORIGIN=http://localhost:4173` in the test runner setup; standalone test runs must provide both explicitly. Production deployments must set `NODE_ENV=production` and a narrow `CORS_ORIGIN` matching the deployed browser origin; there is no production wildcard or localhost fallback. The migration target class is independent from `NODE_ENV`; inspect the effective target separately before writes.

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
| `npm run test:integration:api` | Builds web client/SSR and API, then runs API Node tests. Despite the script name, current tests do not establish real PostgreSQL integration. |
| `npm run test:migrations` | Fake-client/unit and static migration checks; does not connect to PostgreSQL. |
| `npm run typecheck:migrations` | Typecheck migration tooling without emitting output. |
| `npm run db:migrate:status -- --confirm-target HOST:PORT/DATABASE` | Inspect migration status; requires an intentional target and confirmation. Can connect to DB; follow database safety section. |
| `npm run db:migrate -- --confirm-target HOST:PORT/DATABASE` | Apply migrations after explicit classification/confirmation; database write. Read safety section first. |

No root test command, combined frontend/API command, or frontend unit-test script is currently defined. API `test:integration` includes fake-dependency and local HTTP/SSR checks; its name does not mean it uses PostgreSQL.

## 8. Database setup and migration safety

PostgreSQL is the planned source of truth. The approved schema design has nine tables; current migrations `0001` through `0008` create them. SQL lives under `database/migrations`; the explicit CLI and runner live under `database/scripts`. Migration status and application commands are documented in [database/migrations/README.md](database/migrations/README.md).

Status requires `--confirm-target HOST:PORT/DATABASE` matching the parsed effective target. Applying also requires `DATABASE_TARGET_CLASS=development|test|production`; production additionally requires `--allow-production`. The CLI validates these controls before constructing a connection pool. The class is an operator declaration, not independent identity verification. The runner stores SHA-256 checksums and refuses changed/missing applied files, applies each migration transactionally under an advisory lock, and rejects out-of-order history. API startup never applies migrations.

**Safety rules:**

- Never migrate an unknown database. Verify effective host, port, database name, and user independently before writes.
- Never use production or a shared database for ordinary tests.
- Production migration requires deliberate authorization and the explicit production flag, plus the documented backup/restore review.
- Do not stop, delete, or alter an existing PostgreSQL service or isolated cluster without explicit authorization.
- Do not run a migration command just to see whether PostgreSQL is available. Status itself may connect.

This documentation task did not connect to PostgreSQL, inspect database state, or apply migrations.

## 9. API development conventions

Express owns business rules and data access. Routes/controllers map HTTP requests and responses; services own business rules and transaction orchestration; repositories own SQL. Shared Zod contracts validate boundaries; parameterized SQL is required. JSON API routes use `/api/v1`; public HTML uses `/site/:slug`.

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

The web workspace uses React, Vite, TypeScript, and React Router. Shared Zod contracts are imported from `packages/contracts`. Axios is configured with `withCredentials: true` and a base URL of `VITE_API_BASE_URL` or `/api/v1`. Vite loads root environment configuration.

Frontend owns presentation and browser interaction; it must not own authorization, SQL, or lifecycle decisions. Public sites have an SSR renderer/template path, while the admin shell is client-rendered. Existing admin route/UI scaffolding is not a functional authenticated dashboard. Hiding a button or route in the UI never grants or enforces authorization.

## 11. Authentication and security rules

The approved security architecture specifies future authentication using HTTP-only cookies and opaque server-side sessions, with no auth tokens in `localStorage` or `sessionStorage`. Approval does not mean these controls are implemented: authentication is absent, and open security decisions remain documented. Every protected operation needs server-side authorization, and every website-owned database operation must be scoped by `website_id`. Validate inputs using shared contracts and use parameterized SQL. Never expose credentials or internal errors; keep drafts private and treat uploads as untrusted input.

Authentication, authorization, CSRF defenses, rate limits, upload validation/storage, and production security operations are not implemented merely because they are documented or a dependency/schema object exists. Finalize cookie, CSRF, and CORS/origin policies before enabling cookie-authenticated mutations. See [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) for open decisions.

## 12. Testing strategy

Current checks include API unit/helper tests, API tests using fake dependencies and local HTTP/SSR paths, migration runner tests with an in-memory fake client/static SQL checks, and an SSR verifier. The web package has typecheck/build/SSR checks but no separate frontend unit-test script. There is no real PostgreSQL security/integration suite. Current API tests do not establish real PostgreSQL integration.

Future database-backed tests must use a disposable, isolated database with separate test credentials and explicit setup/teardown. Never target production or a shared development database. No tests or checks were run for this documentation task.

## 13. Current implementation status

| Area | Current status |
| --- | --- |
| API foundation | Express server, health/readiness, validation/error middleware, PostgreSQL pool/transaction helpers exist. |
| Frontend foundation | React/Vite app, route shell, client and SSR build paths exist. |
| PostgreSQL schema/migrations | Eight ordered migration files create the approved nine-table foundation; explicit runner exists. |
| Authentication | Not implemented. |
| Authorization | Not implemented. |
| Admin dashboard | UI foundation only; not an authenticated functional dashboard. |
| Website management | Not implemented as an end-to-end product flow. |
| Restaurant/cafe template | Public template/rendering foundation and validated SSR fixture exist; full managed site workflow is absent. |
| Content editing | Not implemented. |
| Draft and preview | Not implemented as an authenticated product flow. |
| Publishing | Not implemented as a product workflow; schema/public lifecycle scaffolding is not full publishing. |
| Public DB-backed resolver | Not implemented; current public SSR path uses validated fixture/provisional lifecycle behavior. |
| Media uploads | Not implemented; no upload provider or upload flow. |
| Lifecycle management | Schema and provisional mapping exist; complete application authorization/enforcement is not implemented. |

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

- [TECHNICAL_BLUEPRINT.md](TECHNICAL_BLUEPRINT.md): approved product scope and high-level technical decisions.
- [DATABASE_DESIGN.md](DATABASE_DESIGN.md): approved database/domain design.
- [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md): approved code organization and boundaries.
- [API_ARCHITECTURE.md](API_ARCHITECTURE.md): approved API design and response conventions.
- [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md): approved security architecture, open decisions, and rules. Approval does not itself implement controls or authorize every future security feature.
- [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md): contributor/Codex handbook (implementation guidance, not a replacement architecture).
- [README.md](README.md): concise repository entry point.
- `database/migrations/README.md`, `database/scripts/README.md`, and `packages/contracts/README.md`: focused operational/contract guidance.

Changes to approved architecture documents require review; do not silently alter them to fit an implementation. If current source conflicts with a decision, document the conflict and resolve it through review.
