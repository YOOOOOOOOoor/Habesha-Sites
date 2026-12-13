# Habesha Sites — Security Architecture

**Status:** Security architecture proposal; implementation status reconciled after Phase 3 Steps 12–16
**Basis:** Approved `TECHNICAL_BLUEPRINT.md`, `DATABASE_DESIGN.md`, `PROJECT_STRUCTURE.md`, and `API_ARCHITECTURE.md`
**Scope:** Security boundaries, current Phase 3 implementation, and remaining requirements. This document does not claim compliance with a security certification or standard.

## 1. Purpose and security objectives

Habesha Sites is a centrally operated website platform. A compromise of the platform could expose administrator credentials, unpublished business content, media, website records, or other tenants' data; alter published pages; or disrupt every hosted site. Security controls must therefore protect confidentiality, integrity, and availability across the browser, Express API, PostgreSQL, future media storage, and deployment infrastructure.

Primary objectives:

- Authenticate platform operators and authorize every protected operation on the server.
- Prevent cross-website access and changes, including through guessed or leaked IDs.
- Keep drafts private and publish only validated immutable snapshots.
- Protect credentials, sessions, database access, provider secrets, and backups.
- Render business content safely and handle public lifecycle states without exposing internal details.
- Limit abuse and resource exhaustion while preserving useful public availability.

The current workspace has security foundations including Helmet, exact configured CORS, request validation, safe error mapping, explicit migration and admin-provisioning target safeguards, administrator and customer credentials, cookie-backed server sessions, platform-admin and customer membership checks, origin/CSRF controls, and database-backed request throttling. Website-scoped media upload/retrieval, actor-attributed activity-event writes, and public database-backed resolution are implemented and covered by tests. Production deployment review, password recovery, email verification, and tenant authorization runtime verification against a configured development database remain incomplete. Test suites exercise fakes/local HTTP by default; gated PostgreSQL and production behavior must be verified against explicitly identified targets. Section 15 distinguishes current controls from future work.

## 2. Trust boundaries and threat model

| Boundary / actor | Trust assumption | Main risks |
| --- | --- | --- |
| Browser and public visitor | Untrusted, even when using the admin UI. Requests and content can be modified. | Forged requests, XSS, CSRF, credential/session theft, abuse, IDOR attempts. |
| Platform administrator | Authorized operator, but credentials and browser session can be compromised. | Account takeover, accidental or malicious cross-site changes, unsafe uploads, publishing errors. |
| Customer website owner/member | Authenticated users with only explicitly granted website permissions. Not a platform administrator. | Access to another tenant, privilege escalation, stale membership after transfer. |
| Express API and React renderer | Trusted application code, but all external input and database content must be treated as untrusted. | Injection, authorization mistakes, unsafe HTML/metadata, error leakage, vulnerable dependencies. |
| PostgreSQL | Source of truth, reached only through controlled application or migration identities. | Credential theft, over-privileged connections, injection, backup exposure, destructive migration. |
| Future media provider | External service with credentials and its own access-control model. | Forged upload callbacks, public/private asset confusion, provider-key leakage, malicious files. |
| Deployment infrastructure | Provider and topology are not selected yet. | Missing TLS, exposed secrets, insecure backups, overly broad network access, unsafe proxy trust. |

Relevant threat scenarios include:

- A user changes a website ID, asset ID, or version ID to access another business (IDOR/cross-tenant access).
- A stolen password or session cookie gives an attacker administrator access.
- A cross-site request causes a cookie-authenticated browser to publish or alter content (CSRF).
- Business text, URLs, or uploaded files contain executable or deceptive content (XSS or malicious media).
- Unsafe SQL construction turns input into a query; an oversized body or repeated requests exhausts resources.
- Error responses, logs, URLs, backups, or frontend bundles reveal credentials or private content.
- An expired, suspended, unpublished, or draft website is served as active public content.

These are design threats, not evidence of a current breach or a claim that any formal threat assessment has been completed.

## Customer authentication and authorization update

Customer accounts use `platform_role = 'client'` and distinct `/api/v1/customer/*` routes. They share the opaque HTTP-only session cookie, hashed session secrets, session expiry/revocation, Argon2id passwords, CSRF token derivation, exact Origin/Referer validation, and database-backed throttling. `/auth/*` remains the administrator interface. Authorization is enforced server-side: website access checks `website_memberships`; inaccessible IDs receive a not-found response. Editors manage content, products/categories, and associated media; only owners may publish, change settings, and manage team; viewers are read-only. Team invitation acceptance requires an active client account whose normalized email matches the invite. Platform administrators cannot act as customer owners through team mutation routes.

