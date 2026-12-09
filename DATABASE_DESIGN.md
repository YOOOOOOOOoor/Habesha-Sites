# Habesha Sites — Database Design

> **Current schema update:** the repository contains sequential migration files `0001`–`0066`. Migration `0066_admin_support_unread_notifications.sql` is a local source file and has **not** been applied to any database. Migration files do not prove the applied state of any other target; use the migration status command with an exact target confirmation.

Customer website creation checks current account eligibility, assigned plan entitlements, and owner membership limits transactionally. The transaction creates the website, validated draft, Owner membership, activity event, idempotency record, and onboarding completion. Onboarding progress remains on the customer row; `website_memberships` is the website access/ownership authority. Later migrations add plan prices and configuration versions, payment requests and manual cash records, canonical customer subscriptions and billing periods, grace/renewal controls, notifications, support, analytics, reviews, and audit histories. These are schema capabilities; the migration files do not establish which databases have them applied.

**Status:** Original logical design proposal with implementation notes updated against the current source migrations through 0066
**Database:** PostgreSQL
**Scope:** Logical schema and implementation notes. The executable source of truth is `database/migrations/` and application services.

### Phase 6 team and notification additions

Migration 0020 adds `website_team_invitations`, which stores a SHA-256 token hash, normalized invite email, Editor/Viewer role, lifecycle timestamps, and restrictive user/website references. A partial unique index allows one pending invite per website/email. Invitation capacity is enforced by the API as current non-owner memberships plus unexpired invitations; the Owner is excluded and the Owner's effective `team_member_limit` entitlement controls admission. `customer_notifications` stores bounded private messages and internal customer paths, indexed by user and chronology/read state. `website_team_operation_limits` stores only a keyed source hash and rolling operation counters, never raw network addresses. Team acceptance, membership writes, notification writes, and activity events are committed together.

### Customer lifecycle and subscriptions (migrations 0024–0066)

Migration 0024 adds `customer_lifecycles`, separating acquisition and trial state from user activation, plan assignment, and website publication. Existing customers are backfilled to preserve access; current new-account setup is governed by later migrations and services. Later migrations add canonical subscriptions, billing periods, grace periods, renewal/cancellation/downgrade controls, and account-wide suspension audit history. Customer subscription lifecycle and administrator-controlled website `status`/`expires_at` are independent. The corrected lifecycle processing does not write website status or expiry. `lifecycle_suspended` is a retained legacy marker; existing marked websites remain protected and are not automatically cleared or reactivated by lifecycle processing.

Payment requests may be reviewed by administrators, and administrators can record idempotent cash payments against configured price snapshots. Subscription and plan transitions write their corresponding audit/history records. These controls do not imply an integrated external payment gateway. Expiry reminders and notification-delivery history are persisted separately from subscription periods.

### Current migration sequence and schema coverage

The active migration directory contains 66 files, numbered sequentially from `0001` to `0066` with no missing or duplicate numbers. The filename and SQL are the source of truth for schema changes; this table summarizes their scope without implying that any target has applied them.

| Migration range | Schema areas |
| --- | --- |
| `0001`–`0008` | Users, websites, sessions and memberships, media metadata, drafts, immutable published versions, ownership transfers, and activity events. |
| `0009`–`0012` | Login-attempt throttling state, website product/category records, media filename validation, and normalized email uniqueness. |
| `0013`–`0017` | Customer plans and onboarding, password recovery, entitlements/overrides, plan and price management, and pricing audit integrity. |
| `0018`–`0023` | Payment configuration/requests/receipts, publication approvals, team invitations and notifications, support conversations, analytics/reviews, and plan availability audit. |
| `0024`–`0028` | Customer trials and lifecycle, admin customer management, paid-plan catalog, owner invitations, subscription events and renewals. |
| `0029`–`0043` | Platform template defaults/media and visibility, removal of obsolete plan/review approval states, customer review library, generated café templates, homepage content/examples, and analytics identity. |
| `0044`–`0056` | Canonical subscription periods and event links, grace period, subscription controls, configurable trials, promotions and price versions, entitlement overrides, effective-dated plan configurations, and renewal billing period. |
| `0057`–`0066` | Customer account audit, billing/customer notification and email-delivery reliability, lifecycle deadline indexes, expiry reminders, and admin support unread-notification constraints/index. |

The implemented schema is substantially larger than the original table inventory below. Representative later relations include `customer_lifecycles`, `customer_subscriptions`, `customer_subscription_periods`, `customer_payment_requests`, `admin_cash_payments`, `customer_plan_configuration_versions`, `customer_plan_promotions`, `customer_notifications`, `support_conversations`, `support_messages`, `website_analytics_events`, `website_reviews`, `customer_account_audit_events`, and notification delivery/reminder history. Later migrations also add constraints, indexes, triggers, functions, and permissions to existing tables; they are not limited to creating new tables.

