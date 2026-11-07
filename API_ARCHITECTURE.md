# Habesha Sites — API Architecture

**Status:** Phase 1, Step 4 proposal for human review
**Basis:** Approved `TECHNICAL_BLUEPRINT.md`, `DATABASE_DESIGN.md`, and `PROJECT_STRUCTURE.md`
**Scope:** Documents the API implementation inspected in this workspace and proposes conventions for future API features. It does not authorize or describe unimplemented functionality as complete.

## 1. Purpose and scope

The API is the trusted application boundary for Habesha Sites. In the intended product it will authenticate platform operators, manage websites and their structured content, publish immutable versions, authorize media operations, and deliver published website data to the public renderer. PostgreSQL is the source of truth; the React renderer must receive validated data from Express and must not access the database.

The current implementation is a foundation, not the complete MVP. It provides process startup/shutdown, JSON response contracts and validation utilities, liveness/readiness checks, PostgreSQL pool/transaction utilities, centralized error handling, and an Express-hosted public SSR integration seam. It does not yet provide authentication, admin website APIs, database repositories, uploads, or a configured database-backed public-site resolver.

## 2. Architectural style and workspace boundaries

Habesha Sites is organized as an npm-workspaces monorepo and follows a modular-monolith direction: a React/Vite web workspace, an Express API process, a shared contracts package, and explicit SQL migrations. The API is not split into independently deployed services. Hosting is not selected.

The frontend uses React, TypeScript, Vite, and React Router. The admin shell is client-rendered. Public pages use Vite client and SSR builds; Express is their HTTP entry point. The API serves production fingerprinted client assets and loads the SSR bundle. In development it mounts Vite in middleware mode.

The API uses Node.js, TypeScript, Express, and PostgreSQL through `pg`. `packages/contracts` supplies Zod schemas and inferred API types shared by browser and server. Database migrations are invoked separately through explicit root scripts. API startup does not run migrations.

Production host, database provider/region, public origin, and final deployment packaging remain open decisions. Publishing is intended to update database state without rebuilding or redeploying the platform. Public HTML currently has no shared response cache; fingerprinted assets use immutable caching.

## 3. API conventions

### Implemented conventions

- Admin/system JSON routes are mounted below `/api/v1`.
- Public rendered pages use `/site/:slug`, outside the JSON API namespace.
- Current API operations use HTTP `GET`; the API foundation accepts JSON bodies through Express JSON middleware, with a 1 MB limit.
- Successful JSON responses use the shared success contract. Failures use the shared flat error contract described in Section 6.
- Website slugs are lowercase ASCII letters/digits separated by single hyphens, up to 63 characters, as enforced by the current Zod schema.
- The Axios client uses JSON headers, `withCredentials: true`, and `VITE_API_BASE_URL` with `/api/v1` as its fallback.
- Its response interceptor preserves cancellation errors and normalizes API/network failures into a frontend `ApiError`, using the shared error schema when the server response matches it. It does not implement authentication.

### Proposed conventions for future endpoints

- Use plural, resource-oriented paths and HTTP methods to express CRUD operations. Use explicit action routes only for operations such as publishing when a method on a resource is unclear.
- Keep admin JSON routes under `/api/v1`; keep public HTML delivery at `/site/:slug`.
- Use JSON request bodies and `application/json` responses for JSON endpoints. Public website routes return `text/html`; static assets retain their asset content types.
- Put resource identity in path parameters and collection controls in query parameters. Validate path, query, and body data before business logic.
- Use ISO 8601 UTC timestamps in API data. Do not trust client-supplied actor, role, owner, or authorization values.
- Proposed status conventions include `200` for successful reads/updates, `201` for creation, `204` for successful no-content operations, `400` for malformed/invalid input, `401` for unauthenticated requests, `403` for authenticated but unauthorized requests, `404` where a resource is missing or must not be discoverable, `409` for revision/uniqueness conflicts, `413` for oversized bodies, `429` for rate limits, and `5xx` for unexpected or unavailable service conditions. Exact public-site lifecycle statuses remain open as noted in Section 12.

These proposed conventions are not a route contract for features that have not yet been designed.

## 4. Request lifecycle

The application factory in `apps/api/src/app.ts` currently installs middleware in this order:

