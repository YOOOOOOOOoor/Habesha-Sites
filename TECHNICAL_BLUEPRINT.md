# Habesha Sites — Technical Blueprint

**Status:** Approved; Step 4.1 rendering decision incorporated
**Product:** Websites made simple for Ethiopian businesses
**Scope:** MVP architecture and preparation for agreed future capabilities. This document does not authorize their implementation.

## 1. Product and MVP

Habesha Sites is a managed website platform for Ethiopian businesses. Initially, one platform administrator creates a business website, selects the cafe/restaurant template, enters structured content, previews it, and publishes it at `/site/:slug`. The MVP validates this end-to-end workflow; it is not a general-purpose page builder or commerce platform.

### MVP capabilities

- One platform administrator account with secure sign-in and session handling.
- Create and manage websites, including unique slugs, status, expiration, and administrator reactivation.
- Cafe/restaurant content: business information and description, hero, menu categories/items/prices/images, about, gallery, contact, location, opening hours, social media and WhatsApp/contact links, and configurable section visibility.
- Structured drafts, private preview, immutable published versions, and republishing.
- Public delivery at `/site/:slug`, with SEO-friendly initial HTML and per-site metadata.
- Upload and serve images through a storage-provider boundary.
- Record significant administrative actions and timestamps.
- English interface/content initially, using Unicode-compatible storage and a model that can accommodate Amharic text.

### Explicitly out of scope

Online ordering, shopping carts, payments, reservations/bookings; client accounts and ownership-transfer workflows; independent export/migration tooling; custom domains, wildcard subdomains and domain management; additional templates; analytics; multi-admin/staff management; and a visual free-form editor. Do not purchase a domain as a prerequisite for initial development or deployment.

## 2. Confirmed Product Decisions

1. **Administrators:** The MVP starts with one platform administrator account. The architecture should allow future platform administrators and staff, but multi-admin management is deferred. Platform administrator privileges are distinct from website ownership.
2. **Public URLs:** MVP sites use `/site/:slug`; each website has a unique public slug. Custom domains and subdomains are future features.
3. **Expiration:** Expired websites show a branded suspension page. The backend enforces expiration. Website records, content, and assets remain stored; expiration is not deletion. An administrator can reactivate a site. A configurable grace period is future work. Permanent deletion and administrative suspension are separate lifecycle concepts from expiration.
4. **Template scope:** The restaurant/cafe content is limited to the capabilities listed in MVP scope. Commerce, ordering, reservations, and booking workflows are excluded.
5. **Hosting:** Vercel is a frontend-hosting candidate. Backend and PostgreSQL providers and deployment region are undecided; evaluate reliability, cost, latency for Ethiopian visitors, backups, support, and deployment compatibility later. No provider or region is confirmed here.
6. **Language:** English is initial. Store Unicode text and avoid assumptions that prevent future Amharic content. Amharic uses left-to-right direction; no RTL requirement is introduced for Amharic. Full multilingual content management is deferred.
7. **Ownership and portability:** Future platform ownership transfer and independent migration are both desired, but neither is MVP functionality. Keep operator identities, memberships, content, template rendering, assets, and infrastructure reasonably decoupled. Future export compatibility and licensing must be assessed when export is designed; do not promise automatic exportability of every template or proprietary feature.
8. **SEO rendering:** Public websites need search-engine-readable page content, per-website titles and meta descriptions, canonical URLs when appropriate, Open Graph/social metadata, a sitemap and robots.txt strategy, and correct public status codes. Use Vite's client build and SSR build for `/site/:slug`. Express remains the public HTTP entry point and sole source of data/business logic: resolve the slug and lifecycle, retrieve the current published version through existing service/repository logic, determine the response status, then pass validated published content to the React renderer in the web workspace. The renderer only renders the code-based template and page metadata; it does not access PostgreSQL or implement business rules. The admin dashboard stays client-rendered. Build both client and SSR outputs, and make the production Express process load the SSR output and serve client assets. Publishing updates PostgreSQL and must not require a platform rebuild or redeploy. Start without shared HTML caching; fingerprinted assets may use normal immutable caching. Resolve missing/unpublished/suspended/expired status before HTML rendering; the current HTTP status mapping is implemented in `API_ARCHITECTURE.md`. Prefer ordinary non-streaming SSR for the MVP; streaming is not required. Use React 19 metadata support where appropriate. Hosting provider remains open. Do not replace the Vite/React stack or add another server runtime.

## 3. Proposed system shape

