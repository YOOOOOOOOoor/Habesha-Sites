# Habesha Sites — API Architecture

**Status:** Architecture reference with implemented authentication, website management, publication, media, and public SSR behavior documented below
**Basis:** Approved `TECHNICAL_BLUEPRINT.md`, `DATABASE_DESIGN.md`, and `PROJECT_STRUCTURE.md`
**Scope:** Documents the API implementation inspected in this workspace and proposes conventions for future API features. It does not authorize or describe unimplemented functionality as complete.

## 1. Purpose and scope

The API is the trusted application boundary for Habesha Sites. In the intended product it will authenticate platform operators, manage websites and their structured content, publish immutable versions, authorize media operations, and deliver published website data to the public renderer. PostgreSQL is the source of truth; the React renderer must receive validated data from Express and must not access the database.

The current implementation includes admin authentication and website APIs, structured café content editing, local image uploads, immutable publishing, and a PostgreSQL-backed public-site resolver. Services own parameterized SQL and transaction orchestration; separate repositories have not been introduced. Production and development both render the registered React template through SSR, with a Vite client hydration entry.

## 2. Architectural style and workspace boundaries

Customer website access is evaluated against the account state of each website's owner, not the activation state of the requesting team member alone. Owner suspension hides the owner's websites from customer website lists and dashboard summaries and denies website-scoped customer reads and writes for owners, editors, and viewers. A team member's separate account remains usable for websites owned by other active customers. Platform-admin website and customer operations use their existing admin authorization and remain available for review and restoration. Restoring an owner changes only the owner account flag; website status, expiry, publication, subscription/trial eligibility, and historical lifecycle-suspension markers continue to govern access independently.

Habesha Sites is organized as an npm-workspaces monorepo and follows a modular-monolith direction: a React/Vite web workspace, an Express API process, a shared contracts package, and explicit SQL migrations. The API is not split into independently deployed services. Hosting is not selected.

The frontend uses React, TypeScript, Vite, and React Router. The admin shell is client-rendered. Public pages use Vite client and SSR builds; Express is their HTTP entry point. The API serves production fingerprinted client assets and loads the SSR bundle. In development it mounts Vite in middleware mode.

The API uses Node.js, TypeScript, Express, and PostgreSQL through `pg`. `packages/contracts` supplies Zod schemas and inferred API types shared by browser and server. Database migrations are invoked separately through explicit root scripts. API startup does not run migrations.

Production host, database provider/region, public origin, and final deployment packaging remain open decisions. Publishing is intended to update database state without rebuilding or redeploying the platform. Public HTML currently has no shared response cache; fingerprinted assets use immutable caching.

## 3. API conventions

### Implemented conventions

- Administrative, customer, and system JSON routes are mounted below `/api/v1`.
- Public rendered pages use `/site/:slug`, outside the JSON API namespace.
- Current API operations use the HTTP methods defined by their resource routes; JSON bodies are limited to 1 MB.
- Successful JSON responses use the shared success contract. Failures use the shared flat error contract described in Section 6.
- Website slugs are lowercase ASCII letters/digits separated by single hyphens, up to 63 characters, as enforced by the current Zod schema.
- The Axios client uses JSON headers, `withCredentials: true`, and `VITE_API_BASE_URL` with `/api/v1` as its fallback. It sends the in-memory `X-CSRF-Token` on unsafe methods after authentication.
- Its response interceptor preserves cancellation errors and normalizes API/network failures into a frontend `ApiError`, using the shared error schema when the server response matches it.

### Proposed conventions for future endpoints

- Use plural, resource-oriented paths and HTTP methods to express CRUD operations. Use explicit action routes only for operations such as publishing when a method on a resource is unclear.
- Keep admin JSON routes under `/api/v1`; keep public HTML delivery at `/site/:slug`.
- Use JSON request bodies and `application/json` responses for JSON endpoints. Public website routes return `text/html`; static assets retain their asset content types.
- Put resource identity in path parameters and collection controls in query parameters. Validate path, query, and body data before business logic.
- Use ISO 8601 UTC timestamps in API data. Do not trust client-supplied actor, role, owner, or authorization values.
- Proposed conventions apply only to endpoints that have not yet been implemented. The public-site lifecycle statuses are implemented and listed in Section 12.

These proposed conventions are not a route contract for features that have not yet been designed.

## Customer authentication and website membership (implemented foundation)

