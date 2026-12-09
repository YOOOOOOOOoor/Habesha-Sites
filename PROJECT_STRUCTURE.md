# Habesha Sites — Project Structure and Coding Conventions

**Status:** Approved Phase 1 Step 3 architecture document
**Basis:** Approved `TECHNICAL_BLUEPRINT.md` and `DATABASE_DESIGN.md`
**Scope:** Repository organization and conventions only. No application code or project setup is created by this document.

## 1. Repository architecture

Use a small npm-workspaces monorepo with two applications and one shared contracts package:

- `apps/web`: React + TypeScript + Vite admin application and the public website route/rendering integration.
- `apps/api`: Node.js + TypeScript + Express API, modularized by product domain.
- `packages/contracts`: TypeScript API types and validation schemas shared at request boundaries where sharing is useful.
- `database`: explicit PostgreSQL SQL migrations and narrowly scoped database scripts.

This keeps deployment/runtime responsibilities separate while keeping the MVP a modular monolith: one admin web application, one API process, and one database. Domain modules are organized inside the API rather than deployed as separate services. The shared package is intentionally limited to contracts; it must not become a dumping ground for frontend components, database models, or business logic. Do not add extra packages, service processes, or an ORM without a concrete need.

The proposed tree shows intended locations, not existing files. Package manifests, TypeScript configs, lint/format configuration, and scripts will be created only during project setup.

## 2. Proposed directory tree

```text
habesha-sites/
├── apps/
│   ├── web/
│   │   ├── public/
│   │   └── src/
│   │       ├── app/
│   │       │   ├── router.tsx
│   │       │   ├── providers.tsx
│   │       │   └── layouts/
│   │       │       ├── AdminLayout.tsx
│   │       │       └── PublicLayout.tsx
│   │       ├── routes/
│   │       │   ├── admin/
│   │       │   │   ├── DashboardPage.tsx
│   │       │   │   ├── WebsitesPage.tsx
│   │       │   │   └── websites/
│   │       │   │       ├── WebsiteCreatePage.tsx
│   │       │   │       ├── WebsiteEditPage.tsx
│   │       │   │       └── WebsitePreviewPage.tsx
│   │       │   ├── LoginPage.tsx
│   │       │   ├── NotFoundPage.tsx
│   │       │   └── public/
│   │       │       └── PublicWebsitePage.tsx
│   │       ├── features/
│   │       │   ├── auth/
│   │       │   │   ├── components/
│   │       │   │   ├── authApi.ts
│   │       │   │   ├── AuthProvider.tsx
│   │       │   │   └── RequireAdmin.tsx
│   │       │   ├── websites/
│   │       │   │   ├── components/
│   │       │   │   ├── websiteApi.ts
│   │       │   │   └── types.ts
│   │       │   ├── editor/
│   │       │   ├── media/
│   │       │   └── publishing/
│   │       ├── templates/
│   │       │   └── cafe/
│   │       │       ├── CafeWebsite.tsx
│   │       │       ├── sections/
│   │       │       └── template.css
│   │       ├── components/
│   │       │   ├── ui/
│   │       │   └── feedback/
│   │       ├── lib/
│   │       │   ├── apiClient.ts
│   │       │   ├── formatters.ts
│   │       │   └── utils.ts
│   │       ├── hooks/
│   │       ├── styles/
│   │       │   └── global.css
│   │       └── main.tsx
│   └── api/
│       └── src/
│           ├── app.ts
│           ├── server.ts
│           ├── config/
│           ├── routes/
│           │   └── v1/
│           │       ├── index.ts
│           │       ├── auth.routes.ts
│           │       ├── websites.routes.ts
│           │       ├── media.routes.ts
│           │       └── public.routes.ts
│           ├── modules/
│           │   ├── auth/
│           │   │   ├── auth.controller.ts
│           │   │   ├── auth.service.ts
│           │   │   ├── auth.repository.ts
│           │   │   └── auth.validation.ts
│           │   ├── websites/
│           │   │   ├── websites.controller.ts
│           │   │   ├── websites.service.ts
│           │   │   ├── websites.repository.ts
│           │   │   └── websites.validation.ts
│           │   ├── publishing/
│           │   ├── media/
│           │   └── activity/
│           ├── middleware/
│           │   ├── requireSession.ts
│           │   ├── requirePlatformRole.ts
│           │   ├── requireWebsiteAccess.ts
│           │   ├── validateRequest.ts
│           │   ├── notFound.ts
│           │   └── errorHandler.ts
│           ├── database/
│           │   ├── pool.ts
│           │   └── transaction.ts
│           ├── logging/
│           │   └── logger.ts
│           ├── errors/
│           └── types/
├── packages/
│   └── contracts/
│       └── src/
│           ├── auth.ts
│           ├── websites.ts
│           ├── content.ts
│           ├── errors.ts
│           └── index.ts
├── database/
│   ├── migrations/
│   │   └── README.md
│   └── scripts/
│       ├── README.md
│       └── provision-admin.ts
├── docs/
│   ├── api/
│   │   └── README.md
│   ├── development/
│   │   ├── setup.md
│   │   └── decisions.md
│   └── README.md
├── TECHNICAL_BLUEPRINT.md
├── DATABASE_DESIGN.md
├── PROJECT_STRUCTURE.md
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.base.json
├── eslint.config.js
├── .prettierrc.json
└── README.md
```

