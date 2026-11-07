# Habesha Sites — Security Architecture

**Status:** Phase 1, Step 5 proposal for human review
**Basis:** Approved `TECHNICAL_BLUEPRINT.md`, `DATABASE_DESIGN.md`, `PROJECT_STRUCTURE.md`, and `API_ARCHITECTURE.md`
**Scope:** Security boundaries and requirements for current and future work. This proposal does not authorize implementation or claim compliance with a security certification or standard.

## 1. Purpose and security objectives

Habesha Sites is a centrally operated website platform. A compromise of the platform could expose administrator credentials, unpublished business content, media, website records, or other tenants' data; alter published pages; or disrupt every hosted site. Security controls must therefore protect confidentiality, integrity, and availability across the browser, Express API, PostgreSQL, future media storage, and deployment infrastructure.

Primary objectives:

- Authenticate platform operators and authorize every protected operation on the server.
- Prevent cross-website access and changes, including through guessed or leaked IDs.
- Keep drafts private and publish only validated immutable snapshots.
- Protect credentials, sessions, database access, provider secrets, and backups.
- Render business content safely and handle public lifecycle states without exposing internal details.
- Limit abuse and resource exhaustion while preserving useful public availability.

The current workspace has a few security foundations—Helmet, a configured CORS origin, request validation, safe error mapping, database constraints, and explicit migration safeguards—but it does not yet have a complete authentication, authorization, tenant-access, upload, or monitoring system. Requirements in this document are future controls unless explicitly described as current in Section 15.

## 2. Trust boundaries and threat model

| Boundary / actor | Trust assumption | Main risks |
| --- | --- | --- |
| Browser and public visitor | Untrusted, even when using the admin UI. Requests and content can be modified. | Forged requests, XSS, CSRF, credential/session theft, abuse, IDOR attempts. |
| Platform administrator | Authorized operator, but credentials and browser session can be compromised. | Account takeover, accidental or malicious cross-site changes, unsafe uploads, publishing errors. |
| Future website owner/member | Authenticated users with only explicitly granted website permissions. Not a platform administrator. | Access to another tenant, privilege escalation, stale membership after transfer. |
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

## 3. Authentication and password security — planned

Authentication is not implemented. Future administrator login must:

- Verify an account is active and use a modern password hash. Argon2id is the preferred candidate; select parameters and any alternative during implementation based on maintained libraries and deployment capacity.
- Never store or log plaintext passwords. A password hash is not an authentication token and must never be returned to the browser.
- Use generic failure responses for unknown account, incorrect password, or inactive account so login does not disclose account state.
- Rate-limit login attempts and apply a deliberate delay/lockout policy without making account-lockout denial of service easy.
- Establish a new server-managed session after successful verification and rotate/revoke prior sessions as policy requires.
- Require re-authentication or another approved confirmation for sensitive credential or privilege changes.

Password minimum/maximum length, compromised-password screening, password change/reset process, administrator recovery, and any use of a pepper remain open product/security decisions. Do not invent requirements or ship default credentials. Initial administrator provisioning must be a deliberate secured operation, not an implicit startup seed.

## 4. Session and cookie security — planned

The approved model is a server-side session with an opaque, cryptographically random secret in a cookie and only a cryptographic hash of that secret in `user_sessions`. The migration provides a `secret_hash`, expiry, optional last-seen time, and revocation timestamp; no session issuance or verification code currently exists.

Future session requirements:

- Generate a high-entropy secret with a cryptographically secure random source. The cookie must not encode user IDs, roles, or authorization claims.
- Store only a cryptographic hash of the secret. Look up sessions by the hash and require an active user, non-revoked session, and unexpired server-side record on every protected request.
- Set `HttpOnly`; set `Secure` in production; use a host-only cookie unless a reviewed topology requires otherwise; restrict cookie path where practical.
- Choose `SameSite` based on the deployed frontend/API relationship. `SameSite` is defense in depth, not a substitute for CSRF protection on state-changing requests.
- Set a deliberate browser cookie expiry and enforce absolute and, if selected, idle expiry on the server. Revoke on logout, account deactivation, password reset/change, and privilege changes as policy requires.
- Rotate the session after login and privilege changes to prevent session fixation. Do not reuse a pre-authentication identifier as an authenticated session.
- Never put session secrets or bearer tokens in `localStorage`, `sessionStorage`, URLs, analytics, activity metadata, or logs.

The cookie name, lifetime, idle policy, rotation behavior, `SameSite`, cookie domain, CORS origins, and topology are not finalized. If the frontend and API are cross-site, `SameSite=None; Secure` may be required and increases the importance of explicit CSRF defenses. Keep these as deployment decisions rather than assuming a same-origin setup.

## 5. Authorization and access control — planned

The MVP starts with one platform administrator. Platform authority is distinct from website ownership. Future website owners and editors receive only explicit membership permissions; a public visitor receives access only to eligible published output.

Requirements:

- Authenticate and authorize each protected request on the server. A hidden button, client route guard, slug, UUID, or unguessable URL is never authorization.
- Centralize session resolution and platform-admin checks in middleware. Keep future membership authorization as a separate check from platform role.
- For every website operation, first establish the actor's authority for that exact website, then perform the operation scoped to that website.
- Return a safe `401` for unauthenticated requests. Use `403` or a deliberate non-discovering `404` for denied resources according to the approved API contract; do not reveal another tenant's existence accidentally.
- Keep public routes unauthenticated only for published content after server-side lifecycle/publication checks.

No complete role matrix is defined here. Staff roles, client access, website editor/viewer permissions, ownership transfer, and transfer acceptance require feature-specific design and approval. Do not grant site access merely because an account is a client or appears in a request.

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

These constraints do not authorize an HTTP request. There are no website-scoped application repositories or membership checks yet. PostgreSQL row-level security is not a current control; assess it only after application authorization, transaction scoping, and connection-pool behavior are understood.

## 7. Input validation and injection protection

The shared contracts use Zod. The current request middleware can validate body, path parameters, and query values, and the public slug route uses it. Boundary validation is not authorization and does not replace service-level checks.

Future requirements:

- Define schemas for every route and validate/normalize all externally supplied values before controller/service use. Bound string lengths, arrays, numeric ranges, URL schemes, and nested content size.
- Use parameterized PostgreSQL queries for all values. Never concatenate user-controlled values into SQL. Dynamic table, column, or sort identifiers cannot be bound as values; select them only from a strict server-side allowlist.
- Encode text through normal React rendering. Do not use `dangerouslySetInnerHTML`, arbitrary HTML, scripts, component names, or user-provided head markup in the content model.
- Validate URLs and link schemes. The current public schema allows HTTP and HTTPS URLs; decide whether public image/SEO URLs should require HTTPS in production and avoid server-side fetching of arbitrary user URLs (SSRF).
- Keep body and content limits aligned across proxy, Express, validators, database, and media provider.
- Return safe `400` validation details without echoing submitted secrets or sensitive values. Reject malformed JSON and oversized requests with the established flat error envelope.

The API currently configures `express.json({ limit: "1mb" })` and handles malformed/oversized bodies. The current SSR fixture uses React-rendered text and escapes serialized data placed in an HTML attribute. These are limited foundations, not proof that a future full content schema or all rendered fields are safe.

## 8. CSRF, CORS, and browser security

The API currently uses Helmet, disables Express's `x-powered-by`, and configures CORS for one environment-specified origin with credentials. `CORS_ORIGIN` defaults to `http://localhost:5173`; the frontend Axios client sets `withCredentials: true`. There are no authentication cookies or CSRF controls today. CORS is not an authorization mechanism and does not prevent non-browser clients from calling the API.

Before enabling cookie-authenticated state changes:

- Select a CSRF strategy appropriate to the deployment (for example, a synchronizer token or a carefully designed double-submit token), and validate `Origin` and, where appropriate, `Referer` for unsafe methods.
- Treat `SameSite` as an additional browser control, not the only CSRF defense. Protect login and logout flows as appropriate to the selected design.
- Configure exact allowed origins; never use wildcard origins with credentialed requests. Make production configuration fail closed rather than silently using the localhost development default.
- Keep `Access-Control-Allow-Credentials` behavior limited to the reviewed frontend origin and required methods/headers.
- Review Helmet defaults and the explicit CSP for production SSR, Vite assets, images, fonts, and any approved external providers. Keep `script-src` restrictive and avoid inline script exceptions where possible.
- Preserve clickjacking protection with an explicit, reviewed `frame-ancestors`/frame policy. Do not allow framing unless there is an approved product requirement.

The final cookie domain, SameSite setting, CSRF mechanism, CORS origin list, proxy/TLS termination, and content policy depend on the hosting topology, which is undecided. The current development CORS setting is not evidence of production readiness.

## 9. File upload and media security — planned

There is no upload route, upload validator, media service/provider, or Cloudinary integration. The media table allows declared types `image/jpeg`, `image/png`, `image/webp`, and `image/avif`; the SQL check validates only the stored MIME label and does not prove the bytes match it.

Future upload controls must:

- Authenticate and authorize the operation for the target website before issuing upload permission.
- Set configurable request/file size, pixel dimensions, decoded-resource, and upload-rate limits. Reject malformed or polyglot files and validate file signatures/content with a maintained image parser, not only the browser MIME header or extension.
- Decide the allowed image formats and keep application validation consistent with the database check. Do not permit SVG or other active content without a specific reviewed sanitization and serving policy.
- Generate storage keys on the server/provider; never use a user-supplied filename as a filesystem path or object key. Sanitize filenames retained only for display/audit.
- Keep provider credentials server-side. If direct-to-provider upload is chosen, issue short-lived, narrowly scoped signed authorization and verify resulting asset metadata before associating it with a site.
- Verify website ownership for every content-to-asset association. Do not let an asset ID from another tenant cross into a draft or published version.
- Define public/private delivery, cache, abandoned-upload cleanup, and deletion/retention behavior. Expiring a website must not silently delete its assets.
- Avoid fetching arbitrary remote image URLs from the API. If remote import is later required, design explicit SSRF defenses and destination restrictions.

The media provider and upload topology remain undecided. Do not claim that Cloudinary or any signed-upload protection exists.

## 10. Rate limiting and abuse prevention — planned

No rate-limiting middleware or abuse controls are installed. Before public launch, design configurable controls for:

- Login and credential recovery attempts, with account- and source-aware treatment that avoids easy lockout denial of service.
- Public routes and any future public JSON endpoints.
- Website creation, publishing, preview generation, and media upload operations.
- Request body size, concurrent work, database pool pressure, image decoding, and other resource-intensive operations.

Choose limits from measured workload and product requirements rather than hard-coding arbitrary values in this architecture. Return `429` using the canonical flat API error envelope and a suitable retry signal when appropriate. In-memory counters are process-local and do not coordinate multiple API instances; production multi-instance deployments need a shared limiter store or an equivalent edge/provider control. Ensure proxy IP forwarding is trusted only when the deployment proxy is explicitly configured.

## 11. Secrets, environment, and infrastructure security

Current configuration loads the root `.env`, validates selected values at startup, and keeps `.env` ignored while `.env.example` contains placeholders. `DATABASE_URL` is optional for liveness and is used only when the lazy database pool is requested. No frontend secret should use a `VITE_` variable: Vite-exposed variables are bundled for browser access. The current source has no session secret consumer.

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

Current logging is limited: centralized error diagnostics use the allowlist, and the pool emits a fixed idle-client error message. The activity table exists in the schema, but application audit-event writing and security monitoring are not implemented.