- `POST /api/v1/customer/register` creates a client account, receives the Free plan from migration 0013, and establishes an authenticated session; website creation happens separately through onboarding.
- `POST /api/v1/customer/login`, `POST /api/v1/customer/logout`, and `GET /api/v1/customer/me` are separate from `/auth/*` administrator endpoints. They use the shared opaque session cookie, Argon2id password hashing, origin checks, rate limiting, and session-bound CSRF for logout.
- Website API customer access is checked against `website_memberships` on each website-specific request. Owner and Editor can read/edit content and manage content media/products; only Owner can publish, update settings, and manage team membership; Viewer is read-only. Customer status/lifecycle changes and ownership transfer remain unavailable. Administrators retain explicit access.
- Customer website creation uses the existing transaction-aware `createWebsite` service and requires a database plan assignment. Migration `0013_customer_plans_and_onboarding.sql` seeds Free/Basic/Premium definitions, assigns Free to new and existing clients without overwriting an assignment, and adds onboarding/idempotency state. Customer row locking serializes entitlement checks; Owner membership is the ownership authority.
- `GET /customer/onboarding`, `PUT /customer/onboarding`, `GET /customer/onboarding/slug`, `POST /customer/websites`, and `GET /customer/dashboard` are authenticated customer endpoints. Mutations require exact browser Origin and session CSRF. Dashboard queries are scoped to Owner memberships and return plan/usage from PostgreSQL.
- Paid-plan activation, payments, and publication approval settings/workflows are not implemented. Direct Owner publication follows the current route policy; Editors cannot publish.

## 4. Request lifecycle

The application factory in `apps/api/src/app.ts` currently installs middleware in this order:

1. Set Express `trust proxy` to the validated configured CIDRs, or `false` when unset.
2. Attach a random request ID and `X-Request-Id` response header.
3. Apply Helmet security headers and configured exact-origin CORS with credentials enabled.
4. Parse JSON request bodies, limited to 1 MB.
5. Mount `/api/v1`: unsafe methods first pass exact Origin/Referer validation; admin and customer route groups apply their own cookie-session and session-bound CSRF policy; other unsafe API methods default to an administrator session and CSRF; health routes remain public.
6. Serve production assets under `/assets` when an asset directory is configured.
7. Mount Vite middleware in development when supplied.
8. Mount the public `/site/:slug` router.
9. Return the JSON not-found response and then handle errors centrally.

The implemented health routes respond directly. The public route validates the slug, resolves the current published snapshot through the database-backed service by default, applies lifecycle checks, validates returned data, and passes it to the SSR renderer. Website route handlers use website services; there are no separate API controllers or SQL repositories in the current implementation.

The following is the intended layered path for future operations; current admin website routes call services directly, and the services own parameterized SQL:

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

The current admin website handlers compose session/CSRF middleware and delegate website behavior to services. Those services currently own parameterized SQL and transaction orchestration; a separate repository layer has not been introduced.

## 5. Layer responsibilities

| Layer | Responsibility | Current state |
| --- | --- | --- |
| Routes | Declare paths/methods, compose middleware, and delegate work. | Health, authentication, and authenticated admin website routers exist, alongside the public website renderer route. |
| Middleware | Attach request IDs, parse/validate requests, handle not-found and errors, resolve sessions/authorization, and enforce browser-origin policy. | Request ID, request validation, error, session/admin authorization, Origin, and CSRF middleware exist. |
| Controllers | Map validated HTTP inputs and domain results to HTTP responses; do not contain SQL. | No separate controllers yet; current handlers are in route modules. |
| Services | Apply product rules and coordinate transactions without Express response objects. | Website create/list/read/settings/status/content/media/publishing services, v3 product/category services, and a database-backed current-version public resolver exist. |
| Repositories | Own parameterized SQL, row mapping, and website-scoped reads/writes. | There is no separate repository layer; current website services perform parameterized SQL directly. |
| Database utilities | Own the lazy pool, checked-out transaction client, and transaction lifecycle. | Pool and `withTransaction` helpers exist and are used by website services. |
| Shared contracts | Define Zod schemas, inferred DTO types, and success/error response helpers shared across browser/server boundaries. | `packages/contracts` contains auth, website, response, pagination, and public-site schemas/types. |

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

Public HTML outcomes are not JSON in every case. Published pages return HTML. Suspended/expired pages and public render/source failures return branded HTML. Missing/unpublished public records currently return a JSON error envelope. The current lifecycle mapping is listed in Section 12.

`PROJECT_STRUCTURE.md` documents the current flat shared error envelope. Keep it aligned with the implementation; do not introduce a nested `error` wrapper.

## 7. Validation and shared contracts

`packages/contracts` uses Zod. TypeScript types are inferred from schemas where applicable. Current contracts include:

- `ApiSuccessResponseSchema` and `ApiErrorResponseSchema` plus helper constructors.
- `ApiValidationDetailSchema` with source (`body`, `params`, or `query`), path, code, and message.
- `WebsiteSlugSchema` and `PublicWebsiteSlugParamsSchema`.
- `PublicWebsiteDataSchema`, the versioned café template content contract shared by editor, publisher, resolver, and renderer.
- `PaginationQuerySchema`, with an optional cursor and a coerced integer limit defaulting to 20 and capped at 100.

`validateRequest` calls `safeParseAsync` for configured body/params/query schemas, returns safe field details on failure, and places parsed values in `response.locals.validated`. The public route currently applies it to slug parameters. The middleware is exercised for all three sources by the public integration test harness; no production collection endpoint currently uses the pagination schema.

The public route also calls `parsePublicWebsiteData` after the service resolves a published result. That validates the service payload and checks that the payload slug matches the requested slug before rendering. The renderer therefore receives typed, validated public data. The server remains authoritative; browser validation is a usability aid, not authorization.

The current public data contract is the versioned café content schema used by the editor and registered SSR renderer, including menu, gallery, SEO, contact, and presentation fields. Add new fields through the shared template contract and validate them both when saving/publishing and when resolving published snapshots.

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

Services should own multi-record transaction boundaries (including publishing). Repositories should accept the executor when they participate. The migration CLI uses its own explicit process/pool lifecycle; it is not part of API startup or the API pool.

## 10. Authentication and authorization integration

Implemented authentication includes Argon2id credential verification/provisioning, separate administrator and customer login/register/logout/current-session endpoints, opaque hashed sessions, HttpOnly host-only cookies, expiry/revocation and active-account checks, login/registration throttling, and exact-origin/CSRF checks. Initial-admin provisioning requires `--confirm-target HOST:PORT/DATABASE` and `DATABASE_TARGET_CLASS`; production additionally requires `--allow-production`. Pool construction occurs only after validation. The isolated PostgreSQL auth suite was previously reported as passing 3/3 after migration `0009`; these results do not verify other databases or production deployments.

Implemented constraints and remaining requirements are:

- One platform administrator account initially; authentication remains server-side and authorization checks run on every protected request.
- Secure, HttpOnly cookie containing an opaque session secret; persist only a cryptographic hash server-side, with expiry and revocation. Do not store tokens in browser storage.
- Login failures are generic; login attempts are stored in PostgreSQL under migration `0009` and limited to 5 per normalized account/source pair and 30 per source in a rolling 15-minute window. Deployment topology and thresholds still require operational review.
- Distinguish platform-admin capabilities from customer website memberships/ownership. Administrators receive an explicit platform role bypass; customer access is granted only through `website_memberships`. Do not fabricate an owner membership for the platform administrator.
- Scope every website-owned record and operation to its `website_id`; a public slug is a route key, never an authorization credential.
- Customer website membership checks are implemented for website-specific API reads and mutations. New onboarding website creation assigns Owner membership within the website/draft/activity transaction. Owner-managed Editor/Viewer invitations, membership changes, and private customer notifications are implemented; ownership transfer remains future work.

`protectUnsafeApiRequests` is default-deny for unsafe API methods: routes must be explicitly exempted or pass an active session and CSRF validation. Website routes additionally apply per-request membership capability checks for customers; public mutations remain explicitly designed and tested.

## 11. Endpoint organization

### Current routes

For the website rows below, administrator access remains available; customer access is additionally allowed according to the membership matrix summarized after the table. Administrator wording in an individual row describes that path and does not remove the customer path.