Migration 0066 adds `support_customer_message` to the notification type allowlist, permits UUID-shaped `/admin/support/<id>` targets only for that type while retaining `/customer/%`, and adds one-unread-notification-per-admin/conversation uniqueness. It is present in source and is **not applied to any database**.

## 1. Database architecture overview

Use one PostgreSQL database with a shared schema and explicit `website_id` scoping for all website-owned records. Use UUID primary keys for records that may be referenced across services or included in future exports. Use `timestamptz` for instants, stored and returned in UTC. Use relational columns for identity, relationships, lifecycle, concurrency, lookup, and integrity; use JSONB for validated, template-specific content snapshots and small flexible metadata.

No database trigger automatically maintains `updated_at` timestamps; application writes must set them consistently, including changes to `users`, `websites`, `website_drafts`, `website_memberships`, and `media_assets`. The database does have other triggers, including immutable-history guards and initialization triggers. Inserts may use the database default; that default does not update the value on later writes.

Authentication is server-session based. The browser receives a Secure, HttpOnly cookie containing an opaque session secret; the database stores only a cryptographic hash of that secret. Never place authentication tokens in `localStorage` or activity metadata.

The sections below preserve the foundational logical model and implementation notes. Where the tables, columns, constraints, or behavior differ from this design baseline, the ordered SQL migrations and current application services are authoritative. Types such as `uuid`, `text`, `integer`, `boolean`, `numeric`, `jsonb`, and `timestamptz` are PostgreSQL types.

## 2. Entity relationships

```mermaid
erDiagram
    USERS ||--o{ USER_SESSIONS : has
    USERS ||--o| CUSTOMER_PLAN_ASSIGNMENTS : assigned
    CUSTOMER_PLANS ||--o{ CUSTOMER_PLAN_ASSIGNMENTS : grants
    USERS ||--o{ CUSTOMER_WEBSITE_CREATION_REQUESTS : retries
    WEBSITES ||--o{ CUSTOMER_WEBSITE_CREATION_REQUESTS : created
    USERS ||--o{ WEBSITES : creates
    WEBSITES ||--o| WEBSITE_DRAFTS : edits
    WEBSITES ||--o{ WEBSITE_VERSIONS : snapshots
    WEBSITES ||--o{ WEBSITE_MEMBERSHIPS : grants
    USERS ||--o{ WEBSITE_MEMBERSHIPS : participates
    WEBSITES ||--o{ MEDIA_ASSETS : owns
    WEBSITES ||--o{ ACTIVITY_EVENTS : records
    USERS o|--o{ ACTIVITY_EVENTS : acts
    USERS o|--o{ WEBSITE_VERSIONS : publishes
    WEBSITES ||--o{ OWNERSHIP_TRANSFERS : history
    USERS o|--o{ OWNERSHIP_TRANSFERS : from_owner
    USERS o|--o{ OWNERSHIP_TRANSFERS : to_owner
    WEBSITE_VERSIONS o|--o{ WEBSITE_VERSIONS : rollback_source
```

The website's current published version is a composite reference `(website_id, published_version_id)` into `website_versions(website_id, id)`. This prevents a website from pointing to another website's version. The `websites` to `website_versions` relationship is consequently also the current-publication pointer.

## 3. Foundational table inventory

| Table | Purpose |
| --- | --- |
| `users` | Platform identities, including clients; includes customer onboarding status/step/JSON progress and first website reference. Platform role is not website ownership. |
| `user_sessions` | Revocable server-side sessions stored by secret hash. |
| `websites` | Stable public site identity, creator, slug, lifecycle controls, and current publication pointer. |
| `website_drafts` | One mutable working content record per site, with optimistic revision. |
| `website_versions` | Immutable validated snapshots and publication history. |
| `website_memberships` | Website-level access and optional current ownership. Initially no client owner is required. |
| `ownership_transfers` | Historical record of completed ownership changes and associated actors. |
| `media_assets` | Website-scoped, provider-neutral metadata for externally stored files. |
| `activity_events` | Audit-oriented record of important website actions. |
| `auth_login_attempts` | Durable, privacy-hashed login attempt timestamps used for account/source rolling-window throttling; added by migration `0009` and must be applied before enabling the login endpoint against a database. |
| `customer_plans` | Plan definitions, current configuration reference, visibility, and availability; prices and versioned configuration are in separate relations. |
| `customer_plan_assignments` | One current plan key per customer; assignment defaults and backfills evolve through later plan-catalog migrations. |
| `customer_website_creation_requests` | Customer/request fingerprint uniqueness and resulting website ID for retry-safe create requests. |

