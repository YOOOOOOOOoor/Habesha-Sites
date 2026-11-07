# Habesha Sites — Database Design

**Status:** Step 2 proposal derived from the approved `TECHNICAL_BLUEPRINT.md`
**Database:** PostgreSQL
**Scope:** Logical schema design only. This document is not an executable migration or application implementation.

## 1. Database architecture overview

Use one PostgreSQL database with a shared schema and explicit `website_id` scoping for all website-owned records. Use UUID primary keys for records that may be referenced across services or included in future exports. Use `timestamptz` for instants, stored and returned in UTC. Use relational columns for identity, relationships, lifecycle, concurrency, lookup, and integrity; use JSONB for validated, template-specific content snapshots and small flexible metadata.

All `updated_at` columns are application-managed. There are no database update triggers: every application operation that changes a row with `updated_at` must set it consistently, including changes to `users`, `websites`, `website_drafts`, `website_memberships`, and `media_assets`. Inserts may use the database default; that default does not update the value on later writes.

Authentication is server-session based. The browser receives a Secure, HttpOnly cookie containing an opaque session secret; the database stores only a cryptographic hash of that secret. Never place authentication tokens in `localStorage` or activity metadata.

All table definitions below are proposals. Types such as `uuid`, `text`, `integer`, `boolean`, `numeric`, `jsonb`, and `timestamptz` are PostgreSQL types. `NOT NULL` is indicated as required; otherwise the column is nullable. Checks and composite foreign keys are part of the design even if implementation later chooses different constraint names.

## 2. Entity relationships