| Method and path | Actual behavior | Database access |
| --- | --- | --- |
| `GET /api/v1/health` | Returns `200` with `{ success: true, data: { status: "ok" } }`; checks only that the process responds. | None. |
| `GET /api/v1/health/ready` | Runs `SELECT 1`; returns `200` with `{ success: true, data: { status: "ready" } }`, or a safe `503 DATABASE_UNAVAILABLE`. | Yes, through the lazy API pool. |
| `POST /api/v1/auth/login` | Validates shared credentials, reserves a database-backed rate-limit attempt, verifies credentials generically, creates a server-side session, sets the HTTP-only cookie, and returns safe admin identity plus CSRF token/expiry. | Yes. |
| `GET /api/v1/auth/me` | Resolves and checks the current active-admin session; returns safe identity, CSRF token, and expiry. | Yes. |
| `POST /api/v1/auth/logout` | Validates origin; validates CSRF for a valid session, revokes it, and clears the cookie. Already invalid/missing sessions are safely cleared/idempotent. | Yes when a valid cookie is supplied. |
| `POST /api/v1/customer/register` | Validates/normalizes credentials, rate limits registration, creates a `client` account (migration trigger assigns Free), creates a session, and returns safe identity/CSRF/expiry data. | Yes. Requires migrations 0012 and 0013. |
| `POST /api/v1/customer/login` | Verifies active customer credentials generically, rate limits attempts, and issues the shared session cookie. | Yes. |
| `GET /api/v1/customer/me` | Returns the safe current customer identity with CSRF token and expiry; admin/staff identities are not returned here. | Yes. |
| `POST /api/v1/customer/logout` | Validates CSRF for a valid session, revokes it, and clears the shared session cookie. | Yes when a valid cookie is supplied. |
| `GET /api/v1/customer/onboarding` | Returns the authenticated customer's saved step/data and whether an owned website exists. | Active customer session. |
| `PUT /api/v1/customer/onboarding` | Merges validated progress for a pending onboarding record; client cannot set completion or plan. | Active customer session, exact Origin, session CSRF. |
| `GET /api/v1/customer/onboarding/slug?slug=...` | Normalizes and checks a candidate slug. Final uniqueness is still enforced by the database insert constraint. | Active customer session. |
| `POST /api/v1/customer/websites` | Creates a validated café/restaurant draft, Owner membership, activity event, creation fingerprint and onboarding completion in the existing transaction. Repeats with identical request content return the first website. | Active customer session, exact Origin, session CSRF, assigned entitlement. |
| `GET /api/v1/customer/dashboard` | Returns safe account name/email, persistent plan/limit, owner website usage, publication/lifecycle status, and all websites where the customer has a membership role. | Active customer session. |
| `GET /api/v1/customer/notifications` and `/notifications/unread-count` | Lists bounded, paginated private customer notifications and unread count. | Active customer session; rows scoped by authenticated user. |
| `PATCH /api/v1/customer/notifications/:notificationId/read` and `POST /notifications/read-all` | Marks one or all of the current customer's notifications read. | Active customer session, exact Origin and session CSRF for mutations. |
| `POST /api/v1/customer/team-invitations/accept` | Accepts a random-token invitation only for the authenticated matching customer account; creates membership, notification, and audit event atomically. | Active customer session, exact Origin, session CSRF, and rate limit. |
| `GET /api/v1/websites` | Lists websites with search, lifecycle filter, pagination, and lifecycle counts; administrators see all, customers see only membership-scoped sites. | Active admin or customer session. |
| `POST /api/v1/websites` | Creates a website, initial draft, and activity event atomically. | Yes. Requires an active administrator session, exact Origin validation, and session-bound CSRF token. |
| `GET /api/v1/websites/:websiteId` | Returns website settings/detail when an editable draft exists; otherwise returns `409 WEBSITE_DRAFT_MISSING` or `404 WEBSITE_NOT_FOUND`. | Active admin or website member. |
| `GET /api/v1/websites/:websiteId/team` and `/team/invitations` | Lists team members, effective capacity, and invitation lifecycle for the Owner. | Active Owner session; invitation listing also materializes expired states. |
| `POST /api/v1/websites/:websiteId/team/invitations` and `POST .../:invitationId/(revoke|replace)` | Creates, revokes, or replaces a hashed-token Editor/Viewer invitation; returns a one-time share link when needed. | Owner session, exact Origin, session CSRF, and rate limit on create/replace. |
| `PATCH /api/v1/websites/:websiteId/team/members/:memberId` and `DELETE .../:memberId` | Changes an Editor/Viewer role or removes a non-owner membership. | Owner session, exact Origin and session CSRF. |
| `PATCH /api/v1/websites/:websiteId/settings` | Updates profile/SEO draft fields and expiry with optimistic revision checking. | Active admin or Owner, exact Origin and session CSRF. |
| `PATCH /api/v1/websites/:websiteId/status` | Suspends or reactivates a website without deleting its data. | Yes. Requires an active administrator session, exact Origin validation, and session-bound CSRF token. |
| `GET /api/v1/websites/:websiteId/content` | Reads supported café draft content and current optimistic revision for an authorized editor. Legacy/unsupported drafts are not reinterpreted. | Active admin or website member. |
| `PUT /api/v1/websites/:websiteId/content` | Validates full editor content, website-owned media references, expiry, and expected revision; updates website/draft and writes actor event in one transaction. | Active admin, Owner, or Editor; exact Origin and session CSRF. |
| `GET /api/v1/websites/:websiteId/media` | Lists website-scoped media metadata and current-draft/current-publication usage flags. | Active admin or website member. |
| `POST /api/v1/websites/:websiteId/media` | Accepts a raw JPEG/PNG body; enforces 5 MiB and bounded dimensions, inspects bytes, writes generated storage key and metadata, and records actor event. | Active administrator, Owner, or Editor; exact Origin and session CSRF. |
| `GET /api/v1/websites/:websiteId/media/:assetId` | Reads an admin image preview after website ownership check; private/no-store. | Yes. Requires an active administrator session. |
| `DELETE /api/v1/websites/:websiteId/media/:assetId` | Deletes unused website media; rejects references in current draft or current published snapshot. | Active administrator, Owner, or Editor; exact Origin and session CSRF. |
| `GET /media/:assetId` | Serves an image only when referenced by the active, unexpired website's current immutable published snapshot. | Yes. Public request, but requires published-reference lookup. |
| `GET /site/:slug` | Validates slug, resolves the current immutable snapshot from the database-backed public service, checks lifecycle, validates published data, then renders SSR HTML. | Public; no draft fallback. HTML responses use `Cache-Control: no-store`. |
| `GET /api/v1/websites/:websiteId/publication` | Returns current published version metadata, saved-draft freshness, and the validated content snapshot for that version (or `null` before first publication). | Active platform administrator. |
| `POST /api/v1/websites/:websiteId/publish` | Publishes the saved expected revision after template/media validation; inserts a new immutable snapshot and advances the current pointer transactionally. | Active administrator or Owner, exact Origin and session CSRF; Editors are denied. |
| `GET /api/v1/websites/:websiteId/products` | Lists the website's product catalog and categories for the editor. | Active administrator or website member. |
| `POST /api/v1/websites/:websiteId/products` | Creates a validated product using the expected website draft revision. | Active administrator, Owner, or Editor; exact Origin and session CSRF. |
| `PUT /api/v1/websites/:websiteId/products/:productId` | Updates a website-scoped product using the expected draft revision. | Active administrator, Owner, or Editor; exact Origin and session CSRF. |
| `DELETE /api/v1/websites/:websiteId/products/:productId` | Deletes a website-scoped product using the expected draft revision. | Active administrator, Owner, or Editor; exact Origin and session CSRF. |
| `POST /api/v1/websites/:websiteId/product-categories` | Creates a product category using the expected website draft revision. | Active platform administrator, exact Origin and session CSRF token. |
| `DELETE /api/v1/websites/:websiteId/product-categories/:categoryId` | Deletes a category and uncategorizes its products using the expected draft revision. | Active platform administrator, exact Origin and session CSRF token. |
| `GET /assets/*` (production asset path) | Serves client build assets with immutable, one-year cache headers. | None. |