1. Attach a random request ID and `X-Request-Id` response header.
2. Apply Helmet security headers and configured CORS with credentials enabled.
3. Parse JSON request bodies, limited to 1 MB.
4. Mount `/api/v1` routes.
5. Serve production assets under `/assets` when an asset directory is configured.
6. Mount Vite middleware in development when supplied.
7. Mount the public `/site/:slug` router.
8. Return the JSON not-found response and then handle errors centrally.

The implemented health routes respond directly. The public route validates the slug, asks the injected `PublicWebsiteService` to resolve it, decides the current provisional lifecycle response, validates returned published data, and passes it to the injected renderer. There are no API controllers or SQL repositories in the current implementation.

The general path for future website-management operations is an architectural target:

```text
HTTP request
  → Express middleware and route
  → authentication / platform-admin authorization
  → request validation
  → controller (HTTP mapping)
  → service (business rules and transaction orchestration)
  → repository (parameterized SQL)
  → PostgreSQL
  → response or centralized error handler
```

Do not imply that the controller, authorization, service, or repository layers are already implemented for admin operations.

## 5. Layer responsibilities

| Layer | Responsibility | Current state |
| --- | --- | --- |
| Routes | Declare paths/methods, compose middleware, and delegate work. | Health router and public website router exist. |
| Middleware | Attach request IDs, parse/validate requests, handle not-found and errors, and later resolve sessions/authorization. | Request ID, request validation, not-found, and error middleware exist. Session and authorization middleware do not. |
| Controllers | Map validated HTTP inputs and domain results to HTTP responses; do not contain SQL. | No separate controllers yet; current handlers are in route modules. |
| Services | Apply product rules and coordinate repositories/transactions without Express response objects. | Public resolver and renderer interfaces exist; the default resolver is deliberately unavailable. No website-management services exist. |
| Repositories | Own parameterized SQL, row mapping, and website-scoped reads/writes. | No application repositories exist. |
| Database utilities | Own the lazy pool, checked-out transaction client, and transaction lifecycle. | Pool and `withTransaction` helpers exist; website repositories do not yet use them. |
| Shared contracts | Define Zod schemas, inferred DTO types, and success/error response helpers shared across browser/server boundaries. | `packages/contracts` contains response, pagination, and public-site schemas/types. |

Future rules: SQL belongs in focused repositories, business/lifecycle decisions in services, HTTP mapping in routes/controllers, and boundary parsing in validation middleware. A transaction-owning service must pass the supplied executor to each participating repository. Do not put SQL in route handlers or browser code.

## 6. Response format and status behavior

The **canonical API response format** is the implemented **flat** response envelope. This decision is based on the actual shared Zod contracts in `packages/contracts` and their use in the backend response helpers and middleware.

Success:

```json
{ "success": true, "data": { "status": "ok" }, "message": "optional" }
```

Failure:

```json
{
  "success": false,
  "message": "Check the submitted fields.",
  "code": "VALIDATION_FAILED",
  "details": [
    { "source": "params", "path": ["slug"], "code": "invalid_format", "message": "Invalid string." }
  ],
  "requestId": "optional request identifier"
}
```

`details` and `requestId` are optional. The request ID is also returned in `X-Request-Id`. The current validation error is `400`; invalid JSON is `400`; oversized JSON is `413`; unknown API routes return `404`; safe database availability errors return `503`; unique violations map to `409`; and unexpected errors return `500`. Other PostgreSQL constraint/data errors remain generic `500` responses by default. Application errors can carry an explicit safe status/code/message.

Public HTML outcomes are not JSON in every case. Published pages return HTML. Suspended/expired pages and public render/source failures return branded HTML. Missing/unpublished public records currently return a JSON error envelope. The current public status mapping is provisional (Section 12).

`PROJECT_STRUCTURE.md` contains an outdated nested error example (`{ "error": { ... }, "requestId": ... }`). Reconcile that example with this canonical flat format during **Phase 1 Step 6**. Do not change the implemented envelope to match the outdated example.

## 7. Validation and shared contracts

`packages/contracts` uses Zod. TypeScript types are inferred from schemas where applicable. Current contracts include:

- `ApiSuccessResponseSchema` and `ApiErrorResponseSchema` plus helper constructors.
- `ApiValidationDetailSchema` with source (`body`, `params`, or `query`), path, code, and message.
- `WebsiteSlugSchema` and `PublicWebsiteSlugParamsSchema`.
- `PublicWebsiteDataSchema`, currently a small SSR integration shape: slug, business name, description, and SEO title/description/optional canonical and Open Graph image URLs.
- `PaginationQuerySchema`, with an optional cursor and a coerced integer limit defaulting to 20 and capped at 100.

`validateRequest` calls `safeParseAsync` for configured body/params/query schemas, returns safe field details on failure, and places parsed values in `response.locals.validated`. The public route currently applies it to slug parameters. The middleware is exercised for all three sources by the public integration test harness; no production collection endpoint currently uses the pagination schema.

The public route also calls `parsePublicWebsiteData` after the service resolves a published result. That validates the service payload and checks that the payload slug matches the requested slug before rendering. The renderer therefore receives typed, validated public data. The server remains authoritative; browser validation is a usability aid, not authorization.

The current public data contract is not yet the full cafe/menu/gallery schema required by the blueprint. Extend it during template/API design before implementing website editing or production data resolution.

## 8. Error handling, request IDs, and diagnostics

`ApiError` carries an HTTP status, stable code, safe message, and optional internal cause. Express 5 async route/middleware failures flow to the centralized handler. The handler preserves known application errors, maps recognized database/network failures, handles invalid JSON and oversized bodies, and emits generic responses for unknown failures.

PostgreSQL mapping is conservative:

- A verified `pg` `DatabaseError` with SQLSTATE class `08` or selected availability SQLSTATEs maps to `503 DATABASE_UNAVAILABLE`.
- `23505` maps to `409 RESOURCE_CONFLICT`.
- `22P02` maps to `400 INVALID_INPUT` only when a caller explicitly identifies the error as client input; otherwise it is `500`.
- Other constraint/data errors and unknown SQLSTATEs are generic `500` errors.
- Recognized native socket errors map to `503` only when they have the expected Node system-error fields.

Mapped database and unexpected errors do not expose raw database messages, query text/values, connection strings, credentials, constraint/table names, stack traces, or internal causes. Diagnostic logging is an allowlist containing request ID, status, public error code, category, and verified SQLSTATE when available. The logger call is guarded so a logger failure does not prevent the response. Public-site errors use generic HTML pages with `noindex` rather than exposing renderer/source internals. A developer-created `ApiError` message is returned as written, so callers must supply a public-safe message and must not wrap internal details into it.

## 9. Database access and transactions

The API pool manager is a lazy, per-process singleton. `getApiDatabasePool()` creates the `pg.Pool` object only when first requested; creating the pool does not itself open a connection. Missing `DATABASE_URL` produces a safe availability error when a DB-dependent operation requests the pool. Current pool settings include maximum 10 clients, 30-second idle timeout, and 5-second connection/query timeouts. An idle pool error logs a fixed safe message.

The readiness route obtains a client, executes `SELECT 1`, and releases the client exactly once. Successful clients return normally; a failed query releases with an error so `pg-pool` discards that uncertain client. Acquisition/query failures produce safe `503` responses. Liveness does not request the pool.

`withTransaction` checks out one client and manages `BEGIN`, callback, `COMMIT` or `ROLLBACK`, and one release attempt. Its public executor exposes only a Promise-based parameterized `query(sql, values?)` method. It tracks and drains executor-started queries before completion; it cannot detect work scheduled to begin after the callback returns.

Transaction composition rules:

- Await every query and all asynchronous work in the transaction callback.
- Participating repositories must use the supplied executor for every query and must not acquire a separate pool connection for that operation.
- Nested transactions and independent global-pool access are unsupported conventions. The executor narrows capabilities but does not prevent code from importing the global pool.
- Do not schedule detached transaction work.
- If the callback and tracked executor queries fail, the callback error is primary and tracked query errors are retained as secondary errors. If only queries fail, the earliest-started failing query is primary.
- A failed rollback is represented by a transaction rollback error and the affected client is discarded. A failure after successful `COMMIT` while releasing is represented as `TRANSACTION_COMMITTED_CLEANUP_FAILED`; clients must not automatically retry that operation.
- A `COMMIT` failure is surfaced and the client is discarded; the operation is never automatically retried.