Business information is stored in website content rather than a separate `businesses` table. The current application supports website memberships and customer accounts, but does not implement a shared business entity for grouping multiple sites under one business profile. If that product requirement emerges, introduce a stable `businesses` entity with explicit snapshot rules rather than duplicating mutable fields.

## 4. Table definitions

### 4.1 `users`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Primary key. |
| `email` | `text` | No | Login identifier; normalize before storage. |
| `password_hash` | `text` | No | Password hash only; never plaintext. |
| `display_name` | `text` | No | Human-readable identity. |
| `platform_role` | `text` | No | `admin`, `staff`, or `client`. Role applies to platform capabilities only; `client` has no automatic site access. |
| `is_active` | `boolean` | No | Allows access to be disabled without deleting history. |
| `created_at` | `timestamptz` | No | Creation instant, UTC. |
| `updated_at` | `timestamptz` | No | Last profile/credential update, UTC. |
| `onboarding_step` | `smallint` | No | Saved onboarding step, constrained to 1–4. |
| `onboarding_data` | `jsonb` | No | Validated-in-application progress object; defaults to `{}`. |
| `onboarding_status` | `text` | No | `pending` or `complete`; completion is only written with website creation. |
| `onboarding_completed_at` | `timestamptz` | Yes | Completion instant. |
| `onboarding_website_id` | `uuid` | Yes | First onboarding website FK; not used as authorization. |

Constraints: primary key `(id)`; normalized email unique index; check `platform_role IN ('admin','staff','client')`; onboarding state consistency checks and restrictive first-site FK. A future role model can evolve without changing website membership semantics. Prevent deletion of users referenced as creators, publishers, event actors, or transfer participants; deactivate accounts instead. Initial admin provisioning must be a controlled setup operation, not a default password committed to source.

### 4.1a `customer_plans`, `customer_plan_assignments`, and creation requests

Migration 0013 initially seeded `free`, `basic`, and `premium` and backfilled Free assignments. Later migration 0026 introduced `legacy_free` for unpaid-draft access, changed new-account defaults, and set the customer-facing names for the original paid keys to Essential, Professional, and Business Plus. Subsequent migrations add configurable entitlements, immutable plan configuration/price versions, prices, promotions, and schedules; the original 0013 limits are not a description of every current effective configuration. `customer_plan_assignments` remains one row per user and references the plan key. Current values come from the later migrations and entitlement/configuration services.

`customer_website_creation_requests` has `(user_id, request_fingerprint)` as its primary key and points to the resulting website. The API derives a SHA-256 fingerprint from validated request content. It serializes on the customer row and looks up an existing fingerprint before checking plan capacity, so retries return the original site while distinct concurrent requests cannot exceed the owner-membership limit.

### 4.2 `user_sessions`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Primary key / session lookup ID. |
| `user_id` | `uuid` | No | FK to `users(id)`. |
| `secret_hash` | `text` | No | Hash of a high-entropy opaque cookie secret. |
| `created_at` | `timestamptz` | No | Issued time. |
| `expires_at` | `timestamptz` | No | Absolute expiry. |
| `last_seen_at` | `timestamptz` | Yes | Optional activity time for idle policy. |
| `revoked_at` | `timestamptz` | Yes | Explicit logout/admin revocation instant. |

Constraints: PK `(id)`; FK `user_id → users(id) ON DELETE RESTRICT`; unique `(secret_hash)`; check `expires_at > created_at`. Index `(user_id, expires_at)` and `(expires_at)` for account revocation and cleanup. Validity is determined by non-revoked, unexpired session and active user. Cleanup of old rows is operational retention, not an authorization mechanism.

### 4.2a `auth_login_attempts` (implementation addition)

Migration `0009_create_auth_login_attempts.sql` adds a `bigint GENERATED ALWAYS AS IDENTITY` primary key, 64-character hexadecimal HMAC account/source keys, and `attempted_at timestamptz`. Indexes support source/time, account/source/time, and time-based cleanup queries. Raw email addresses and IP addresses are not stored. The API uses a 15-minute rolling window, with thresholds of 5 attempts per normalized account/source pair and 30 per source, and prunes records older than 24 hours during login reservations. The limiter depends on this table. This table was added after the original nine-table design; the migration file alone does not prove it has been applied.

### 4.3 `websites`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Stable internal primary key. |
| `slug` | `text` | No | Unique normalized public path key for `/site/:slug`; not a secret. |
| `status` | `text` | No | Administrator-controlled state: `active` or `suspended`. Expiration and account/subscription eligibility are evaluated separately. |
| `expires_at` | `timestamptz` | Yes | UTC expiration instant; null means no scheduled expiration. |
| `created_by_user_id` | `uuid` | No | Creator identity, distinct from owner; FK to `users(id)`. |
| `published_version_id` | `uuid` | Yes | Current publication; null until first successful publish. |
| `created_at` | `timestamptz` | No | Creation instant. |
| `updated_at` | `timestamptz` | No | Last website-level change. |