Customer list queries are scoped to `website_memberships`; dashboard responses include each role while website usage counts Owner memberships only. Owner and Editor can manage content, products/categories, and associated media; only Owner can publish, patch website settings, and manage team membership; Viewer is read-only. Invitation acceptance requires an active customer whose normalized email matches the invitation. Customer notifications are scoped to the authenticated customer. First and subsequent website creation require the server-side assigned plan entitlement; an account row lock serializes limits. Unsafe mutations require exact Origin and session-bound CSRF checks. Other unknown API paths return the JSON `404 NOT_FOUND` envelope after the unsafe-method guard. Health GET endpoints remain public. Public media lookup does not expose draft data. There is no JSON public website data endpoint in the current route table.

### Proposed future route areas

These areas are organization guidance only; route inventory and contracts belong in later API design and implementation steps.

| Resource area | Possible responsibilities |
| --- | --- |
| Authentication/session | Establish, inspect, and revoke the administrator session. |
| Websites | Delete workflows and additional lifecycle controls beyond the implemented create/list/read/settings/content/status operations. |
| Draft/content | Draft conflict resolution/merge UX and richer editor fields beyond the current café version-1 contract. |
| Preview | Serve an access-controlled draft preview; never expose it at the public slug. |
| Publishing/versions | Validate and publish an immutable snapshot; inspect version history. |
| Media | Replace/extend local storage with an approved durable provider and add operational cleanup/scanning controls. |
| Lifecycle | Suspend/reactivate sites and manage expiry under explicit authorization. |
| Ownership | Membership authorization, team invitations, and plan-checked customer site creation are implemented. Ownership transfer remains future work. |
| Activity | Read significant administrative events. |

Avoid inventing contracts, role matrices, or permanent deletion operations until their requirements are approved.

## 12. Public website rendering