Keep `TECHNICAL_BLUEPRINT.md`, `DATABASE_DESIGN.md`, and `PROJECT_STRUCTURE.md` in the repository root during development. The `docs/` folder is for API and development guidance; there is no need to move the approved architecture documents. `package.json`, configs, migration files, and source folders above are future locations, not files created in Step 3.

### Important folder responsibilities

- **Web `app/` and `routes/`:** Route table, global providers, page-level composition, and layouts. Pages coordinate feature components; domain rules do not live in route files.
- **Web `features/`:** Admin capabilities grouped by product area. Each feature owns its API functions and focused components, avoiding a giant global components directory.
- **Web `templates/cafe/`:** Public cafe rendering components, distinct from the dashboard/editor. Later templates can add sibling folders without mixing template presentation into admin UI.
- **Web `components/ui/`:** Small reusable primitives/design-system components. `feedback/` contains shared loading, empty, and error presentations.
- **API `routes/`:** Express path/method composition and middleware attachment only.
- **API `modules/`:** Domain-specific controller, service, repository, and validation. Start with only modules needed for the MVP; create a folder when it has real code rather than scaffolding every future domain.
- **API `database/`:** PostgreSQL pool and transaction helpers. SQL statements live in repositories or focused query files rather than controllers/services.
- **API middleware/errors/logging/config:** Cross-cutting request handling, safe errors, validated environment settings, and redacted structured logs.
- **`packages/contracts/`:** Stable request/response DTOs and validation contracts, only when both client and server benefit from the same contract. Do not export database row types as API contracts.
- **`database/migrations/`:** Ordered, explicit SQL migration history; `scripts/` for deliberate operational tasks such as initial-admin provisioning. Never run scripts implicitly during app startup.
- **`docs/`:** Setup, architecture, API, and decision records. Keep the root README as a short entry point.

## 3. Code organization conventions

### Naming

- Folders: lowercase `kebab-case` where multiple words are needed (`website-settings/`). Keep domain module names simple and plural/singular consistently.
- React components and component files: `PascalCase.tsx` (`WebsiteCard.tsx`). React hooks start with `use` (`useWebsites.ts`).
- Non-component TypeScript files: `camelCase.ts` (`websiteService.ts`, `requireSession.ts`). Tests, when introduced, use `*.test.ts` or `*.test.tsx` beside the unit or in a nearby `__tests__/` folder; choose one pattern consistently.
- TypeScript types/interfaces: `PascalCase`; use descriptive nouns (`WebsiteSummary`, `PublishWebsiteRequest`). Prefer `type` for unions/compositions and `interface` for extensible object contracts; do not add `I` prefixes.
- Functions and variables: `camelCase`; constants use `UPPER_SNAKE_CASE` only for true module-level constants, otherwise `camelCase`.
- API paths: lowercase plural resource names, kebab-case segments, no verbs in collection paths where HTTP methods express the action. Use explicit action subroutes for operations such as `POST /websites/:websiteId/publish` when a resource method is not clear.
- PostgreSQL: lowercase `snake_case`; plural table names; `snake_case` columns; explicit names for constraints/indexes when needed. UUID primary key column is `id`; foreign keys are `<entity>_id`.
- Environment variables: uppercase `SCREAMING_SNAKE_CASE` (for example `DATABASE_URL`, `SESSION_SECRET`). Never commit real secrets.