Start with a **modular monolith**: one web application, one API process, and one PostgreSQL database. Keep module boundaries clear; split services only if scale or team ownership justifies it. Avoid microservices, event streaming, and a separate rendering service in the MVP.

```text
Browser
  ├── Admin UI (React + Vite)
  │     └── JSON API (Express)
  │           ├── Authentication / authorization
  │           ├── Website management and content validation
  │           ├── Draft / preview / publishing
  │           ├── Media metadata and upload authorization
  │           └── PostgreSQL
  └── Public website route (/site/:slug)
        └── Express resolves lifecycle + published version → React SSR renders SEO-friendly HTML

Object storage (provider to be selected; Cloudinary is a candidate)
```

### Technology proposal

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, shadcn/ui, and a client-side router for the admin UI.
- **Public rendering:** Use Vite client and SSR builds. Express owns `/site/:slug`, published-data lookup, lifecycle checks, and status codes; it passes validated published content to a React renderer in the web workspace. Production Express loads the SSR build and serves client assets. The admin dashboard remains client-rendered. Begin without shared HTML caching, cache fingerprinted assets normally, and prefer ordinary non-streaming SSR. React 19 metadata support may be used for page-specific metadata. Publishing must not require a build or redeploy. Host selection is open.
- **Backend:** Node.js, TypeScript, Express, and schema validation at API boundaries.
- **Persistence:** PostgreSQL with versioned SQL migrations. Use parameterized queries and repository/service boundaries; select a query layer during project setup.
- **Media:** Use a provider boundary for storage operations and provider-independent asset metadata. Cloudinary is a candidate, not a confirmed choice.
- **Deployment:** Vercel is a frontend candidate. Backend host, database provider, and region remain undecided until deployment planning.

The stack above is proposed, not detected infrastructure. Confirm versions, hosting constraints and the concrete production packaging of client/SSR assets during project setup before installing packages.

## 4. Core domain concepts

- **Platform user:** An authenticated operator. MVP has one administrator account; authorization must remain explicit and server-side. Future staff roles do not imply website ownership.
- **Website:** Stable internal ID, unique public slug, lifecycle state, expiration timestamp/policy, and current published-version pointer.
- **Website membership/ownership:** An explicit relationship between a user and website with a permission role and ownership semantics. Keep it separate from platform administrator privileges. The MVP operator can manage sites without treating the operator account as the business owner.
- **Website content:** Validated, template-specific structured data for business profile, menu, hours, location, contacts, images, SEO fields, and section settings. Store Unicode text. Keep presentation code out of content records.
- **Website version:** Immutable snapshot of validated content, template identifier/revision, and relevant configuration. Draft editing works on a separate editable draft; publishing selects a snapshot rather than mutating a prior published version.
- **Media asset:** Website-scoped metadata for an asset, including provider-neutral identity/type/dimensions and the provider locator needed to retrieve it. Binary data stays outside PostgreSQL. Avoid making content semantics depend on one provider's URL format.
- **Lifecycle state:** Model expiration, administrative suspension, and permanent deletion as distinct states/actions. Expiration suspends public delivery but preserves data and permits administrator reactivation. Deletion is not an expiration side effect and requires a separately defined policy/workflow.
- **Activity event:** Significant actions such as creation, status changes, publish, expiration/reactivation, and future membership/ownership changes, with actor, target, and timestamp.
- **Subscription period:** Future-facing concept only. MVP can use a website expiration value; do not implement payments, renewals, or subscription enforcement.

Generated IDs are internal identifiers. Slugs are public routing keys and never authorization credentials.

## 5. Ownership, tenant isolation, and portability

Every website-scoped record must carry or derive a `website_id`. API handlers authenticate the actor, authorize the relevant operation, and scope each read/write to the target website. Never rely on an unguessable URL or hidden frontend control for access control. Use database constraints and indexes to reinforce website-scoped relationships; consider PostgreSQL row-level security only after authorization and connection-pooling behavior are understood.

Two future ownership paths must remain feasible:

- **Transfer within Habesha Sites:** A client receives an account and becomes the website owner under explicit permissions. After successful transfer, the former platform operator's normal website membership/access is removed, while the platform continues hosting the website.
- **Independent migration:** A client can later obtain source code, structured content/configuration, uploaded assets, appropriate database export, and migration/deployment instructions to move to independent hosting.

Neither workflow is MVP functionality. Keep data structured and website-scoped; retain template IDs/revisions and asset metadata; avoid embedding platform account IDs into content or making business content inherently dependent on a rendering service. Future export design must assess template compatibility, third-party dependencies, and licensing. Portability is an architectural aim, not a promise that every future feature can be exported automatically.