Express is the public HTTP entry point. `createApp` accepts injectable `PublicWebsiteService` and `PublicWebsiteRenderer` implementations; normal startup defaults to `createDatabasePublicWebsiteService`. That resolver selects only the version joined through `websites.published_version_id`, checks administrative suspension and expiry, and never queries drafts. Test applications may inject fake resolvers and renderers.

When the service returns `published`, Express validates the content against `PublicWebsiteDataSchema` and the requested slug, then calls the React renderer. React renders ordinary, non-streaming SSR using `renderToString`, a `StaticRouter`, and the registered versioned café template. React 19 metadata (`title`, `meta`, `link`) is extracted into the document head. Data is serialized into the root element for client hydration. Normal startup uses the database-backed resolver; rendering does not read drafts.

In development, Express creates Vite with middleware mode and loads `src/entry-server.tsx` for SSR; Vite middleware also serves the client and HMR client. The client entry imports `@vitejs/plugin-react/preamble` because this custom SSR document does not use Vite's `transformIndexHtml`; this initializes React Fast Refresh before transformed modules run. The same entry imports global and café styles, which Vite serves as JavaScript style modules in development. In production, the API reads the Vite client manifest and SSR bundle, validates referenced asset paths/files, emits the manifest CSS links and JavaScript entry, and serves files from the client `assets` directory under `/assets`. The client bundle and SSR bundle must both be built before production API startup. No per-site rebuild is needed when PostgreSQL content changes.

Current public route mapping:

| Resolution | Current implementation | Notes |
| --- | --- | --- |
| Invalid slug | `400` JSON validation error | Rejected before service lookup. |
| Missing site | `404` JSON `WEBSITE_NOT_FOUND` | Renderer is not called. |
| Unpublished site | `404` JSON `WEBSITE_UNPUBLISHED` | Renderer is not called. |
| Administratively suspended | `503` branded HTML, `noindex` | Renderer is not called. |
| Expired | `503` branded HTML, `noindex` | Renderer is not called. |
| Published | `200 text/html` | Renderer receives validated content. |
| Database/source unavailable | `503` safe generic error response | The current-version resolver requires the API database. |
| Renderer/unexpected public error | `500` generic branded HTML | Internal detail is not shown. |

Public website availability combines two independent lifecycles. `customer_lifecycles.subscription_state` and `subscription_expires_at` (with `trial_state`/`trial_expires_at` for administrator-created trials) describe the account. The paid website remains accessible through the existing 168-hour grace window after the paid expiry; the trial remains 24 hours and does not receive paid grace. `websites.status` (`active`/`suspended`) and `websites.expires_at` describe administrator-controlled website availability. Either an account access failure or website suspension/expiry blocks normal content before SSR; all three unavailable resolutions keep the existing branded, `noindex` 503 response. Missing/unpublished sites retain their JSON 404 responses. Active published sites return 200 HTML.

The lifecycle worker advances account subscription/trial state without writing website status or website expiry. The public resolver independently enforces account eligibility. Administrator website status/expiry services update website fields and do not write customer subscription state. Migration `0028_subscription_lifecycle_and_renewals.sql` backfills account subscription timestamps from plan assignment dates; it does not copy those timestamps into website expiry. No ongoing subscription-to-website-expiry synchronization was found in the current source. Existing website expiry values remain website-level values; any historical values that were previously populated from account expiry cannot be identified or separated from intentional admin expiry from these fields alone. Removing/repairing any such historical synchronization remains Step 7.6.

The current `404`/`503` lifecycle mapping is implemented and tested: unknown/unpublished are not publicly discoverable; suspended and expired states use the corresponding branded noindex unavailable page. Public HTML is not shared-cached; fingerprinted assets use immutable caching. Sitemap/robots behavior and canonical-origin policy remain undecided.

### Publishing endpoints

| Method and path | Access | Behavior |
| --- | --- | --- |
| `GET /api/v1/websites/:websiteId/publication` | Active platform administrator | Returns current version metadata, the validated current published content snapshot (or `null`), saved draft revision, and whether the saved JSONB draft differs from the live snapshot. The editor uses the snapshot only in its authenticated preview; it is not a public draft route. |
| `POST /api/v1/websites/:websiteId/publish` | Active platform administrator + session CSRF + exact allowed Origin | Requires `{ expectedRevision }`; validates saved template content and website-owned local media before creating a new immutable version. |