Customer-owner suspension is represented by that owner's `users.is_active` state. It blocks the owner's sessions and access to every owned website for all memberships: each website-scoped customer operation must verify that website's owner is active. A team member remains active as a separate user and can continue using websites owned by other active customers. Website lists and customer dashboard website summaries omit sites whose owner is suspended. Platform-admin routes retain their separate authorization and may inspect suspended customers and their websites. Restoring an owner changes only that owner's account flag; it does not reactivate websites, clear lifecycle suspension markers, or bypass subscription, trial, publication, or website-expiry checks.

Website analytics events have a separate existing retention rule: tracking requests periodically delete events older than 13 months. That retention is age-based and independent of account suspension, subscription expiry, website expiry, and website suspension; this lifecycle work does not change it. The lifecycle paths do not delete website, draft, version, media, membership, support, or audit records.

Invitation tokens are random and are looked up only by their SHA-256 hash; since migrations 0083 and 0084 an AES-256-GCM copy encrypted with `CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY` is also stored so administrators can recover an active link. Team invitations expire after seven days and website Owner invitations after 72 hours. Tokens are placed in the invitation URL fragment so browsers do not send the token in HTTP requests. Create/replace and acceptance operations have database-backed per-source throttles that store an HMAC source hash rather than an IP address. Notification APIs scope every read and update by the authenticated customer ID; notification target paths are restricted to `/customer/` routes.

The shared cookie gives the browser one active session credential at a time; logging into another account replaces its cookie, while a prior different-user credential is not revoked by the same-user rotation rule. Registration assigns Free through the database trigger. Website creation reuses the transaction-aware owner assignment service and never treats `created_by_user_id` as authorization. The customer row lock serializes entitlement counts; request fingerprints make retries idempotent. Registration remains origin protected and rate limited; password reset, email verification, MFA, and deployment-level verification remain future work. Migration 0012 adds normalized email uniqueness; migration 0013 adds plan/onboarding state.

Migration 0024 adds a separate customer lifecycle row. Website writes (content, settings, media, catalog, and publishing) require an active paid subscription or a live trial (`customers/customerAccessPolicy.ts`). Accounts awaiting payment, expired or manually deactivated subscriptions, and the 168-hour paid grace state are read-only; self-service accounts awaiting payment can still create a website (only the grace state blocks creation). Ordinary trials are further limited to content, media, catalog, and publishing writes. The legacy `customer_lifecycles.editing_access_enabled` flag from migration 0025 is retained for history but no longer grants write access. Inactive account owners are rejected before website routes, including draft retrieval for the editor's private in-browser preview. That preview renders unsaved/current draft content inside the authenticated editor and does not publish it; public website rendering separately requires the existing account, subscription/trial, website status, expiry, and publication checks. Admin-created credentials are Argon2id hashed and never returned by the provisioning endpoint. Trial grants require an active platform administrator, cannot extend an active trial, last exactly 24 hours, and create immutable audit records. Access checks enforce expiry without a scheduler, and only lifecycle-caused suspensions are automatically undone. Publication submission and approval both verify paid activation or a currently valid admin trial; public serving independently checks lifecycle state and reads immutable snapshots only. Cash payment activation validates the configured price and records payment, audit, assignment, and lifecycle changes transactionally.

## 3. Authentication and password security

Implemented administrator authentication uses Argon2id (19 MiB, 2 iterations, parallelism 1), shared email/password Zod contracts, normalized email, generic failures for unknown/wrong/inactive/non-admin accounts, and an interactive one-time provisioning CLI. Passwords allow 12–128 Unicode code points and at most 512 UTF-8 bytes. Provisioning requires an exact `--confirm-target HOST:PORT/DATABASE` and explicit `DATABASE_TARGET_CLASS`; production additionally requires `--allow-production`. It validates before constructing a pool, displays only the non-secret target, refuses a second platform administrator and normalized email collisions, and does not log the password or hash. The HTTP login endpoint applies database-backed attempt reservation before verifying credentials and returns a generic invalid-credentials response.

Remaining requirements include:

- Verify an account is active and use a modern password hash; the current Argon2id parameters require deployment capacity review.
- Never store or log plaintext passwords. A password hash is not an authentication token and must never be returned to the browser.
- Use generic failure responses for unknown account, incorrect password, or inactive account so login does not disclose account state.
- Continue reviewing rate limits and recovery behavior without enabling account-wide lockout denial of service.
- Establish a new server-managed session after successful verification and rotate/revoke prior sessions as policy requires.
- Require re-authentication or another approved confirmation for sensitive credential or privilege changes.