Services should own multi-record transaction boundaries (for example future publishing). Repositories should accept the executor when they participate. The migration CLI uses its own explicit process/pool lifecycle; it is not part of API startup or the API pool.

## 10. Authentication and authorization integration — planned, not implemented

Authentication and authorization are **not implemented**. There are no login/session routes, password verification, session middleware, administrator checks, or protected admin API operations in this workspace. The web route named `/admin` is a placeholder, not an authenticated dashboard.

Approved future requirements are:

- One platform administrator account initially; authentication remains server-side and authorization checks run on every protected request.
- Secure, HttpOnly cookie containing an opaque session secret; persist only a cryptographic hash server-side, with expiry and revocation. Do not store tokens in browser storage.
- Rate-limit login, return generic login failures, and configure CSRF/CORS/cookie policy for the actual deployment topology.
- Distinguish platform-admin capabilities from future website memberships/ownership. Do not fabricate an owner membership for the platform administrator.
- Scope every website-owned record and operation to its `website_id`; a public slug is a route key, never an authorization credential.
- Website membership/client/editor permissions and ownership transfer are future work, not MVP authorization behavior.

Do not describe any route as protected until server-side middleware and route tests establish that behavior.

## 11. Endpoint organization

### Current routes

| Method and path | Actual behavior | Database access |
| --- | --- | --- |
| `GET /api/v1/health` | Returns `200` with `{ success: true, data: { status: "ok" } }`; checks only that the process responds. | None. |
| `GET /api/v1/health/ready` | Runs `SELECT 1`; returns `200` with `{ success: true, data: { status: "ready" } }`, or a safe `503 DATABASE_UNAVAILABLE`. | Yes, through the lazy API pool. |
| `GET /site/:slug` | Validates slug, resolves an injected public-site service, validates published data, then renders HTML; lifecycle cases are described in Section 12. | The route has no database-backed resolver configured by default. |
| `GET /assets/*` (production asset path) | Serves client build assets with immutable, one-year cache headers. | None. |

All other `/api/v1` requests return the JSON `404 NOT_FOUND` envelope. There is no JSON public website data endpoint in the current route table.

### Proposed future route areas

These areas are organization guidance only; route inventory and contracts belong in later API design and implementation steps.

| Resource area | Possible responsibilities |
| --- | --- |
| Authentication/session | Establish, inspect, and revoke the administrator session. |
| Websites | Create/list/read/update website identity and administrative lifecycle. |
| Draft/content | Read and update structured draft content using revision checks. |
| Preview | Serve an access-controlled draft preview; never expose it at the public slug. |
| Publishing/versions | Validate and publish an immutable snapshot; inspect version history. |
| Media | Authorize uploads, register provider-neutral metadata, and associate assets with one website. |
| Lifecycle | Suspend/reactivate sites and manage expiry under explicit authorization. |
| Ownership | Future membership/transfer workflow; not MVP functionality. |
| Activity | Read significant administrative events. |

Avoid inventing contracts, role matrices, or permanent deletion operations until their requirements are approved.

## 12. Public website rendering

Express is the public HTTP entry point. `createApp` accepts a `PublicWebsiteService` and `PublicWebsiteRenderer`. The default service deliberately throws `PUBLIC_WEBSITE_SOURCE_UNAVAILABLE`; `server.ts` currently does not inject a database-backed service. Consequently, a normal `/site/:slug` request cannot yet resolve a real published website and receives the safe temporary-unavailable HTML response. Tests inject a fake resolver and renderer to exercise the route.

When the service returns `published`, Express validates the content against `PublicWebsiteDataSchema` and the requested slug, then calls the React renderer. React renders ordinary, non-streaming SSR using `renderToString`, a `StaticRouter`, and the existing code-based public page. React 19 metadata (`title`, `meta`, `link`) is extracted into the document head. Data is serialized into the root element for client hydration. The current template is a placeholder that renders business name, description, and SEO metadata; it is not the finished cafe template.

In development, Express creates Vite with middleware mode and loads `src/entry-server.tsx` for SSR; Vite middleware also serves the client and HMR client. In production, the API reads the Vite client manifest and SSR bundle, validates referenced asset paths/files, imports the SSR renderer, and serves files from the client `assets` directory under `/assets`. The client bundle and SSR bundle must both be built before production API startup. No per-site rebuild is needed when a future publish operation changes PostgreSQL content.