## 13. Public website security

Express must remain the only authority for publication, lifecycle, and data access. Public rendering should receive only validated content from the current published version after server-side checks for publication, administrative suspension, and expiry. Drafts and preview data must require a separately designed authenticated/authorized path and must never be served from `/site/:slug`.

The public slug is not a credential. Do not reveal internal IDs, draft state, membership data, or diagnostic details in HTML. Render text through React's normal escaping; do not treat database content as executable markup. Validate SEO fields and link/image URLs before rendering. Apply lifecycle rules before invoking the renderer, use deliberate status responses, and mark suspension/error pages `noindex` where appropriate. Cache only approved public output; never shared-cache private previews. Define public asset policy so private or cross-website assets cannot be exposed by guessing a storage key.

Current code validates the small public SSR fixture and renders text/metadata via React; the service defaults to unavailable and no database-backed resolver is configured. The current route's lifecycle status mapping is provisional as documented in `API_ARCHITECTURE.md`. There is no draft preview, website management, or upload route to secure yet.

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
| CORS | One configured origin with credentials; defaults to localhost. | Production exact-origin configuration and deployment-specific cookie/CORS policy; CORS is not authorization. |
| Authentication/passwords | No login route, password verifier, hash creation, or password policy. `users.password_hash` exists in SQL only. | Implement approved password hashing, generic failures, provisioning, recovery/change policy, and login abuse controls. |
| Sessions/cookies | `user_sessions` has a unique `secret_hash`, expiry, revocation, and timestamps. No cookie/session code exists. | Generate opaque secrets, store only hashes, set secure cookie attributes, rotate, expire, revoke, and test sessions. |
| Authorization | No session or platform-admin authorization middleware. | Enforce server-side admin checks and later separately designed website membership checks. |
| Tenant isolation | Schema has website IDs, restrictive FKs, same-site version references, and owner uniqueness. No application repositories or RLS exist; JSON asset references need application checks. | Scope every operation by website ID, verify actor access, validate JSON asset references, and assess RLS only after design. |
| Validation/injection | Shared Zod contracts and validation middleware exist; public slug is validated; body parser limit is 1 MB. Transaction executor supports parameterized queries. | Apply schemas to all future routes; use parameterized repository SQL; validate full template/media data and test real queries. |
| Output safety | Current placeholder uses normal React text rendering; serialized SSR data is escaped for its HTML attribute. | Preserve safe rendering for every future field and URL; prohibit raw user HTML/scripts. |
| CSRF | No cookies/auth state-changing routes or CSRF protection. | Select and implement CSRF defense plus origin checks before cookie-authenticated writes. |
| Upload/media | SQL MIME allowlist is JPEG, PNG, WebP, AVIF; no upload code/provider exists. | Verify bytes/signatures/dimensions, enforce limits and site authorization, secure provider credentials and asset delivery. |
| Abuse controls | No rate limiter is configured. JSON bodies are limited to 1 MB. | Configure login/public/upload limits, concurrency/resource safeguards, and distributed controls if multi-instance. |
| Secrets/infrastructure | `.env` is ignored; `.env.example` uses placeholders; DB URL is loaded server-side. Migrations require explicit command, confirmation, classification, and production flag. | Secret manager, HTTPS, DB TLS/network policy, least privilege, protected backups, environment separation, dependency/deployment controls. |
| Errors/logging | Request IDs, flat safe envelopes, generic DB mapping, allowlisted error diagnostics, and guarded logger exist. | Keep all application error messages safe; implement protected audit events, log access/retention, and security monitoring. |
| Publishing/public sites | Immutable versions, a mutation-blocking SQL trigger, same-site version constraints, validated SSR fixture, and provisional lifecycle mapping exist. | Database-backed resolver, server authorization/lifecycle enforcement, draft isolation, full content validation, final status policy, and public asset controls. |
| Security tests | Fake-pool/transaction tests and local HTTP tests cover error safety, validation, and placeholder public lifecycle behavior. No real PostgreSQL security suite exists. | Add auth, CSRF, IDOR/tenant, upload, abuse, and disposable-PostgreSQL tests; never use shared/production databases. |