Password minimum/maximum length, compromised-password screening, password change/reset process, administrator recovery, and any use of a pepper remain open product/security decisions. Do not invent requirements or ship default credentials. Initial administrator provisioning must be a deliberate secured operation, not an implicit startup seed.

## 4. Session and cookie security

The implemented model is a server-side session with a random 256-bit opaque secret in an HTTP-only cookie and only a SHA-256 hash of that secret in `user_sessions`. Session resolution checks expiry, revocation, and active account. Administrator routes additionally require the administrator role; customer endpoints require the client role; website routes additionally check membership capabilities. Logout revokes by hash. Successful login creates a fresh random session secret.

Future session requirements:

- Generate a high-entropy secret with a cryptographically secure random source. The cookie must not encode user IDs, roles, or authorization claims.
- Store only a cryptographic hash of the secret. Look up sessions by the hash and require an active user, non-revoked session, and unexpired server-side record on every protected request.
- Set `HttpOnly`; set `Secure` in production; use a host-only cookie unless a reviewed topology requires otherwise; restrict cookie path where practical.
- `SameSite` is explicit: development/test default to `Lax`; production must explicitly choose `Lax` or `None`. `None` remains `Secure` and is appropriate only for a reviewed cross-site deployment. `SameSite` is defense in depth, not a substitute for CSRF protection.
- Current lifetime is 12 hours absolute and 30 minutes idle; `last_seen_at` is touched at most every 5 minutes. Logout revokes the current session; active/role checks invalidate sessions on each resolution. Password-reset/recovery flows do not yet exist.
- Rotate the session after login and privilege changes to prevent session fixation. Do not reuse a pre-authentication identifier as an authenticated session.
- Never put session secrets or bearer tokens in `localStorage`, `sessionStorage`, URLs, analytics, activity metadata, or logs.

Production uses `__Host-habesha_session`, `Secure`, `Path=/`, no `Domain`, `HttpOnly`, explicit expiry, and configured `SameSite`. Development/test use `habesha_session` without `Secure` for local HTTP. Production origin, TLS termination, reverse-proxy and browser/API topology still require deployment-specific verification.

## 5. Authorization and access control

Platform authority is distinct from website ownership. Platform administrators receive explicit platform-wide authority; customer Owners, Editors, and Viewers receive only the capabilities granted by `website_memberships`; a public visitor receives access only to eligible published output.

Current API mutation protection defaults to requiring an authenticated session and CSRF token for unsafe methods. Health GET routes remain public; admin and customer auth routes have explicit origin/CSRF policies. Website routes preserve platform-admin access and apply per-request membership checks for customers; mutations also require exact Origin validation and the session-bound CSRF token. Team changes are Owner-only, invitation acceptance checks the authenticated customer's email, and public media is restricted to references in an active, unexpired published snapshot. Ownership transfer remains future work. Requirements for future operations:

- Authenticate and authorize each protected request on the server. A hidden button, client route guard, slug, UUID, or unguessable URL is never authorization.
- Centralize session resolution and platform-admin checks in middleware. Keep membership authorization as a separate check from platform role.
- For every website operation, first establish the actor's authority for that exact website, then perform the operation scoped to that website.
- Return a safe `401` for unauthenticated requests. Use `403` or a deliberate non-discovering `404` for denied resources according to the approved API contract; do not reveal another tenant's existence accidentally.
- Keep public routes unauthenticated only for published content after server-side lifecycle/publication checks.

The current role matrix grants Owner and Editor content/media/product access, Owner publishing/settings/team-management access, and Viewer read-only access. Staff are not granted website access by their account role. Customer dashboard and onboarding operate on the authenticated account; plan and usage values come from PostgreSQL. Editors do not receive customer billing, account, team-management, ownership, or onboarding routes. Ownership transfer and future billing/account operations still require feature-specific design. Do not grant site access merely because an account is a client or appears in a request.

## 6. Multi-tenant isolation and data protection

Every future website-owned read and write must be scoped by `website_id`, and the service must verify authorization before relying on that scope. The public slug is a lookup identifier, not an access credential. Internal IDs must not be used as proof of authority.

Illustrative SQL only—not an existing endpoint or repository:

```sql
-- Unsafe: the asset ID alone does not prove website access.
SELECT id, storage_key FROM media_assets WHERE id = $1;

-- Safer after server-side authorization for the requested website.
SELECT id, storage_key
FROM media_assets
WHERE website_id = $1 AND id = $2;
```

Apply the same rule to updates and deletes, including the scope in the mutation predicate and checking the affected-row result. Validate that a published version, draft, membership, media asset, or activity target belongs to the same website. For multi-step publish/transfer operations, use a transaction and database constraints as defense in depth.

Current migrations provide useful relational protections: restrictive foreign keys, one draft per website, at most one owner membership per website (zero is allowed), same-website source-version and published-version composite references, and an immutable website-version trigger. Media and activity rows carry `website_id`. The shared schema has no row-level security policy. JSON asset IDs inside draft/version JSONB cannot be protected by ordinary foreign keys; future services must verify them against the same website or a reviewed normalized reference table must be introduced.

These constraints do not authorize an HTTP request. Website API middleware checks membership for each website-specific request. Customer dashboard queries return membership roles while website-creation plan limits count Owner memberships under the locked customer account. Team mutations require Owner membership; invitation acceptance checks the signed-in customer's email. PostgreSQL row-level security is not a current control; assess it only after application authorization, transaction scoping, and connection-pool behavior are understood.

## 7. Input validation and injection protection

The shared contracts use Zod. The current request middleware can validate body, path parameters, and query values, and the public slug route uses it. Boundary validation is not authorization and does not replace service-level checks.

Future requirements:

- Define schemas for every route and validate/normalize all externally supplied values before controller/service use. Bound string lengths, arrays, numeric ranges, URL schemes, and nested content size.
- Use parameterized PostgreSQL queries for all values. Never concatenate user-controlled values into SQL. Dynamic table, column, or sort identifiers cannot be bound as values; select them only from a strict server-side allowlist.
- Encode text through normal React rendering. Do not use `dangerouslySetInnerHTML`, arbitrary HTML, scripts, component names, or user-provided head markup in the content model.
- Validate URLs and link schemes. The current public schema allows HTTP and HTTPS URLs; decide whether public image/SEO URLs should require HTTPS in production and avoid server-side fetching of arbitrary user URLs (SSRF).
- Keep body and content limits aligned across proxy, Express, validators, database, and media provider.
- Return safe `400` validation details without echoing submitted secrets or sensitive values. Reject malformed JSON and oversized requests with the established flat error envelope.

The API configures `express.json({ limit: "1mb" })` and handles malformed/oversized JSON bodies; media uploads have a separate 5 MiB raw-body limit. Current versioned content is schema-validated before publication and before SSR; React escapes rendered text/attributes, and serialized SSR data is escaped for its HTML attribute. The database-backed resolver uses only the current immutable version and fails closed on invalid snapshots; it never reads drafts.

## 8. CSRF, CORS, and browser security

The API uses Helmet, disables Express's `x-powered-by`, and configures credentialed CORS for one validated exact `CORS_ORIGIN`; production and tests require an explicit origin. The frontend Axios client uses credentials. `SameSite` does not replace CSRF controls. Unsafe API methods require exact Origin validation, with Referer used only if Origin is absent. Authenticated mutation routes also require an `X-CSRF-Token` HMAC token bound to the active session. CORS is not authorization and does not prevent non-browser clients from calling the API.

Current controls and remaining deployment work:

- Preserve the session-bound CSRF token strategy and validate it for every future authenticated mutation.
- Treat `SameSite` as an additional browser control, not the only CSRF defense. Protect login and logout flows as appropriate to the selected design.
- Preserve the exact allowed origin; wildcard origins are invalid. Production configuration fails closed rather than silently using the localhost development default.
- Keep `Access-Control-Allow-Credentials` behavior limited to the reviewed frontend origin and required methods/headers.
- Review Helmet defaults and the explicit CSP for production SSR, Vite assets, images, fonts, and any approved external providers. Keep `script-src` restrictive and avoid inline script exceptions where possible.
- Preserve clickjacking protection with an explicit, reviewed `frame-ancestors`/frame policy. Do not allow framing unless there is an approved product requirement.

Production deployment must verify the chosen same-origin or cross-origin topology, TLS termination, CORS/credentials behavior, trusted proxy CIDRs, and browser cookie delivery. The local Vite proxy is development-only and does not establish a production topology.

## 9. File upload and media security