### Imports

Group imports in this order: Node/external packages, shared workspace contracts, application absolute aliases (if configured), then relative imports. Separate groups with a blank line. Avoid deep cross-feature imports; expose a small feature/module entry point when reuse becomes necessary. Keep aliases few and configure them consistently in TypeScript, Vite, and runtime tooling.

## 4. Frontend architecture

### Routes and features

Keep dashboard routes under the appropriate authentication boundary. Organize pages by user task (overview, website list/create/edit, preview), with website-specific UI and calls in the websites/editor/publishing features. Administrator and customer authentication are separate. Platform administrators retain platform-wide access; customer website access comes only from membership checks, and must not be inferred from a platform role.

Public `/site/:slug` uses a public layout and template renderer, with no admin shell or session requirement for published content. The route obtains the published page model through the public delivery path, checks backend lifecycle state, and renders the cafe template. Expired sites receive the branded suspension response; drafts are served only through authenticated/authorized preview. Avoid reusing admin page components as public template components.

Use Vite client and SSR builds. Express remains the public HTTP entry point for `/site/:slug`; it resolves the slug from the current published version, checks publication/lifecycle, retrieves the immutable snapshot, determines the HTTP status, then passes validated published content to a React renderer in the web workspace. The renderer only renders the registered code template and page metadata; it does not query PostgreSQL or implement business logic. Admin and customer authentication routes are separate; website management authorizes admins explicitly and customer users through `website_memberships`. Produce both client and SSR build outputs; production Express loads the SSR output and serves client assets. Publishing changes database state and never requires rebuilding or redeploying the platform. Public HTML uses no-store; fingerprinted assets can use immutable caching. The current lifecycle codes are documented in `API_ARCHITECTURE.md`. Prefer ordinary non-streaming SSR; streaming is not required for MVP. Use React metadata support where appropriate. Hosting provider remains undecided.

### Reusable template components

Each template has a stable identifier/revision and accepts validated published content from Express rather than fetching arbitrary data or embedding admin state. The cafe renderer can compose sections (hero, menu, about, gallery, hours/location, contact) based on content visibility. Shared primitives may live under web `components/`; template-specific visual components stay in `templates/<template>/`. Keep rendering code separate from saved JSON content and do not interpret database content as executable markup. The renderer has no PostgreSQL access or business logic.

### API calls and authentication state

Use one small Axios-based `apiClient` for `baseURL`, `withCredentials: true`, shared request/response handling, and normalized API errors. Feature API modules call that client and expose domain-level operations; components do not create their own Axios instances or duplicate response parsing. Use browser cookie sessions; never persist session tokens in browser storage. On startup, the auth provider asks the server for current session state. Protected routes show a loading state while session status is unknown, then redirect unauthenticated users to login. The server remains authoritative on every request.

### Loading, empty, and error states

Every list/detail/editor flow should explicitly handle loading, empty (with a useful next action), recoverable request error, and success. Form validation errors should map to fields when possible. Show a safe message and request/reference ID for unexpected failures; do not expose stack traces or raw database errors. Keep retry behavior explicit, especially for publish and draft writes; use draft revision conflicts to ask the user to reload or reconcile instead of silently overwriting.

## 5. Backend architecture and request flow

Use Express with TypeScript and ES modules. Keep the HTTP application factory (`app.ts`) separate from process startup (`server.ts`) so middleware/routes can be assembled and process startup can validate config and begin listening.

```text
HTTP request
  → route (method/path + middleware composition)
  → route-specific checks (public lifecycle/publication or admin session/platform role)
  → request validation
  → controller (HTTP input/output mapping)
  → service (business rules and transaction orchestration)
  → repository (parameterized SQL)
  → PostgreSQL
  → controller response or centralized error handler
```