Constraints: PK `(id)`; unique `(slug)`; check status is in `('active','suspended')`; FK `created_by_user_id → users(id) ON DELETE RESTRICT`; composite FK `(id, published_version_id) → website_versions(website_id, id)`, with `published_version_id` nullable before first publish and the FK configured `DEFERRABLE INITIALLY DEFERRED` to permit a publish transaction to insert a version then set the pointer. Under PostgreSQL's default `MATCH SIMPLE`, a null version pointer needs no matching version; when non-null, the composite FK enforces same-site ownership. The composite FK must use `ON DELETE RESTRICT`. Index `(status, expires_at)` for lifecycle administration and `(created_at)` for listing. Slug normalization/case rules must be consistent; recommend lowercase URL-safe slugs and a check constraint for the chosen allowed character set.

Migration 0024 also adds `lifecycle_suspended boolean NOT NULL DEFAULT false` with the constraint that a marked website must have `status='suspended'`. This is a retained legacy reason marker, not a current subscription lifecycle write target.

No persisted `expired` status is needed. Effective website state is computed from administrator status and `expires_at`; public access additionally requires an eligible owner account/subscription/trial lifecycle and a published version. Suspended and expired websites do not deliver the normal page; the public resolver returns distinct branded 503 responses, while missing/unpublished sites return 404. Admin reactivation of an expired site requires clearing/extending expiration; clearing expiration should be an explicit authorized action and audited. Administrative suspension is changed independently through `status`.

### 4.4 `website_drafts`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `website_id` | `uuid` | No | PK and FK to `websites(id)`, enforcing one draft per site. |
| `template_key` | `text` | No | Stable identifier, initially e.g. `cafe`. |
| `template_revision` | `text` | No | Content/rendering schema revision for draft validation. |
| `content` | `jsonb` | No | Structured editable site data and relevant design/SEO configuration. |
| `revision` | `bigint` | No | Monotonically incremented optimistic concurrency value, initially 1. |
| `updated_by_user_id` | `uuid` | No | Last editor; FK to `users(id)`. |
| `created_at` | `timestamptz` | No | Draft creation instant. |
| `updated_at` | `timestamptz` | No | Last successful content update. |

Constraints: PK `(website_id)`; FK `website_id → websites(id) ON DELETE RESTRICT`; FK `updated_by_user_id → users(id) ON DELETE RESTRICT`; check `revision > 0`; check `jsonb_typeof(content) = 'object'`. Update with `WHERE website_id = ? AND revision = ?`, increment revision atomically, and report conflict if no row matches. Database type checks cannot fully validate a template schema: application validation is authoritative before accepting a draft and before publishing.

### 4.5 `website_versions`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Version identifier. |
| `website_id` | `uuid` | No | Owning site. |
| `version_number` | `integer` | No | Sequential number unique within the website. |
| `template_key` | `text` | No | Renderer/template identity for this snapshot. |
| `template_revision` | `text` | No | Template/content contract revision. |
| `content_snapshot` | `jsonb` | No | Complete validated content needed to render this version. |
| `published_by_user_id` | `uuid` | No | Actor who published this version. |
| `published_at` | `timestamptz` | No | Publication instant, UTC. |
| `source_version_id` | `uuid` | Yes | Optional same-site source when publishing a rollback/reversion. |
| `created_at` | `timestamptz` | No | Insert time; normally equal to publication transaction time. |

Constraints: PK `(id)`; unique `(website_id, id)` to support composite references; unique `(website_id, version_number)`; FK `website_id → websites(id) ON DELETE RESTRICT`; FK `published_by_user_id → users(id) ON DELETE RESTRICT`; self-reference `(website_id, source_version_id) → website_versions(website_id, id) ON DELETE RESTRICT`; check `version_number > 0`; check snapshot is a JSON object. The website pointer FK is `(websites.id, websites.published_version_id) → (website_versions.website_id, website_versions.id)`. Together these constraints make cross-site current-version references impossible. Add index `(website_id, published_at DESC)` for history. Published snapshots are append-only: application database role should have insert/select but no update/delete on this table in normal operation; enforce through permissions and code review, not merely convention. Retention/deletion policy is unresolved and must not cascade from website expiration.

Rollback does not move the pointer backward to an old record as the sole record of the action. Create a new version with the old snapshot content, the next version number, and `source_version_id` referencing the restored version; then point the website at the new version. This preserves the full publishing chronology.

### 4.6 `website_memberships`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Primary key. |
| `website_id` | `uuid` | No | FK to website. |
| `user_id` | `uuid` | No | FK to user. |
| `role` | `text` | No | Website permission, initially `owner`, `editor`, or `viewer`. |
| `created_at` | `timestamptz` | No | Membership start. |
| `updated_at` | `timestamptz` | No | Last role change. |