The current implementation provides website-scoped admin upload/list/read/delete routes and a `MediaStorage` interface with a local filesystem implementation configured by `MEDIA_STORAGE_DIR`. Uploads accept JPEG/PNG only, up to 5 MiB, with dimensions no larger than 6000 pixels per side or 25 megapixels total. Signatures and encoded structure are inspected; SVG and animated PNG are rejected. Generated UUID filenames, exclusive writes, and a strict storage-key allowlist avoid user-controlled filesystem paths. Binary content stays outside PostgreSQL; `media_assets` stores metadata and generated keys.

Draft updates validate the full shared content contract and verify each `/media/:uuid` reference belongs to the same website within the revision-checked transaction. Admin image reads are authenticated and private/no-store. Public `/media/:assetId` reads require the current published snapshot to reference the asset and the site to be active and unexpired; draft assets are not publicly retrievable. Deletion is blocked while referenced by the current draft or publication. Upload metadata and activity events are inserted transactionally; failed metadata insertion removes the newly written file.

Limitations: local filesystem storage is not production object storage. Production must configure persistent private storage or replace the provider, protect and back up the directory, monitor capacity, and define orphan-file cleanup. Full image decoding/re-encoding, malware scanning, metadata stripping, upload-specific rate limiting, remote image fetching, and orphan reconciliation are not implemented. The SQL MIME check permits more types than the API currently accepts; the API allowlist is JPEG/PNG. Arbitrary CSS, HTML, and JavaScript are not accepted by the content contract.

## 10. Rate limiting and abuse prevention

Login abuse control is implemented with PostgreSQL-backed attempt records in migration `0009`. Each attempt uses HMACed normalized account and source identifiers, a per-source advisory transaction lock, a rolling 15-minute window, a limit of 5 per account/source pair and 30 per source, and cleanup of records older than 24 hours. Successful login clears the matching account/source attempts. The design avoids permanent account lockout and coordinates across API instances sharing the database. The table migration must be applied before login is operational against a database; real PostgreSQL concurrency behavior remains unverified unless the gated integration test runs.

Before public launch, design configurable controls for:

- Login and credential recovery attempts, with account- and source-aware treatment that avoids easy lockout denial of service.
- Public routes and any future public JSON endpoints.
- Website creation, publishing, preview generation, and media upload operations.
- Request body size, concurrent work, database pool pressure, image decoding, and other resource-intensive operations.

The current login thresholds are initial implementation values and need operational review against workload and deployment needs. Login limits return `429` with `Retry-After`; no equivalent limits exist yet for public routes or uploads. Express proxy trust is disabled unless explicit `TRUSTED_PROXY_CIDRS` are configured; forwarded headers must not be trusted by default.

## 11. Secrets, environment, and infrastructure security

Current configuration loads root `.env`, validates values at startup, and keeps `.env` ignored while `.env.example` contains placeholders. `DATABASE_URL` is optional for liveness and is used only when a lazy database pool is requested. `SESSION_SECRET` is required in production (minimum 32 UTF-8 bytes), keys login-limit identifier HMACs, and must be shared/stable across API instances; rotation changes identifiers and effectively resets existing limiter grouping. `AUTH_COOKIE_SAME_SITE` is required in production; `TRUSTED_PROXY_CIDRS` is an optional explicit proxy allowlist. No frontend secret should use a `VITE_` variable: Vite-exposed values are bundled for browser access.

Future requirements:

- Keep credentials out of source, browser bundles, command history, URLs, diagnostics, and test fixtures. Use local ignored environment files and the selected provider's secret manager in hosted environments. Rotate secrets after exposure.
- Use HTTPS for all production browser/API traffic. Configure PostgreSQL transport encryption and certificate verification when connecting to a remote database; current API pool options do not explicitly establish a TLS policy.
- Use distinct least-privilege identities for API runtime and migrations. The runtime identity should not have schema-owner/superuser privileges; migration authority should be separately controlled.
- Restrict database network access, disable public access unless specifically required, protect backups and restore artifacts, and test restore procedures before launch.
- Keep development, disposable test, and production databases and credentials separate. Tests must never default to a shared or production target.
- Keep migrations explicit and review SQL before application. The migration runner requires a matching target confirmation and explicit `DATABASE_TARGET_CLASS`; production writes also require `--allow-production`. Classification is an operator declaration, not independent identification, so verify the real database identity out of band. The runner does not replace backup/restore review or database least privilege.
- Maintain the lockfile, review dependency updates and advisories, and protect CI/deployment credentials with least privilege. No automated dependency scanning or hosting security configuration is established by this document.