The website parent row is locked before draft inspection and `MAX(version_number)+1` allocation, serializing publishing with draft saves and other publishes. Version insertion, current pointer update, and actor-attributed activity event share one transaction. The API never accepts editor content in the publish request, so unsaved browser state cannot be published. A republish appends a new version with `source_version_id` set to the previous current version. There is no rollback-to-old-version action in this step.

### Recommended future product behavior

The following remains a product recommendation for later review; it does not alter current behavior:

| Resolution | Recommended future response | Reason |
| --- | --- | --- |
| Missing website | Branded HTML `404` | Give visitors a deliberate not-found page without exposing internal lookup details. |
| Unpublished website | Branded HTML `404` | Do not reveal draft or publication state through the public route. |
| Suspended website | Branded HTML `503` | Show the temporary unavailability page while keeping the site unavailable to visitors. |
| Expired website | Branded HTML `503` while reactivation remains possible | Treat expiry as recoverable service unavailability while preserving the reactivation path. |
| Published website | Rendered HTML `200` | Deliver the active published version. |

Any future status-policy change should be reviewed against the approved product/API design.

## 13. Pagination, filtering, and sorting

Pagination is not used by a current endpoint. `PaginationQuerySchema` is present with `limit` default 20, maximum 100, and optional bounded cursor string, but no collection route or cursor encoder/decoder exists.

Proposed collection convention: return `{ "data": [...], "page": { "nextCursor": null } }`; use a stable, opaque cursor tied to an allowlisted deterministic sort order with a unique tie-breaker. Enforce a server-side page-size cap. Filtering and sorting parameters should be allowlisted and schema-validated. Do not expose raw SQL ordering fields or claim offset/cursor behavior until each route contract is specified.

## 14. File uploads and media

Media routes use a `MediaStorage` interface with a local filesystem implementation selected through `MEDIA_STORAGE_DIR` (relative paths resolve from the repository root; default `var/media`). The API accepts JPEG/PNG only, up to 5 MiB, dimensions no larger than 6000 pixels per side or 25 megapixels total. File signatures and encoded structure are inspected; SVG is rejected. The filename and MIME header do not determine the stored key or verified type. Storage keys are generated UUID names, writes use exclusive creation, and path keys are allowlisted. PostgreSQL stores metadata only in the existing `media_assets` table.

Every content write verifies media asset ownership for the website inside the draft transaction. Admin image reads are authenticated and private/no-store. Public `/media/:assetId` reads require the current published snapshot to reference the asset and the website to be active and unexpired; drafts are never exposed. Deletion is blocked while the current draft or publication references an asset. Upload metadata and activity event are transactionally inserted; if metadata insertion fails, the newly written file is removed. No migration was required.

Local filesystem storage is a development/initial deployment implementation, not a configured production object-storage service. Production must configure a persistent private `MEDIA_STORAGE_DIR` or replace the provider, protect access to stored files, back up media, monitor capacity, and define abandoned-file cleanup. Malware scanning, full image decoding/re-encoding, upload-specific rate limits, remote image fetching, and object-storage credentials are not implemented. Website expiry does not delete media.

The v3 café product API provides website-scoped category and product CRUD. These mutations require an active administrator session, CSRF validation, and the expected shared draft revision. Product images must reference media owned by the same website. Public `/site/:slug/products` and `/site/:slug/products/:productSlug` responses render from the active immutable snapshot; unpublished products are excluded during publication.

## 15. Health, readiness, and shutdown

- Liveness: `GET /api/v1/health` returns a small success JSON response without constructing or querying a pool.
- Readiness: `GET /api/v1/health/ready` obtains a client from the shared lazy pool, executes `SELECT 1`, releases healthy clients normally, discards uncertain clients on query failure, and returns a safe `503` on unavailable configuration/connection/query.
- Pool lifecycle: one lazy API pool manager per process; `closeApiDatabasePool` closes it if it was initialized.
- Shutdown: SIGINT and SIGTERM share an idempotent shutdown coordinator. It calls HTTP `server.close()` once, force-closes remaining HTTP connections after the configured grace period, waits for Node's close callback, then closes the Vite runtime and database pool. Cleanup is deadline-bounded and errors are handled without printing database details.
- Migration independence: `db:migrate` and `db:migrate:status` are explicit root scripts. The API server neither imports nor automatically runs the migration runner.

## 16. API testing strategy

### Existing tests