Database constraints are defense in depth, not proof that application authorization exists. A schema column named `password_hash` or `secret_hash` does not mean the corresponding authentication flow is implemented.

## 16. Open security decisions

| Decision | Options / trade-offs | Why it matters | Finalize during |
| --- | --- | --- | --- |
| Password hashing and account policy | Prefer Argon2id; select parameters and any maintained fallback. Decide length limits, compromised-password checks, reset/recovery, and whether a pepper is justified. | Credential theft resistance and safe operator recovery. | Step 5 review and authentication feature design. |
| Initial admin provisioning and recovery | Controlled CLI/setup action, provider-managed secret injection, or another reviewed one-time process; no committed/default password. | Prevents default-account takeover and defines recovery ownership. | Project setup/security implementation design. |
| Session lifetime and rotation | Absolute lifetime, optional idle timeout, rotation on login/privilege changes, and revocation behavior. | Balances theft window, operator usability, and incident response. | Step 5 and session API design. |
| Cookie and CSRF topology | Same-origin proxy vs separate origins; `SameSite` choice; host-only/domain scope; synchronizer vs double-submit token; Origin/Referer checks. | Browser cookie delivery and CSRF exposure depend on actual hosting topology. | Deployment planning and auth feature design. |
| Production origins and proxy trust | Exact web/API origins, HTTPS termination, trusted proxy list, and forwarded client IP policy. | Affects CORS, secure cookies, rate limiting, and URL generation. | Hosting/deployment planning before production. |
| Authorization denial policy | `403` versus non-discovering `404`; exact platform-admin-only MVP routes; future membership permissions. | Prevents resource disclosure and accidental over-permission. | Step 4 API contracts and each feature design. |
| Tenant database defense | Application-only checks initially; consider PostgreSQL RLS or normalized content-asset references later. | JSONB references and pooled connections complicate database-enforced tenant policy. | Repository/schema feature design after access model is implemented. |
| Upload provider and exposure | Provider and direct/signed upload vs API-proxied upload; public vs private assets; final allowed formats and limits. | Determines credential placement, validation, malware/resource risks, and asset privacy. | Media feature and deployment design. |
| Rate-limit thresholds and storage | Per-route/account/IP limits; in-memory for one process vs shared store/edge limits for multiple instances. | Arbitrary limits can harm users; distributed deployments need shared enforcement. | Step 5 plus load/deployment planning. |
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
8. Do not enable cookie-authenticated mutations until session, CSRF, CORS, and origin policies are explicitly designed and tested.
9. Render validated published snapshots only. Never expose drafts through public routes; keep SQL and business/lifecycle authorization out of React rendering code.
10. Treat database constraints as defense in depth, not as a replacement for application checks. Validate JSON media references against the owning website.
11. Verify upload bytes and resource dimensions, not just filename or declared MIME type; generate storage keys and protect provider secrets.
12. Return the canonical flat error envelope with safe messages. Never expose stack traces, SQL, parameters, credentials, raw provider errors, or internal causes.
13. Log only necessary allowlisted diagnostics; restrict audit/log access and define retention before production.
14. Keep migrations explicit. Verify actual database identity and backups before any authorized write; operator classification alone is not independent target verification.
15. Separate development, test, and production credentials and databases. Security tests must use isolated disposable resources.
16. Do not claim a control is implemented because it is documented, a dependency is installed, or a schema column/constraint exists. Verify source and tests.
17. This security proposal and approval of it do not authorize implementation of all listed controls or features. Finalize detailed controls with the relevant API, feature, and deployment design.

This document remains a proposal until human review. Phase 1 Step 5 is not marked approved.