```mermaid
erDiagram
    USERS ||--o{ USER_SESSIONS : has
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

## 3. Proposed table inventory

| Table | Purpose |
| --- | --- |
| `users` | Platform operators now; future staff and client identities. Platform role is not website ownership. |
| `user_sessions` | Revocable server-side sessions stored by secret hash. |
| `websites` | Stable public site identity, creator, slug, lifecycle controls, and current publication pointer. |
| `website_drafts` | One mutable working content record per site, with optimistic revision. |
| `website_versions` | Immutable validated snapshots and publication history. |
| `website_memberships` | Website-level access and optional current ownership. Initially no client owner is required. |
| `ownership_transfers` | Historical record of completed ownership changes and associated actors. |
| `media_assets` | Website-scoped, provider-neutral metadata for externally stored files. |
| `activity_events` | Audit-oriented record of important website actions. |

Business information is stored in the draft/version content, rather than a separate `businesses` table. The MVP has one business presentation per website and does not define independent business identity, multi-site grouping, or shared business profiles. Keeping it in the validated content snapshot gives draft/preview/publish a single source of truth and makes snapshots/export self-contained. If later product requirements need one business to own several sites or share profile fields, introduce a stable `businesses` entity then, with explicit rules for which profile revision each website version snapshots; avoid duplicating mutable profile fields now.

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

Constraints: primary key `(id)`; unique normalized email (recommend storing a normalized lowercase email and enforcing `UNIQUE(email)`, with normalization in application); check `platform_role IN ('admin','staff','client')`. A future role model can evolve without changing website membership semantics. Prevent deletion of users referenced as creators, publishers, event actors, or transfer participants; deactivate accounts instead. Initial admin provisioning must be a controlled setup operation, not a default password committed to source.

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

### 4.3 `websites`

| Column | Type | Null? | Purpose |
| --- | --- | --- | --- |
| `id` | `uuid` | No | Stable internal primary key. |
| `slug` | `text` | No | Unique normalized public path key for `/site/:slug`; not a secret. |
| `status` | `text` | No | Administrative state: `active` or `suspended`. Expiration is derived separately. |
| `expires_at` | `timestamptz` | Yes | UTC expiration instant; null means no scheduled expiration. |
| `created_by_user_id` | `uuid` | No | Creator identity, distinct from owner; FK to `users(id)`. |
| `published_version_id` | `uuid` | Yes | Current publication; null until first successful publish. |
| `created_at` | `timestamptz` | No | Creation instant. |
| `updated_at` | `timestamptz` | No | Last website-level change. |

Constraints: PK `(id)`; unique `(slug)`; check status is in `('active','suspended')`; FK `created_by_user_id → users(id) ON DELETE RESTRICT`; composite FK `(id, published_version_id) → website_versions(website_id, id)`, with `published_version_id` nullable before first publish and the FK configured `DEFERRABLE INITIALLY DEFERRED` to permit a publish transaction to insert a version then set the pointer. Under PostgreSQL's default `MATCH SIMPLE`, a null version pointer needs no matching version; when non-null, the composite FK enforces same-site ownership. The composite FK must use `ON DELETE RESTRICT`. Index `(status, expires_at)` for lifecycle administration and `(created_at)` for listing. Slug normalization/case rules must be consistent; recommend lowercase URL-safe slugs and a check constraint for the chosen allowed character set.

No persisted `expired` status is needed. Effective public state is computed by backend logic: `suspended` if administrative status is suspended; otherwise expired when `expires_at <= current UTC time`; otherwise active. This avoids scheduled-job lag or inconsistent stored “expired” flags. A site with no publication cannot serve a normal published page. Admin reactivation of an expired site requires clearing/extending expiration; clearing expiration should be an explicit authorized action and audited. Administrative suspension is changed independently through `status`.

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

Constraints: PK `(id)`; unique `(provider, storage_key)`; unique `(website_id, id)` for composite website-scoped references; FK `website_id → websites(id) ON DELETE RESTRICT`; FK creator → user with `ON DELETE RESTRICT`; check size positive and optional dimensions positive; check `media_type` is one of `image/jpeg`, `image/png`, `image/webp`, or `image/avif`. Keep the future upload validator's allowlist identical to this database constraint. The SQL constraint checks only the declared MIME value; it does not prove the uploaded file's bytes match that value, so upload processing must verify file content. Content references an asset by stable asset ID, not Cloudinary URL or provider-specific transformation URL. To enforce that a JSON content reference belongs to the same website, validate it in the application (or normalize references into a relational join table if stronger DB-enforced guarantees become necessary). Do not store binary data in PostgreSQL. Provider URLs may be derived for delivery and must not be the portability identity.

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

`websites.status` represents administrative availability (`active` or `suspended`); `expires_at` represents a scheduled cutoff. On every public request, backend logic checks both against current UTC time. Suspension and expiration both prevent normal content delivery, but produce different lifecycle reasons and admin actions. For expired sites return the branded suspension page and a deliberate non-success status; exact status code is left for public response design. Keep the published pointer and all content/assets intact.

An admin reactivating an administratively suspended site sets `status = 'active'`. An admin reactivating an expired site also clears or extends `expires_at`; merely setting active status cannot bypass the elapsed expiry. Record status and expiration changes in `activity_events`. No subscription, renewal, grace-period, payment, or deletion workflow is implied.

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
| `ownership_transfers` | `(website_id, completed_at DESC)`; FKs; distinct from/to check when from is present. |
| `media_assets` | Unique `(provider, storage_key)` and `(website_id, id)`; website-scoped lookup index as usage requires; positive size/dimensions. |
| `activity_events` | `(website_id, occurred_at DESC)`; `(actor_user_id, occurred_at DESC)`; object metadata check. |

The publishing version number allocation must be concurrency-safe. A transaction can lock the parent website row before calculating the next number; do not rely on an unlocked `MAX()+1` under concurrent publishes.

## 10. Future compatibility (preparation only)

- **Multiple administrators/staff:** `users.platform_role` and server-side authorization can extend; no admin-management UI or complex role matrix is required now.
- **Client accounts and transfer:** client users gain website memberships; the owner role and transfer history are already modeled. No client auth flow or transfer request table is needed for MVP.
- **Independent export/migration:** website-scoped records, structured content, immutable snapshots, template identifiers/revisions, and provider/storage keys support inventory and extraction. Export format, code licensing, template dependencies, and secret scrubbing need a future specification.
- **More templates:** `template_key` and `template_revision` are stored with draft and each snapshot; add schemas/renderers without changing website identity.
- **Custom domains:** future domain table can reference `website_id`; do not add it until domain verification and routing are designed.
- **Subscriptions/payments:** future subscription periods and payment records can reference website/account; do not create speculative payment tables now. MVP `expires_at` is not a subscription ledger.
- **Analytics:** future aggregate/event pipeline can reference site and time; do not record visitor-level data in activity events or add analytics tables now.
- **Business grouping:** only add a separate business entity if multiple sites/shared profile ownership become a real requirement.

## 11. Proposed migration order

This is a logical dependency order only; no migration files are created in this step.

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

## 12. Unresolved database decisions

1. UUID generation location and implementation (`gen_random_uuid()` in PostgreSQL or application-generated UUIDs).
2. Exact email normalization/case-folding and account uniqueness policy.
3. Whether role values remain checked text or become PostgreSQL enums; checked text is easier to evolve.
4. Exact slug character rules, reserved names, and whether a changed/retired slug remains reserved.
5. Whether JSON asset references are sufficient with application validation or require a relational reference table at MVP launch.
6. Whether activity events for individual draft edits are emitted on every save or only for selected significant changes, and retention policy.
7. Session idle/absolute lifetime, cleanup retention, and password reset/session invalidation policy.
8. Exact public status code for branded expired/suspended responses and whether a persisted expiration event is needed for reporting.
9. Permanent deletion policy (if any), including retention/export requirements. Expiration does not delete.
10. Exact initial cafe content schema, currency representation for prices, and whether menu item price needs decimal text/structured currency fields; finalize with template/API design. Avoid floating-point money representation; use integer minor units plus currency or a validated decimal representation.
11. Whether a future business grouping entity is needed if businesses can own multiple websites; current recommendation is to keep the MVP profile in site content.

## 13. Quality review against the approved blueprint

- **Ownership:** Platform role is independent of website membership/owner. A new site can exist with a creator and zero client owners; creator identity is historical and grants no site ownership by itself.
- **Transfer:** Current owner is represented only by the owner membership; partial unique index allows at most one. Transfer history does not become a competing current-owner field. Former operator membership can be removed while creator attribution remains.
- **Independent migration:** Structured, website-scoped content, versions, template revisions, and provider-neutral asset IDs/keys can be extracted. Portability and licensing still require future product decisions.
- **Version integrity:** Composite FK ties `(website_id, published_version_id)` to a version belonging to the same website; source version also uses same-site composite FK.
- **Tenant integrity:** Relational child records include website ID and can use composite FKs. JSONB asset references require service validation or future normalization, explicitly documented.
- **Lifecycle:** Administrative suspension is stored; expiration is computed from UTC `expires_at`. Neither removes content, assets, nor versions. Permanent deletion is separate and unresolved.
- **Blueprint consistency:** React + Vite client and SSR builds serve `/site/:slug`; Express remains responsible for published-data/lifecycle resolution and React rendering receives validated content only. Hosting-provider choice remains open; future features and English/Unicode localization preparation are retained.

No genuine contradiction with `TECHNICAL_BLUEPRINT.md` was found. A specific design choice made here is to keep business profile fields inside the versioned content rather than add a separate `businesses` table; rationale and the revisit trigger are documented above.