- **Routes:** Declare path, method, and middleware order. No SQL or business decisions. For public `/site/:slug`, resolve publication/lifecycle and status before rendering; then pass the validated published snapshot to the web renderer.
- **Controllers:** Read validated params/body and authenticated actor from request context; call a service; translate its result to status/response. No SQL and minimal branching.
- **Services:** Apply product rules (slug/lifecycle/publishing authorization semantics), coordinate repositories and transactions, and return domain results. No Express response objects.
- **Repositories:** Own SQL and row mapping. Require website IDs for website-scoped operations; expose narrow methods instead of generic query builders. When participating in `withTransaction`, accept the supplied promise-only query executor, await every query, and pass that same executor through every repository call. Do not acquire a separate pool client, start a nested transaction, or schedule detached transaction work for the same operation. The helper tracks and drains queries started through its executor before transaction completion, but cannot detect work scheduled to start after the callback returns. These are architectural conventions; the executor does not prevent other code from explicitly importing the global pool.
- **Middleware:** Resolve sessions, enforce platform-admin access where required, check customer website membership and role capabilities, validate requests, attach request IDs, and route errors. Keep platform roles and website permissions separate.
- **Validation:** Parse path/query/body before controller use. Shared API schemas may live in contracts if browser and server can use them without coupling; server remains authoritative.
- **Error handling:** Throw/map typed application errors and handle centrally. The current API uses the flat shared envelope `{ "success": false, "code": "VALIDATION_FAILED", "message": "Check the submitted fields.", "details": [], "requestId": "..." }`; `details` is optional. See `packages/contracts/src/apiResponse.ts` and `apps/api/src/middleware/errorHandler.ts`. Log internal detail with a request ID; return stable safe error codes and messages.

## 6. Database conventions

Follow `DATABASE_DESIGN.md`: PostgreSQL, shared schema, UUID identifiers, explicit website scoping, `timestamptz` UTC instants, relational identity/lifecycle fields, JSONB for validated template content/snapshots, and composite constraints where they prevent cross-website references.

- Migration filenames: zero-padded sequence plus short description, e.g. `0001_create_users.sql`, `0002_create_websites.sql`. Apply in order through an explicit migration command/tool; migration runner choice is a setup decision.
- Migrations are forward, reviewed, and never silently run from normal API startup. Any rollback strategy should be documented per migration; destructive down scripts are not assumed safe.
- Use explicit SQL through a small PostgreSQL access layer and focused repositories. Do not introduce an ORM without a demonstrated benefit that outweighs hiding constraints/SQL behavior.
- Parameterize every value. Never interpolate user-controlled values into SQL; allowlist identifiers if dynamic SQL structure is unavoidable.
- Services own transaction boundaries for multi-step operations such as publish, which inserts an immutable version, updates the same-site publication pointer, and records activity atomically. Nested transactions are unsupported. Repository methods participating in a transaction accept and use the supplied promise-only query executor, await each query, and must not acquire another pool connection, start a second transaction, or schedule detached transaction work for that operation. The helper tracks and drains executor-started queries before transaction completion; it cannot detect work scheduled to begin after the callback returns. If callback and tracked-query failures coexist, the callback error remains primary and query errors are retained as secondary errors; if only queries fail, the earliest-started query failure is primary. The query-only executor narrows the capability passed into repositories but is not a security boundary against explicit use of the global pool.
- Normalize DB errors into safe domain errors. Handle expected unique/check/FK conflicts deliberately; never return raw SQL, connection details, or provider messages to clients.
- Store instants as UTC `timestamptz`; use database/application clock consistently for lifecycle comparisons. Keep timestamp serialization in ISO 8601 UTC.
- JSONB content is validated by the application on draft write and again on publish. Validate referenced media belongs to the same website; DB cannot enforce IDs buried in JSONB without normalized reference rows.
- Keep SQL migrations, seed/provisioning scripts, and app runtime credentials/permissions separate. Initial admin provisioning is an explicit operation and must not ship a default password.

## 7. Authentication and security conventions