Constraints: PK `(id)`; unique `(website_id, user_id)`; FK `website_id → websites(id) ON DELETE RESTRICT`; FK `user_id → users(id) ON DELETE RESTRICT`; check role is in the supported role set. A partial unique index on `(website_id) WHERE role = 'owner'` permits at most one current owner. Zero owners is valid for a platform-managed site. Authorization for platform operators is separate and cannot be inferred from membership; client website access is granted through membership.

**Initial platform-managed representation:** create the website with `created_by_user_id` set to the administrator who created it, and no `owner` membership. The admin can manage it through platform-level authorization. Do not create a false client owner, and do not make the creator field mean owner. If the administrator also requires an ordinary site membership in a future permission scheme, that membership is separate and removable; it is not the platform role.

**Transfer:** perform the complete operation in one transaction:

1. Validate the receiving user and transfer authorization.
2. Remove or demote the existing owner's membership, if one exists.
3. Insert or activate the new `owner` membership.
4. Remove the former operator's ordinary website membership, if present.
5. Insert an `ownership_transfers` record.
6. Write an activity event and commit.

The existing owner must be removed or demoted before inserting the new owner because the partial unique owner index is checked immediately and permits only one `owner` membership per website. If any step fails, roll back the entire transaction. Platform administrator authority remains governed by platform role and is not transferred. Exact transfer acceptance/security workflow is future application design.

### 4.7 `ownership_transfers`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Primary key. |
| `website_id` | `uuid` | No | Site whose ownership changed. |
| `from_user_id` | `uuid` | Yes | Prior owner; null for an initially unowned/platform-managed site transfer. |
| `to_user_id` | `uuid` | No | New owner. |
| `initiated_by_user_id` | `uuid` | No | User initiating the completed transfer record. |
| `completed_at` | `timestamptz` | No | Transfer completion time. |
| `metadata` | `jsonb` | No | Minimal non-secret context such as transfer method/reference. |

Constraints: PK `(id)`; FK website and user references use `ON DELETE RESTRICT`; check `from_user_id IS NULL OR from_user_id <> to_user_id`; check metadata is object. Index `(website_id, completed_at DESC)`. This table records completed changes only; pending invitations/transfer requests are deferred and do not need a table in the MVP. It complements the current owner membership and is not a second current-owner source of truth.

### 4.8 `media_assets`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Stable provider-independent asset ID used by content references. |
| `website_id` | `uuid` | No | Owning website; prevents cross-site association. |
| `provider` | `text` | No | Provider key such as a future selected vendor. |
| `storage_key` | `text` | No | Provider object identifier, not a public URL. |
| `media_type` | `text` | No | Verified MIME type, initially image types only. |
| `width` | `integer` | Yes | Pixel width for images. |
| `height` | `integer` | Yes | Pixel height. |
| `size_bytes` | `bigint` | No | Stored file size. |
| `original_filename` | `text` | Yes | Optional sanitized display/audit value; not a storage path. |
| `created_by_user_id` | `uuid` | No | Uploader. |
| `created_at` | `timestamptz` | No | Upload registration time. |
| `updated_at` | `timestamptz` | No | Metadata update time. |

Constraints: PK `(id)`; unique `(provider, storage_key)`; unique `(website_id, id)` for composite website-scoped references; FK `website_id → websites(id) ON DELETE RESTRICT`; FK creator → user with `ON DELETE RESTRICT`; check size positive and optional dimensions positive; check `media_type` is one of `image/jpeg`, `image/png`, `image/webp`, or `image/avif`. The current API intentionally accepts the narrower JPEG/PNG subset; aligning the SQL allowlist can be considered with a future migration only if additional formats are implemented. The SQL constraint checks only the declared MIME value; it does not prove the uploaded file's bytes match that value, so the API inspects actual JPEG/PNG byte structure. Content references an asset by stable `/media/:uuid` identity, not a filesystem path or provider URL. The API validates that a JSON content reference belongs to the same website; a relational reference table can be considered if stronger DB-enforced guarantees become necessary. Do not store binary data in PostgreSQL.

### 4.9 `activity_events`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Primary key. |
| `website_id` | `uuid` | No | Target website. |
| `actor_user_id` | `uuid` | Yes | Acting user; null for a system-triggered event. |
| `action_type` | `text` | No | Stable event key, e.g. `website.created`, `draft.updated`, `website.published`, `website.expired`, `website.reactivated`, `website.suspended`, `website.unsuspended`, `ownership.transferred`. |
| `target_type` | `text` | No | Target category, such as website, draft, version, membership, or asset. |
| `target_id` | `uuid` | Yes | Target record ID where applicable. |
| `metadata` | `jsonb` | No | Minimal, allowlisted context; never secrets or credentials. |
| `occurred_at` | `timestamptz` | No | Event instant, UTC. |