- Health route tests use fake pools/clients and local HTTP servers. They cover liveness independence, `SELECT 1`, pool reuse, concurrent readiness, failed-client disposal, recovery, and missing configuration.
- Public website tests use injected fake services and database resolver fake clients with local HTTP servers. They cover snapshot-only resolution, draft isolation, validation, lifecycle status, SSR rendering in development and from built production assets, and safe render errors.
- Transaction tests use fake clients and controlled promises. They exercise transaction ordering, executor restrictions, query tracking/draining, rollback/commit failures, release behavior, and error precedence. These are not PostgreSQL integration tests.
- PostgreSQL error tests construct `pg` error objects and native-like errors without opening a database connection.
- Error middleware tests make local HTTP requests to verify envelopes, request IDs, generic messages, allowlisted diagnostics, public HTML errors, and logger failure behavior.
- Media tests use fake clients and temporary directories to cover editor section validation, file byte/size/dimension rejection, generated storage-key behavior, transaction rollback cleanup, and published-reference delivery gating. They do not connect to PostgreSQL.
- Shutdown tests use controlled servers and fake cleanup operations, including a local HTTP connection for forced-close ordering.
- `test:integration:api` builds client and SSR artifacts and the API, then runs the API test files. This suite uses fakes/local HTTP and does not demonstrate real PostgreSQL integration; the separate `test:auth:postgres` suite does.

### Existing authentication and planned coverage

Auth tests cover credential equivalence, session/cookie policy, origin and CSRF failures, rate-limit policy with fakes, admin authorization defaults, and local HTTP login/me/logout. The gated `test:auth:postgres` suite targets only the explicitly classified isolated test target and covers session persistence/rotation/expiry/revocation/account status, transaction rollback, and concurrent rate-limit reservation. A prior run was reported as 3 passed; a later rerun may be skipped when the approved target is not configured in the current process.

Remaining tests should cover real deployed proxy/TLS and browser behavior, PostgreSQL publishing isolation/constraints, and cross-website boundaries with an isolated disposable database. Use isolated databases and never point tests at shared or production databases.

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
9. Preserve the distinction between platform-admin authority and customer website membership/ownership. Team membership reuses `website_memberships`; ownership-transfer workflows remain future work.
10. Keep migrations explicit and independent from normal API startup, builds, and request handling.
11. Do not add ORM, microservices, another server runtime, shared HTML caching, or speculative endpoint contracts without an approved need.
12. Distinguish test doubles from real database verification in test names and reports.

## 18. Known limitations and decisions for later work

Verified implementation gaps:

- Admin credential verification/provisioning, login/logout/current-session routes, server sessions, cookie handling, platform-admin checks, CSRF/origin checks, and login throttling are implemented. The isolated PostgreSQL auth suite was previously reported as passing 3/3 against the isolated database after migration `0009`; this does not establish behavior on other database targets or production deployments.
- The protected admin dashboard implements overview counts, website listing/search/filter/pagination, creation, full supported café draft editing, media controls, expiry, and suspension/reactivation. The preview uses the registered renderer and unsaved editor state.
- Website creation, list/read/settings/status, optimistic content updates, website-scoped media routes, publication status/publish endpoints, and current-version public resolution are implemented. Website deletion and activity-reading endpoints remain unimplemented.
- The public resolver defaults to a database-backed service which selects only the current published snapshot, validates the template, checks lifecycle, and never queries drafts.
- Publishing validates the saved revision and referenced local media, then transactionally inserts a new immutable version, updates the pointer, and writes an actor-attributed event. No Phase 7 migration was required.
- Website creation initializes a `cafe`/`1` draft using the existing JSONB content column and template identity columns. Legacy flat drafts remain compatible; no migration was introduced for the template contract.
- The editor supports the two theme presets present in the current content contract; custom color/font selection is not part of the version-1 contract.
- Media uploads use local storage and JPEG/PNG validation, not Cloudinary/object storage. Malware scanning and re-encoding are not implemented.
- Website list pagination exists with page-number offsets; cursor pagination is not implemented.
- Public lifecycle mapping returns 404 for unknown/unpublished sites and distinct branded 503 pages for suspended/expired sites; exact future status refinements remain a product decision.
- Sitemap, robots.txt, canonical public origin, and production deployment configuration are not implemented/finalized.
- Most API tests use fakes; the separate guarded auth PostgreSQL suite provides real-database integration coverage for sessions, transaction rollback, and concurrent login-rate reservations. It does not establish full application behavior against PostgreSQL.
- API deployment host, PostgreSQL provider/region, media provider, cookie topology, trusted proxy list, and production CORS origin remain open.
- `PROJECT_STRUCTURE.md` has an outdated nested error-envelope example; reconcile it with the canonical flat contract during Phase 1 Step 6.

This document records the current API implementation and retained architecture boundaries. It does not authorize features beyond the work explicitly requested; completing one phase does not make other website-management or deployment requirements complete.