- Store only password hashes in `users`; session cookie contains an opaque secret, while the server stores its hash and expiry/revocation in `user_sessions`.
- Set session cookies Secure and HttpOnly in production with an appropriate SameSite and CSRF strategy. Configure the shared Axios client with `withCredentials: true`. Never place auth tokens in `localStorage` or activity metadata.
- Centralize session resolution in middleware. Platform administrators have explicit administrative access; customer website-management requests are scoped to `website_memberships` and Owner/Editor/Viewer capabilities. Customer website creation is not exposed; when enabled, create its Owner membership transactionally rather than treating `created_by_user_id` as authorization.
- Scope every website query by `website_id`, enforce object access on the server, and never trust a client-supplied user/owner ID.
- Validate and normalize incoming data; restrict uploads and verify file content. Encode rendered text and do not allow untrusted markup/scripts.
- Keep secrets in environment/secret management; `.env.example` contains names/placeholders only. Validate required configuration on startup and redact secrets from logs.
- Return safe errors and generic login failures; apply rate limiting to authentication and other abuse-sensitive operations. Detailed security controls are implementation work, not introduced by this planning document.

## 8. API conventions

All admin API endpoints are under `/api/v1`. Public rendered websites use `/site/:slug` as approved; public website delivery remains logically separate from admin JSON APIs even if Express serves both.

Representative routes (examples only):

| Method and path | Purpose | Access |
| --- | --- | --- |
| `POST /api/v1/auth/session` | Sign in and establish session cookie | Public, rate-limited |
| `DELETE /api/v1/auth/session` | Revoke current session | Authenticated |
| `GET /api/v1/auth/session` | Return current user/session state | Authenticated |
| `GET /api/v1/websites?limit=20&cursor=...` | List websites | Platform admin |
| `POST /api/v1/websites` | Create website and initial draft | Platform admin |
| `PATCH /api/v1/websites/:websiteId/draft` | Save draft with expected revision | Platform admin (MVP) |
| `POST /api/v1/websites/:websiteId/publish` | Validate and publish a new snapshot | Platform admin (MVP) |
| `GET /api/v1/public/websites/:slug` | Public structured page payload, if used by rendering strategy | Public; backend lifecycle checks |

Conventions:

- Use JSON request/response bodies and ISO 8601 UTC timestamps. Never include password hashes, session secrets, provider credentials, or internal stack traces.
- Successful reads return the requested resource or collection; creation returns `201 Created`; accepted asynchronous operations may return `202`; updates return `200` (or `204` when no body is needed).
- Use `400` for malformed/invalid input, `401` for missing/invalid authentication, `403` for authenticated but unauthorized actors, `404` for missing resources (including resources the actor must not discover), `409` for revision/uniqueness conflicts, and `422` only if the API distinguishes semantically invalid input from malformed input. Use `429` for rate limits and `5xx` for unexpected failures.
- Standard error envelope: `{ "success": false, "message": "Invalid request.", "code": "VALIDATION_FAILED", "requestId": "..." }`. Optional details are safe field-level validation information; production errors do not include stack traces.
- Collections use consistent `limit` plus opaque `cursor` pagination and return `{ "data": [], "page": { "nextCursor": null } }`. Set a server-side maximum limit.
- Validate path, query, and body against contracts before controller logic. Do not infer actor identity or authority from request data.
- Public missing/expired status-code behavior remains an explicit later decision per the approved blueprint/database design; implement the branded suspension response with the agreed status when that decision is made.

## 9. Development tooling proposal

Keep setup minimal and defer exact versions/tool installation to project setup:

- npm workspaces for `apps/*` and `packages/*`; root scripts delegate to workspace scripts.
- TypeScript strict mode, shared base compiler options, and app-specific configs. Use ES modules throughout API runtime; align Node module resolution, emitted extension conventions, and dev runner at setup to avoid TS/runtime mismatch.
- ESLint for static checks and Prettier for formatting, with one root configuration and editor integration. Avoid overlapping stylistic lint rules that conflict with Prettier.
- Example root scripts: `dev` (web + API concurrently), `dev:web`, `dev:api`, `build`, `typecheck`, `lint`, `format:check`, `db:migrate`, and `db:provision-admin`. Define scripts only when their tools/workflows are selected.
- API and web tests live with their workspace (for example `apps/api/src/**/*.test.ts`, `apps/web/src/**/*.test.tsx`); shared contract tests live in `packages/contracts`. Test database configuration is separate from development/production. Testing is future setup work, not created here.
- `.env.example` lists required variable names and safe placeholders. Local secrets belong in an ignored `.env` file; production secrets belong in the selected host's secret manager. Avoid committing credentials.
- Development workflow should start PostgreSQL through a documented local option chosen during setup, then run migrations explicitly, then start web and API. Do not make API startup create schema or seed a default user.
- Build output should be generated into ignored workspace-specific directories; do not commit compiled output.