Constraints: PK `(id)`; FK website → website with `ON DELETE RESTRICT`; FK actor → user with `ON DELETE RESTRICT`; check metadata is an object. Index `(website_id, occurred_at DESC)` and `(actor_user_id, occurred_at DESC)`. Events are append-only to the application. Avoid copying full content into metadata; draft-change logs may record changed field names or revision numbers, not sensitive values. Expiration can be computed on reads; an `website.expired` event is recorded only if/when an explicit lifecycle job or request records that transition, not required for correct enforcement.

## 5. Content model: relational columns and JSONB

Use JSONB for the template-specific draft and version `content` / `content_snapshot`. A cafe template schema should define stable keys and validation for:

- `business`: display name, description, phone/email/contact links, address/location, opening hours, social links, WhatsApp link.
- `hero`: text and optional asset ID.
- `about`: text and optional asset ID.
- `menu`: ordered categories and ordered items; item name/description, price, currency, optional image asset ID, availability/display fields as decided by template design.
- `gallery`: ordered asset IDs and optional captions/alt text.
- `sections`: visibility/order for supported named sections.
- `theme`: bounded design tokens/options, not arbitrary CSS or executable code.
- `seo`: title, description, optional social-sharing image asset ID.

All text fields accept Unicode. The exact content schema and validation rules belong to template/API design; PostgreSQL checks only general JSON shape and cannot replace schema validation. Validate on draft writes and again before publish. Reject asset references that do not belong to that website. Use relational columns for fields frequently joined, constrained, indexed, or used for authorization/lifecycle (IDs, user/site relationships, slug, status, expiry, version number, template identity, session expiry). Use JSONB for nested, versioned presentation content and do not duplicate the current business profile in a separate row.

Implementation note: the shared contracts and renderer registry support café template versions 1, 2, and 3. New and upgraded content uses the registered current version; existing v1/v2 drafts and immutable snapshots remain readable through their original schema/renderer. The existing JSONB and template identity columns are reused for content versions. Product/category draft data is relational and is composed into the immutable publication snapshot. Image fields accept HTTP(S), bundled `/assets/` references, or UUID `/media/` references. The API verifies media ownership against `media_assets` and stores bytes through the local filesystem provider selected by `MEDIA_STORAGE_DIR`; PostgreSQL keeps metadata only. Uploads remain limited to JPEG and PNG.

## 6. Integrity, deletion, and tenant isolation

- Use foreign keys for every identity relationship. Prefer `ON DELETE RESTRICT` for users, websites, versions, memberships, assets, and events so accidental deletion cannot erase history or break exports. MVP has no permanent-delete workflow.
- Website-scoped child tables carry `website_id`. For relational references between child rows, use composite unique keys and composite FKs, e.g. `(website_id, asset_id) → media_assets(website_id, id)`, to prevent cross-tenant linking. The published-version pointer uses the same pattern.
- The content JSON asset IDs cannot be protected by a normal FK. Validate website ownership in service logic; if that risk proves unacceptable, introduce normalized `website_content_assets(website_id, content_revision/version_id, asset_id, usage)` references with composite FKs. This is a deliberate JSONB integrity trade-off.
- Slugs are unique globally for the MVP path; reserve retired slugs if route stability/SEO requires it. Slug reuse policy remains open.
- Apply the application-managed `updated_at` policy consistently to every update of `users`, `websites`, `website_drafts`, `website_memberships`, and `media_assets`. Creation and event times are UTC instants.
- Do not cascade-delete expired websites, content, versions, or assets. Expiration is a computed delivery state. A later permanent-delete feature needs explicit authorization, retention/export policy, and deletion behavior.
- Index FK columns used for lookups where PostgreSQL does not create an index automatically. PostgreSQL creates indexes for PK/unique constraints, but not generally for FK columns.
- JSONB GIN indexes are not recommended initially: public lookup is by slug, and content is loaded as a whole. Add a targeted index only if measured queries need it.

## 7. Lifecycle and expiration behavior

`websites.status` represents administrative availability (`active` or `suspended`); `expires_at` represents a scheduled cutoff. On every public request, backend logic checks both against current UTC time. Suspension and expiration both prevent normal content delivery, but produce different lifecycle reasons and admin actions. The current public resolver returns distinct branded 503 responses for suspended and expired sites, and 404 for missing/unpublished sites. Keep the published pointer and all content/assets intact.