## 6. Security baseline

These are requirements for later implementation, not completed controls:

- Hash passwords with a modern password-hashing algorithm; never store plaintext credentials.
- Use server-managed sessions in Secure, HttpOnly cookies, with an appropriate SameSite policy and CSRF protection for the deployment topology. Store only a session identifier in the cookie; provide revocation and expiry.
- Validate and normalize input at API boundaries; parameterize database queries; encode rendered content and avoid arbitrary HTML in the content model.
- Rate-limit login and other abuse-sensitive endpoints; use generic login failure responses and audit sensitive actions.
- Enforce HTTPS in production, configure CORS narrowly, manage secrets outside source control, and redact credentials/tokens from logs.
- Restrict uploads by size, type, and dimensions; verify file content, use safe/provider-generated storage keys, and authorize the website operation before issuing upload actions.
- Enforce website authorization and lifecycle state on the server for preview and public delivery. Expired or administratively suspended sites must not serve normal published content.
- Keep public SEO metadata derived from validated website fields; prevent untrusted content from injecting scripts or arbitrary head markup.

## 7. Template, rendering, and SEO architecture

Templates are versioned application code accepting validated structured content and producing public pages. The first template is for cafes/restaurants and supports the fields and sections defined in MVP scope. Each website version records a template key and revision so renderer changes do not silently reinterpret snapshots. Do not store executable scripts, arbitrary component names, or unrestricted markup in website content. Customization stays within supported fields, section visibility, and bounded design tokens.

Express is the public HTTP entry point for `/site/:slug`. It resolves the slug, verifies publication and lifecycle state, retrieves the current published version through existing service/repository logic, and determines the response status before starting HTML rendering. It passes validated published content to the React renderer in the web workspace. The renderer receives data and renders the selected code-based template and page-specific metadata; it does not access PostgreSQL or implement business logic. Draft preview uses an authenticated, session-authorized path and must never expose an unpublished draft through the public slug. Missing, unpublished, suspended, and expired sites need deliberate responses; exact status codes are left for implementation-time decision. Avoid leaking internal IDs or draft details.

Public output must include SEO-readable initial HTML, per-website title and meta description, canonical URL when applicable, Open Graph/social-sharing metadata, and deliberate sitemap/robots.txt behavior. Use React 19 document metadata support where appropriate. Define canonical URLs in the context of the MVP `/site/:slug` origin; custom-domain canonicalization is future work. Build the sitemap from eligible published sites and exclude drafts, expired sites, and administrative routes. Resolve lifecycle/status before rendering; exact status codes for missing, unpublished, suspended, and expired sites remain an implementation decision. Produce both Vite client and SSR builds; production Express must load the SSR build and serve the client assets. Publishing changes the database's current published-version pointer and must not trigger a frontend build or platform redeploy. Start with ordinary non-streaming SSR and no shared HTML cache; fingerprinted static assets may be cached normally. Hosting-provider selection remains open.

## 8. Drafting, versioning, and publishing

Maintain an editable draft separately from immutable published snapshots. Publishing validates content, creates a snapshot, updates the website's published-version pointer, and records the action in one database transaction. A failed publish leaves the prior version live. Republishing creates a new version; a future rollback is a new publish action referencing a prior valid snapshot.

Use optimistic concurrency (for example, a draft revision number) to prevent silent overwrites. The protected content editor previews live draft state and the current immutable publication snapshot through the same registered renderer, CSS, and section rules as public delivery. Its sandboxed preview iframe uses 1440px, 768px, and 390px viewport widths for desktop, tablet, and mobile. The authenticated publication-status response may return the current snapshot to an authorized editor; it must never expose unpublished draft content through a public route. Cache only published output and invalidate by website/version on publish; do not cache private previews. Expiration and administrative suspension override publication state without deleting the published version or its assets.

The admin settings and creation flows use the public origin configured by `PUBLIC_SITE_ORIGIN`, falling back to the dashboard's current origin when it is unset. Website creation creates an unpublished draft; the editor saves that draft and publication remains a separate, confirmed action. Lifecycle status (active, suspended, expired) is shown independently from publication freshness.

## 9. API conventions

Use a versioned JSON API under `/api/v1`. Keep routes resource-oriented, return stable machine-readable error codes and human-readable messages, and validate request shapes. Use consistent collection pagination and explicit timestamps/status fields. Never trust client-supplied actor IDs, ownership, or authorization claims.