## 10. Unresolved decisions

1. Concrete production build/packaging details for loading the Vite SSR output and locating/serving Vite client assets from Express.
2. Node.js, TypeScript, Vite, Express, PostgreSQL client, schema-validation, lint, format, test, and migration-runner versions/tools.
3. Whether shared validation schemas can safely run in browser and server bundles, or whether contracts should share only types and keep validation duplicated at boundaries.
4. Exact workspace/package naming and whether npm workspaces meet the chosen deployment/build platform constraints.
5. Development PostgreSQL workflow and test database lifecycle.
6. Final hosting providers/region and their implications for cookie domain, CORS, public rendering, and environment configuration.
7. Public response status codes for missing, unpublished, suspended, and expired sites.

## 11. Final consistency review

- **Blueprint alignment:** Modular monolith, React + Vite client and SSR builds, Express/TypeScript as public entry point and sole data/business logic source, PostgreSQL, `/site/:slug`, SEO-friendly initial HTML, client-rendered admin, server-managed sessions, explicit future-only ownership transfer/export, and backend-enforced expiration are preserved. Initial public HTML is not shared-cached; publishing does not trigger platform builds.
- **Database alignment:** Proposed folders support UUID/shared-schema SQL, explicit migrations, website-scoped repositories, JSONB content with application validation, immutable snapshots, same-site publication integrity, and separate ownership memberships/history.
- **Separation:** Admin routes/layout/features are distinct from public template rendering; API controllers, services, repositories, and middleware have distinct responsibilities.
- **Reuse:** Shared package contains only cross-boundary contracts; domain and database code stay in owning workspaces.
- **Future flexibility:** Template folders and contract/domain boundaries can grow for future templates and client memberships without implementing those features in the MVP.
- **Complexity:** No ORM, microservices, speculative business table, or full future feature scaffolding is required by this proposal.

## 12. Workspace observation

At the time of this Step 3 planning, the workspace contained `TECHNICAL_BLUEPRINT.md` and `DATABASE_DESIGN.md`. There was no package manifest, application source, database/migration folder, repository metadata, or deployment configuration to preserve or reconcile. `PROJECT_STRUCTURE.md` was added as the Step 3 deliverable; all three architecture documents remain in the project root.

## 13. Current template implementation mapping

This section records the current code locations without changing the modular-monolith boundaries described above:

- `packages/contracts/src/cafeTemplate.ts` owns the versioned cafe content schema; `templateRegistry.ts` provides shared IDs, versions, metadata, schema lookup, and initial draft factories.
- `apps/web/src/templates/registry.ts` registers the renderer by stable template ID and version; `apps/web/src/templates/cafe/` contains the React presentation and responsive CSS.
- `apps/api/src/websites/websiteService.ts` initializes new draft records with the registered `cafe` template key/version while retaining compatibility with existing flat legacy drafts.
- `apps/api/src/media/` owns byte inspection, the local `MediaStorage` provider, website media persistence and safe delivery. `apps/api/src/routes/v1/websites.routes.ts` exposes protected content/media endpoints.
- `apps/web/src/routes/WebsiteContentEditorPage.tsx` is the protected structured content editor; it uses shared contracts, anchored editing sections, and the registered café renderer for unsaved and published-snapshot previews. `apps/web/src/templates/cafe/CafePreviewFrame.tsx` isolates that renderer and the public café stylesheet in a sandboxed viewport. `apps/web/src/features/websites/websiteApi.ts` owns browser API calls.
- `apps/api/src/publicSites/` owns public route validation, the database-backed current-published-version resolver, and the injected renderer boundary. It never serves drafts.

Website content remains application-validated JSONB in `website_drafts`; v3 product categories and products are normalized in website-scoped tables by migration 0010. Migration 0011 constrains media filenames, and 0012 adds normalized email uniqueness. Publishing composes product rows into the immutable `website_versions` snapshot and advances the current-version pointer in one transaction. Admin preview uses draft state and is not a public draft route. The v3 café builder supports independent pages, navigation, gallery media, and `/products` listing/detail SSR routes, while v1/v2 snapshots remain readable. Production SSR uses manifest CSS and asset URLs. Durable production object storage and additional templates remain future work.