Do not place `DATABASE_URL`, `SESSION_SECRET`, media credentials, or other secrets in frontend environment variables or response content.

## 12. Error handling, logging, and information disclosure

Follow the canonical flat envelopes in `API_ARCHITECTURE.md`. The backend attaches a random request ID and returns it in `X-Request-Id`; error JSON may also contain `requestId`. Database mappings expose generic messages. Diagnostics are allowlisted to request ID, status, code, category, and verified SQLSTATE; logger failure is caught. A developer-created `ApiError` message is returned as written, so every such message must be public-safe.

Future logging and audit requirements:

- Never log passwords, password hashes, session secrets, cookies, authorization headers, connection strings, provider credentials, raw request bodies, SQL parameter values, or raw sensitive provider/database errors.
- Do not put secrets or private content in URLs, query strings, referrers, analytics, or user-visible errors.
- Keep security and administrative activity events limited to allowlisted metadata. Record actor, target website, action, and time without copying full drafts, credentials, or tokens.
- Restrict access to logs and audit records, define retention, and avoid logging public visitor data that is not operationally necessary.
- Return stable codes, safe messages, and request IDs; never return stack traces, SQL, schema/constraint internals, filesystem paths, or provider response bodies.

Current logging is limited: centralized error diagnostics use the allowlist, and the pool emits a fixed idle-client error message. Website create/status, content updates, and media upload/delete write actor-attributed activity events without content snapshots. Authentication audit-event writing and security monitoring are not implemented.

## 13. Public website security

Express must remain the only authority for publication, lifecycle, and data access. Public rendering should receive only validated content from the current published version after server-side checks for publication, administrative suspension, and expiry. Drafts and preview data must require a separately designed authenticated/authorized path and must never be served from `/site/:slug`.

The public slug is not a credential. Do not reveal internal IDs, draft state, membership data, or diagnostic details in HTML. Render text through React's normal escaping; do not treat database content as executable markup. Validate SEO fields and link/image URLs before rendering. Apply lifecycle rules before invoking the renderer, use deliberate status responses, and mark suspension/error pages `noindex` where appropriate. Public website HTML uses `no-store`; `/media/:assetId` also uses `no-store` because access depends on the current published snapshot and account/site lifecycle, which must be rechecked on each request. Never shared-cache private previews. Define public asset policy so private or cross-website assets cannot be exposed by guessing a storage key.

The public SSR service defaults to a database-backed resolver that selects only the current immutable website version and applies suspension/expiry checks before rendering; it never reads a draft. Admin website management includes content editing, media, publication status, and publish routes. Publishing accepts a saved revision rather than browser content, validates the registered template and referenced website-owned local media, and transactionally appends an immutable version, advances the pointer, and writes an actor-attributed event. The administrator's unsaved live preview remains private to the authenticated editor.

## 14. Security testing strategy

Tests must prove controls at the boundary where they operate. Use unit tests for deterministic policy helpers, API integration tests for HTTP/session/authorization behavior, and real disposable-PostgreSQL integration tests for database constraints and repository isolation. Fake-client tests do not establish PostgreSQL behavior.

Future test coverage should include:

- Unauthenticated and unauthorized access to every protected operation, including guessed IDs and role tampering.
- Session cookie flags, rotation, expiry, logout/revocation, disabled accounts, and fixation/theft scenarios.
- CSRF tokens and rejected origins for state-changing cookie-authenticated requests; production CORS allowlisting and credential behavior.
- Cross-website reads, writes, deletes, media association, version selection, and publishing, with both application authorization and database constraints exercised.
- Validation boundaries, SQL injection attempts against parameterized repositories, XSS payloads in text/SEO fields, and safe SSR output.
- Upload size/type/signature/dimension failures, malformed files, unauthorized site association, and cleanup behavior.
- Configured rate limits, `429` responses, and multi-instance limiter behavior if applicable.
- Sensitive-data non-disclosure in success/error responses, logs, request IDs, and browser assets.
- Public draft isolation and lifecycle behavior for missing, unpublished, suspended, expired, and published websites.

Use a clearly identified disposable test database only after explicit authorization and identity verification. Never run security tests against production or a shared database. Keep test credentials separate and ensure cleanup cannot target unrelated data.

## 15. Current implementation versus required future work