Likely areas (exact route inventory belongs in a later API design step): authentication/session, websites/lifecycle, draft/content, versions/publish/preview, media, and activity. Public website delivery is a distinct read/render path from authenticated admin APIs. Use idempotency where retries could duplicate important operations. The public response contract, including suspension/not-found status codes, should be agreed when routes are specified.

## 10. Operations and reliability

- Configuration is environment-based and validated at startup; document variables in an example file without real secrets.
- Migrations are ordered and applied explicitly; production startup must not silently alter schema.
- Log structured request context and errors without sensitive content. Provide health/readiness checks that distinguish process health from database availability.
- Select deployment providers and region later using reliability, cost, Ethiopian visitor latency, backups, operational support, and compatibility. Vercel remains only a frontend candidate.
- Define PostgreSQL backup and restore procedures before production launch. Establish media retention and orphan cleanup policy.
- Use transactions for cross-record publishing changes. Define cleanup for abandoned/failed uploads without deleting assets merely because a site expired.
- Track operational errors and define request, upload, and content limits before public launch.

## 11. Key architectural choices

| Area | MVP direction | Reason / revisit trigger |
| --- | --- | --- |
| Application shape | Modular monolith | Low operational cost; split only for demonstrated needs. |
| Tenant model | Shared PostgreSQL schema with explicit website scoping | Practical for early operation; revisit isolation as client access/compliance grows. |
| Admins | One account initially; explicit authorization boundaries | Avoid MVP role-management work while allowing staff accounts later. |
| Public address | `/site/:slug` with unique slug | No domain purchase or custom-domain setup required for MVP. |
| Content | Structured schema per template | Safe, portable, and predictable; extend with supported fields/blocks later. |
| Publishing | Immutable snapshots plus active-version pointer | Supports stable rendering and history. |
| Media | Provider boundary; provider undecided | Enables storage changes and future export planning without confirming a vendor. |
| Rendering | Vite client + SSR builds; Express resolves and validates published data, React renders HTML | Dynamic publishing without site-specific rebuilds; ordinary SSR and no shared HTML cache initially. |
| Expiration | Backend-enforced suspension, data retained, admin reactivation | Separates temporary lifecycle state from permanent deletion. |
| Language | English initially; Unicode and localization-aware content | Allows future Amharic content without MVP multilingual tooling. |

## 12. Architectural preparation only (not MVP implementation)

The following requirements influence boundaries and data shape, but must not expand MVP scope:

- Future multi-admin/staff support: keep authentication, platform roles, and website permissions conceptually separate; do not build staff administration now.
- Future client account, ownership transfer, and independent migration: retain memberships, structured content, template revisions, provider-neutral asset metadata, and website-scoped records; do not build transfer/export flows now.
- Future custom domains, payments/subscriptions, grace periods, analytics, and more templates: avoid blocking them with hard-coded assumptions, but do not build their operational workflows now.
- Future Amharic/localized content: support Unicode and avoid hard-coded English-only assumptions in data; do not build translation management now.
- Future richer editor: keep template content constrained and versioned; do not build a free-form editor or store executable page code.

## 13. Remaining decisions for later phases

- Backend host, PostgreSQL provider, deployment region, and media provider.
- Concrete build and deployment packaging for loading the Vite SSR output and serving client assets through the production Express process.
- Exact HTTP status code and branded response behavior for suspended/expired websites, missing slugs, and reactivation edge cases.
- Whether the MVP needs a permanent-delete workflow at all, and its retention/authorization policy; expiration itself never deletes data.
- Concrete SEO origin/canonical URL and sitemap delivery details for the chosen deployment topology.
- Exact password/session implementation, query layer, and hosting-specific cookie/CSRF/CORS configuration during setup and security design.

## 14. Proposed sequence after blueprint review

1. Accept or amend this blueprint.
2. Step 2: design the normalized database schema, constraints, indexes, and migration plan from the accepted domain model.
3. Step 3: establish repository structure and coding conventions.
4. Step 4: define API routes and contracts, including lifecycle and public status behavior.
5. Step 5: turn the security baseline into implementation checks and threat scenarios.
6. Begin project setup and implementation in later roadmap phases.

## 15. Workspace observation

At blueprint drafting time, the supplied workspace contained no project files, repository metadata, or existing application setup to inspect. The stack and architecture are proposals based on the product roadmap and confirmed decisions, not detected infrastructure. Reconcile this document with any repository or deployment assets added before project setup.