Account subscription/trial lifecycle is independent of these website fields. Lifecycle transitions do not write website status or expiry; the public access resolver checks account eligibility alongside website status, website expiry, and publication state. The current lifecycle includes the 168-hour subscription grace period: eligible public delivery continues during grace while customer editing/publishing is restricted. Trial duration is configurable, with an initial/default duration of 24 hours. Existing `lifecycle_suspended` markers are preserved by lifecycle processing and do not automatically reactivate. An explicit authorized website status change may clear the marker; account restoration alone does not change website state.

An admin reactivating an administratively suspended site sets `status = 'active'`. An admin reactivating an expired site also clears or extends `expires_at`; merely setting active status cannot bypass the elapsed expiry. Record status and expiration changes in `activity_events`. Subscription, renewal, grace, and payment workflows are separate account-level operations and do not change website expiry. Expiration and account suspension do not delete website data.

## 8. Example data flows

### Create and edit a platform-managed site

1. Insert the administrator in `users` through secure provisioning.
2. Create `websites` with a unique slug, creator ID, `status='active'`, and optional expiry. Do not create an owner membership.
3. Create `website_drafts` with initial validated JSONB, `revision=1`, and the cafe template key/revision.
4. Register uploads in `media_assets`; draft content refers to stable asset IDs after website ownership validation.
5. Update the draft using the expected revision; increment `revision` and write an activity event as appropriate.

### Publish or republish

1. Read the draft and validate its template schema and all asset references.
2. In one transaction, allocate `MAX(version_number)+1` for the website under a lock/serialized counter strategy, insert immutable `website_versions`, update `websites.published_version_id`, and write the publish activity event.
3. Composite FK verifies the pointed version belongs to this website. If any step fails, transaction rollback preserves the prior pointer.

### Expire and reactivate

At request time, backend compares `expires_at` with UTC now; no deletion or mandatory cron transition is needed. For reporting, an optional scheduled process may write a one-time event, but it must not be the enforcement mechanism. Reactivation updates expiry/status under authorization and records the action.

### Customer onboarding and first website

1. Registration inserts a client user; the current customer-plan assignment defaults follow the later plan-catalog migrations (including `legacy_free` for unpaid-draft access), not only the original 0013 seed behavior.
2. Progress updates merge validated fields into `users.onboarding_data` and update `onboarding_step`. The API does not accept plan, role, or completion fields from the client.
3. Website creation locks the customer row, checks active status and assigned-plan capacity, then reuses `createWebsite` to create a valid café v3 draft, Owner membership, and activity event.
4. The same transaction inserts the request fingerprint and marks first onboarding complete. Failure rolls back the full creation. Public resolution continues to use only the published-version pointer.

### Future ownership transfer

Require the receiving user and a completed transfer workflow. In a single transaction, change website memberships so exactly one owner remains, remove the former operator's ordinary membership when applicable, insert transfer history and an activity event. The `created_by_user_id` remains unchanged as historical creator and is not an access grant.

## 9. Index and constraint summary

| Table | Important indexes / constraints |
| --- | --- |
| `users` | PK id; unique normalized email. |
| `user_sessions` | Unique secret hash; `(user_id, expires_at)`; `expires_at`. |
| `websites` | Unique slug; `(status, expires_at)`; created-by FK; composite current-version FK. |
| `website_drafts` | PK/FK website_id; updated-by FK; positive revision; JSON object check. |
| `website_versions` | Unique `(website_id, id)`, `(website_id, version_number)`; `(website_id, published_at DESC)`; same-site source-version FK. |
| `website_memberships` | Unique `(website_id, user_id)`; partial unique `(website_id) WHERE role='owner'`; FKs to site/user. |
| `customer_plans` | Plan-key primary key; website limit is positive or `NULL` for unlimited. |
| `customer_plan_assignments` | User primary key; plan FK and plan-key index. |
| `customer_website_creation_requests` | User/fingerprint primary key; 64-hex fingerprint check; website/user FKs. |
| `ownership_transfers` | `(website_id, completed_at DESC)`; FKs; distinct from/to check when from is present. |
| `media_assets` | Unique `(provider, storage_key)` and `(website_id, id)`; website-scoped lookup index as usage requires; positive size/dimensions. |
| `activity_events` | `(website_id, occurred_at DESC)`; `(actor_user_id, occurred_at DESC)`; object metadata check. |

This is a summary of foundational indexes and constraints, not a complete current-schema index list. Later migrations add indexes, triggers, functions, permissions, and constraints for subscriptions, plans, notifications, delivery, lifecycle workers, and other domains; consult the ordered migration files for their exact definitions.

The publishing version number allocation must be concurrency-safe. A transaction can lock the parent website row before calculating the next number; do not rely on an unlocked `MAX()+1` under concurrent publishes.

Implementation status: the API follows this lock order, validates the saved draft revision and registered template content, verifies referenced media records are owned by the same website and readable from the configured local provider, and transactionally inserts a new version, updates the website pointer, and records the publishing administrator. Public lookup joins only the current pointer to `website_versions`; it does not read `website_drafts`. The existing migrations already provide these columns, the immutable-version trigger, and the same-website pointer constraint, so this publishing step requires no schema migration.