Current route mapping is explicitly **provisional**:

| Resolution | Current implementation | Notes |
| --- | --- | --- |
| Invalid slug | `400` JSON validation error | Rejected before service lookup. |
| Missing site | `404` JSON `WEBSITE_NOT_FOUND` | Renderer is not called. |
| Unpublished site | `404` JSON `WEBSITE_UNPUBLISHED` | Renderer is not called. |
| Administratively suspended | `503` branded HTML, `noindex` | Renderer is not called. |
| Expired | `503` branded HTML, `noindex` | Renderer is not called. |
| Published | `200 text/html` | Renderer receives validated content. |
| Data source unavailable | `503` branded generic HTML | Default service behavior. |
| Renderer/unexpected public error | `500` generic branded HTML | Internal detail is not shown. |

The blueprint and database design leave exact status behavior for missing, unpublished, suspended, and expired sites to implementation-time agreement. The present `404`/`503` mapping is tested but is not a final product decision. The current contract only models a small data fixture; database-backed lookup, full cafe content, sitemap/robots behavior, canonical-origin policy, and production origin configuration remain unimplemented or undecided. Public HTML is not shared-cached; fingerprinted assets use immutable caching.

### Recommended future product behavior

The following is a product recommendation for future implementation. It does not change the current route, tests, or status table above:

| Resolution | Recommended future response | Reason |
| --- | --- | --- |
| Missing website | Branded HTML `404` | Give visitors a deliberate not-found page without exposing internal lookup details. |
| Unpublished website | Branded HTML `404` | Do not reveal draft or publication state through the public route. |
| Suspended website | Branded HTML `503` | Show the temporary unavailability page while keeping the site unavailable to visitors. |
| Expired website | Branded HTML `503` while reactivation remains possible | Treat expiry as recoverable service unavailability while preserving the reactivation path. |
| Published website | Rendered HTML `200` | Deliver the active published version. |

Confirm this recommendation as part of the relevant product/API design before changing implementation or tests.

## 13. Pagination, filtering, and sorting

Pagination is not used by a current endpoint. `PaginationQuerySchema` is present with `limit` default 20, maximum 100, and optional bounded cursor string, but no collection route or cursor encoder/decoder exists.

Proposed collection convention: return `{ "data": [...], "page": { "nextCursor": null } }`; use a stable, opaque cursor tied to an allowlisted deterministic sort order with a unique tie-breaker. Enforce a server-side page-size cap. Filtering and sorting parameters should be allowlisted and schema-validated. Do not expose raw SQL ordering fields or claim offset/cursor behavior until each route contract is specified.

## 14. File uploads and media — planned, not implemented

No upload route, media service, provider adapter, or upload validator is implemented. The dependency list does not indicate an active Cloudinary integration. Cloudinary remains only a candidate from the approved blueprint.

Future uploads should be authorized for the target website before an upload action is issued. Validate size, declared and detected content type, actual file content, dimensions, and safe storage identity. Keep binary data outside PostgreSQL; persist provider-neutral asset identity and website-scoped metadata. Content must reference assets belonging to the same website. A MIME database constraint does not prove the uploaded bytes match the declared type. Cleanup for abandoned uploads and expired-site asset retention must be designed explicitly; expiration does not delete assets.

## 15. Health, readiness, and shutdown

- Liveness: `GET /api/v1/health` returns a small success JSON response without constructing or querying a pool.
- Readiness: `GET /api/v1/health/ready` obtains a client from the shared lazy pool, executes `SELECT 1`, releases healthy clients normally, discards uncertain clients on query failure, and returns a safe `503` on unavailable configuration/connection/query.
- Pool lifecycle: one lazy API pool manager per process; `closeApiDatabasePool` closes it if it was initialized.
- Shutdown: SIGINT and SIGTERM share an idempotent shutdown coordinator. It calls HTTP `server.close()` once, force-closes remaining HTTP connections after the configured grace period, waits for Node's close callback, then closes the Vite runtime and database pool. Cleanup is deadline-bounded and errors are handled without printing database details.
- Migration independence: `db:migrate` and `db:migrate:status` are explicit root scripts. The API server neither imports nor automatically runs the migration runner.

## 16. API testing strategy

### Existing tests