| Security area | Current implementation | Required future work |
| --- | --- | --- |
| HTTP headers | Helmet is used; Express `x-powered-by` is disabled; `connect-src` is explicitly configured. | Review full production CSP, framing policy, external asset origins, and HTTPS/proxy behavior. |
| CORS | Credentialed CORS allows one validated exact origin; production/tests fail closed when absent or invalid. | Verify actual production origin, topology, TLS, and browser preflight behavior. CORS is not authorization. |
| Authentication/passwords | Argon2id verification/provisioning, shared validation, generic failure, and active-admin checks exist. | Recovery/change, breached-password screening, pepper decision, and operational review. |
| Sessions/cookies | 256-bit opaque sessions, hash-only persistence, 12-hour absolute/30-minute idle expiry, 5-minute touch cadence, logout revocation, `HttpOnly`, explicit `SameSite`, and production `__Host-`/`Secure` cookie exist. | Run real PostgreSQL integration; verify production browser/TLS/proxy topology and credential lifecycle revocation policy. |
| Authorization | Admin routes require an active admin session; customer website routes require an active customer session plus membership capability; unsafe mutations also require Origin and session-bound CSRF checks. Health GET remains public. | Preserve Owner-only team management and add authorization for future billing/account resources and ownership transfer. |
| Tenant isolation | Schema has website IDs, restrictive FKs, same-site version references, and owner uniqueness. No application repositories or RLS exist; JSON asset references need application checks. | Scope every operation by website ID, verify actor access, validate JSON asset references, and assess RLS only after design. |
| Validation/injection | Shared Zod contracts validate café drafts and image references; API verifies website ownership, body limits are applied, and transaction SQL is parameterized. | Preserve validation for future formats/routes and test real query behavior on an isolated database. |
| Output safety | Café content is rendered through React text/attribute handling; the editor accepts bounded text and structured URL/image fields, not arbitrary markup or scripts. | Continue validating rendered fields and URLs; prohibit raw user HTML/scripts. |
| CSRF | Unsafe methods require exact allowed Origin (Referer fallback only if Origin is absent); authenticated mutations require a session-bound token in `X-CSRF-Token`. Login/logout policies are explicit. | Test actual browsers/proxies and ensure every newly added public mutation gets an intentional policy. |
| Upload/media | Admin local-storage upload, byte-structure checks, size/dimension bounds, website-scoped references, protected admin reads, and published-reference-gated public delivery exist. | Production durable storage/backups, full decode/re-encode, malware scanning, upload rate limits, and orphan cleanup remain. |
| Abuse controls | Login limiter is database-backed, 5 per normalized account/source pair and 30 per source in 15 minutes; stale rows are pruned after 24 hours. | Apply migration `0009`; run isolated PostgreSQL concurrency tests; design public/upload/resource limits. |
| Secrets/infrastructure | `.env` is ignored; `.env.example` uses placeholders; DB URL is loaded server-side. Migrations require explicit command, confirmation, classification, and production flag. | Secret manager, HTTPS, DB TLS/network policy, least privilege, protected backups, environment separation, dependency/deployment controls. |
| Errors/logging | Request IDs, flat safe envelopes, generic DB mapping, allowlisted error diagnostics, and guarded logger exist. | Keep all application error messages safe; implement protected audit events, log access/retention, and security monitoring. |
| Publishing/public sites | Immutable versions, a mutation-blocking SQL trigger, same-site version constraints, saved-revision publishing, transactional pointer/activity updates, snapshot-only database resolution, server lifecycle enforcement, draft isolation, and validated SSR exist. | Production media durability/backups, final public status refinements, sitemap/canonical policy, and operational verification remain.
| Security tests | Fake-client and local HTTP tests cover auth/session/cookie/CSRF/origin/limiter policy. A target-gated PostgreSQL auth suite exists. | Run that suite against the isolated test database after migration `0009`; add tenant/upload tests with those features. |

Database constraints are defense in depth, not proof that application authorization exists. A migration file is not evidence that it has been applied, and fake-client tests do not establish PostgreSQL behavior.

## 16. Open security decisions