The café v3 catalog uses normalized `website_product_categories` and `website_products` draft tables (migration 0010). Migration 0004 creates the nullable `media_assets.original_filename` field; migration 0011 adds its validation constraint. Product/category mutations share the website draft revision and activity history. Publishing reads the normalized catalog under the same transaction, includes only published products in the immutable snapshot, and updates the live pointer atomically. Migrations are additive and must be applied explicitly before deploying v3 product editing.

## 10. Implemented capabilities and future compatibility

- **Customer accounts and website teams:** customer registration, owner/editor/viewer memberships, team invitations, customer authorization, and account-wide suspension/restoration are implemented. A complete ownership-transfer request workflow is not implemented; transfer history tables do not by themselves provide that workflow.
- **Independent export/migration:** website-scoped records, structured content, immutable snapshots, template identifiers/revisions, and provider/storage keys support inventory and extraction. Export format, code licensing, template dependencies, and secret scrubbing need a future specification.
- **More templates:** `template_key` and `template_revision` are stored with draft and each snapshot; add schemas/renderers without changing website identity.
- **Custom domains:** future domain table can reference `website_id`; do not add it until domain verification and routing are designed.
- **Subscriptions/payments:** account subscriptions, billing periods, grace, plan pricing/configuration, payment requests, and administrative cash records are implemented in application/schema. An external payment gateway is not integrated. Website `expires_at` remains an independent administrator-controlled website cutoff, not a subscription ledger.
- **Analytics and reviews:** website analytics and review functionality exist. Long-term retention, export, and production operations remain separate decisions; activity events are not a visitor analytics store.
- **Business grouping:** only add a separate business entity if multiple sites/shared profile ownership become a real requirement.

## 11. Original migration dependency order

The list below records the original foundational dependencies for migrations 0001–0008. The current source sequence continues through 0066 as summarized above and documented in `database/migrations/README.md`; it is not an applied-state report.

1. `users` (including secure initial-admin provisioning strategy).
2. `websites` (initially without its published-version FK, since versions do not exist yet).
3. `user_sessions` and `website_memberships`.
4. `media_assets`.
5. `website_drafts`.
6. `website_versions`, including same-site source reference.
7. Add the deferred composite `(websites.id, published_version_id)` FK to `website_versions(website_id, id)`.
8. `ownership_transfers` and `activity_events`.
9. Supporting indexes/check constraints not conveniently introduced with the table definitions; add data-validation/backfill steps only if existing rows require them.

Keep each real migration ordered and explicit, and do not apply schema changes automatically at production startup, consistent with the blueprint.

## 12. Remaining database and operational decisions

1. Permanent deletion, retention, and customer export policy. Current expiration/account suspension preserves website content and history; there is no general permanent-delete workflow.
2. Whether JSON asset references should eventually gain relational database enforcement. Current application services validate media ownership before writes/publication.
3. Activity/audit retention and export requirements, including privacy treatment of long-lived support and billing history.
4. Whether businesses need a shared grouping/profile entity for multiple websites. Current business presentation remains in website content.
5. Production hosting, durable object/media storage, backup/restore, and operational recovery procedures.

## 13. Quality review against the approved blueprint

- **Ownership:** Platform role is independent of website membership/owner. A new site can exist with a creator and zero client owners; creator identity is historical and grants no site ownership by itself.
- **Transfer:** Current owner is represented only by the owner membership; partial unique index allows at most one. Transfer history does not become a competing current-owner field. Former operator membership can be removed while creator attribution remains.
- **Independent migration:** Structured, website-scoped content, versions, template revisions, and provider-neutral asset IDs/keys can be extracted. Portability and licensing still require future product decisions.
- **Version integrity:** Composite FK ties `(website_id, published_version_id)` to a version belonging to the same website; source version also uses same-site composite FK.
- **Tenant integrity:** Relational child records include website ID and can use composite FKs. JSONB asset references require service validation or future normalization, explicitly documented.
- **Lifecycle:** Administrative suspension is stored; expiration is computed from UTC `expires_at`. Neither removes content, assets, nor versions. Permanent deletion is separate and unresolved.
- **Blueprint consistency:** React + Vite client and SSR builds serve `/site/:slug`; Express remains responsible for published-data/lifecycle resolution and React rendering receives validated content only. Hosting-provider choice remains open; future features and English/Unicode localization preparation are retained.

No genuine contradiction with `TECHNICAL_BLUEPRINT.md` was found. A specific design choice made here is to keep business profile fields inside the versioned content rather than add a separate `businesses` table; rationale and the revisit trigger are documented above.