- Health route tests use fake pools/clients and local HTTP servers. They cover liveness independence, `SELECT 1`, pool reuse, concurrent readiness, failed-client disposal, recovery, and missing configuration.
- Public website tests use injected fake services and real local HTTP servers. They cover validation, provisional lifecycle statuses, SSR rendering in development and from built production assets, and safe render errors.
- Transaction tests use fake clients and controlled promises. They exercise transaction ordering, executor restrictions, query tracking/draining, rollback/commit failures, release behavior, and error precedence. These are not PostgreSQL integration tests.
- PostgreSQL error tests construct `pg` error objects and native-like errors without opening a database connection.
- Error middleware tests make local HTTP requests to verify envelopes, request IDs, generic messages, allowlisted diagnostics, public HTML errors, and logger failure behavior.
- Shutdown tests use controlled servers and fake cleanup operations, including a local HTTP connection for forced-close ordering.
- `test:integration:api` builds client and SSR artifacts and the API, then runs the API test files. Despite the script name, the existing tests do not demonstrate real PostgreSQL integration.

### Planned coverage

Before launch, add tests for real disposable-PostgreSQL migration/repository behavior, authentication/session lifecycle, authorization failures, website isolation, draft revision conflicts, publishing transaction atomicity, media authorization/content verification, and all public lifecycle/status cases. Use isolated databases and never point tests at shared or production databases. Keep unit/fake tests distinct from database-backed integration tests.

## 17. API architecture rules

Approval of this API architecture does not authorize implementation of every proposed endpoint or capability. Finalize detailed endpoint contracts when designing their corresponding features. Record security-specific decisions in Phase 1 Step 5. Represent functionality as implemented only when it has been verified in source code.

1. Treat `TECHNICAL_BLUEPRINT.md` and `DATABASE_DESIGN.md` as approved boundaries; this document describes current code and proposes future implementation rules, not feature authorization.
2. Keep Express as the sole business/data-access authority for public rendering. The React renderer accepts validated content and contains no SQL or publication/lifecycle logic.
3. Keep JSON admin APIs under `/api/v1` and public HTML at `/site/:slug`.
4. Validate request boundaries with shared contracts where appropriate; validate published data again before rendering.
5. Keep HTTP concerns in routes/controllers, domain rules in services, SQL in repositories, and transaction boundaries in services.
6. Parameterize SQL; scope every future website-owned access by `website_id`; do not treat slugs or hidden UI as authorization.
7. In transactions, await all work, pass the supplied promise-only executor through participating repositories, and do not schedule detached work or open another pool connection for the same operation.
8. Return the shared flat API response envelope for JSON APIs. Do not expose SQL, parameters, credentials, provider errors, stack traces, or internal causes.
9. Preserve the distinction between platform-admin authority and future website membership/ownership. Do not implement client roles or transfers before approval.
10. Keep migrations explicit and independent from normal API startup, builds, and request handling.
11. Do not add ORM, microservices, another server runtime, shared HTML caching, or speculative endpoint contracts without an approved need.
12. Distinguish test doubles from real database verification in test names and reports.

## 18. Known limitations and decisions for later work

Verified implementation gaps:

- Authentication, sessions, and authorization are not implemented.
- Admin dashboard route is a placeholder; no admin/business-management API endpoints exist.
- Business website CRUD, drafts, previews, publishing, immutable-version queries, and activity endpoints are not implemented.
- The public resolver is an interface with an unavailable default; it does not query PostgreSQL or resolve current published versions.
- The public data schema and page are a small SSR fixture, not the full cafe content model.
- Uploads, media provider integration, Cloudinary, and media ownership enforcement are not implemented.
- Pagination schema exists, but list endpoints and cursor behavior do not.
- Public lifecycle HTTP status mapping is implemented provisionally and needs product agreement.
- Sitemap, robots.txt, canonical public origin, and production deployment configuration are not implemented/finalized.
- Tests use fakes for database operations; no real PostgreSQL integration is established by the API test suite.
- API deployment host, PostgreSQL provider/region, media provider, cookie topology, and CORS production origin remain open.
- `PROJECT_STRUCTURE.md` has an outdated nested error-envelope example; reconcile it with the canonical flat contract during Phase 1 Step 6.

No application feature implementation is authorized by this architecture document. Phase 1 Step 4 remains a proposal until reviewed and approved.