| Decision | Options / trade-offs | Why it matters | Finalize during |
| --- | --- | --- | --- |
| Password hashing and account policy | Argon2id parameters and length limits are implemented. Compromised-password checks, reset/recovery, and pepper remain undecided. | Credential theft resistance and safe operator recovery. | Before production credential operations. |
| Initial admin provisioning and recovery | Controlled CLI/setup action, provider-managed secret injection, or another reviewed one-time process; no committed/default password. | Prevents default-account takeover and defines recovery ownership. | Project setup/security implementation design. |
| Session lifetime and rotation | Current 12-hour absolute, 30-minute idle, 5-minute touch, and login rotation policy are implemented. Revocation on future password/privilege change needs a defined workflow. | Balances theft window, operator usability, and incident response. | Before adding credential-change features. |
| Cookie and CSRF topology | `Lax`/`None`, host-only cookie, session-bound HMAC token, and Origin/Referer policy are implemented; actual same-origin/cross-origin deployment still needs selection. | Browser cookie delivery and CSRF exposure depend on actual hosting topology. | Deployment planning before production. |
| Production origins and proxy trust | Exact origin and opt-in CIDR proxy list are implemented. The actual web/API origin, TLS termination, proxy CIDRs, and forwarded client IP policy remain deployment decisions. | Affects CORS, secure cookies, rate limiting, and URL generation. | Hosting/deployment planning before production. |
| Authorization denial policy | Customer website routes use non-discovering `404` for missing membership/capability; non-website administrative denial uses `403`. | Prevents resource disclosure and accidental over-permission. | Review as new resource types and team operations are designed. |
| Tenant database defense | Application-only checks initially; consider PostgreSQL RLS or normalized content-asset references later. | JSONB references and pooled connections complicate database-enforced tenant policy. | Repository/schema feature design after access model is implemented. |
| Upload provider and exposure | Provider and direct/signed upload vs API-proxied upload; public vs private assets; final allowed formats and limits. | Determines credential placement, validation, malware/resource risks, and asset privacy. | Media feature and deployment design. |
| Rate-limit thresholds and storage | Login uses PostgreSQL shared storage with initial fixed thresholds; broader route limits and load-based threshold review remain open. | Limits affect user experience and availability. | Load/deployment planning. |
| Database TLS, roles, backups | Provider TLS requirements, CA verification, runtime/migration role split, backup encryption/access/retention. | Protects the source of truth and limits impact of compromised credentials. | Database/deployment security review before production. |
| Audit and security-log retention | Which actions/events, metadata allowlist, retention, access, alerting, and incident response ownership. | Activity history can contain sensitive operational information and must be useful without becoming a data leak. | Step 6 operations guidance and feature design. |
| Public status and image URL policy | Confirm the recommended branded `404`/`503` behavior; require HTTPS for public metadata/images or allow HTTP in limited contexts. | Consistent visitor behavior, privacy, mixed-content safety, and SEO. | Public API/template feature design. |

## 17. Security architecture rules

1. Treat every browser request, public visitor, stored content field, uploaded file, and provider callback as untrusted until validated.
2. Authenticate and authorize every protected operation on the server. Never use UI visibility, IDs, slugs, or CORS as access control.
3. Keep platform administrator authority separate from website ownership and membership.
4. Scope every website-owned query and mutation to `website_id`, and verify actor authorization for the same website.
5. Use the shared Zod contracts at API boundaries, but treat validation and authorization as separate controls.
6. Use parameterized SQL and allowlists for dynamic identifiers. Do not introduce an ORM or interpolate user values into SQL.
7. Store only password hashes and session-secret hashes. Keep tokens out of browser storage, URLs, logs, and activity metadata.
8. Keep cookie-authenticated mutations behind active sessions, session-bound CSRF, and exact-origin checks; test each new route at its boundary.
9. Render validated published snapshots only. Never expose drafts through public routes; keep SQL and business/lifecycle authorization out of React rendering code.
10. Treat database constraints as defense in depth, not as a replacement for application checks. Validate JSON media references against the owning website.
11. Verify upload bytes and resource dimensions, not just filename or declared MIME type; generate storage keys and protect provider secrets.
12. Return the canonical flat error envelope with safe messages. Never expose stack traces, SQL, parameters, credentials, raw provider errors, or internal causes.
13. Log only necessary allowlisted diagnostics; restrict audit/log access and define retention before production.
14. Keep migrations explicit. Verify actual database identity and backups before any authorized write; operator classification alone is not independent target verification.
15. Separate development, test, and production credentials and databases. Security tests must use isolated disposable resources.
16. Do not claim a control is implemented because it is documented, a dependency is installed, or a schema column/constraint exists. Verify source and tests.
17. This architecture does not authorize unimplemented features. Finalize remaining controls with the relevant feature and deployment design and verify actual implementation/test evidence.

Phase 3 authentication controls are implemented in source and covered by fake-client/local HTTP tests. The isolated PostgreSQL auth suite was previously reported as passing all three tests; that historical result is limited to the isolated database and does not establish production behavior. Production deployment configuration remains open. This document does not mark the full product security program complete.
