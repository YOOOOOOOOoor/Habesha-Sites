# PostgreSQL migrations

Migration files are forward-only SQL named with a zero-padded sequence and a short `snake_case` description, for example `0001_create_users.sql`. The runner applies lexical/numeric sequence order, rejects duplicate sequence numbers, stores a SHA-256 checksum in `public.schema_migrations`, and refuses to continue if an applied migration is changed or its file is missing. Do not edit or remove an applied migration; add a later migration instead.

## Inspect status

The command requires an exact `HOST:PORT/DATABASE` confirmation matching the effective target parsed with `pg`'s PostgreSQL connection-string parser. The CLI rejects missing ports, multiple target options, database query overrides, host lists/socket paths, and conflicting URL/query host or port values. Credentials and other secret options are never included in the displayed target. Status inspection does not create or modify the migration history table.

```powershell
npm run db:migrate:status -- --confirm-target db.example.net:5432/habesha_sites
```

## Apply migrations

Review status and the SQL first. Back up the intended database and verify its restore procedure before execution. Then run:

```powershell
npm run db:migrate -- --confirm-target db.example.net:5432/habesha_sites
```

Before applying migrations, explicitly set `DATABASE_TARGET_CLASS` to `development`, `test`, or `production`. This is an operator classification of the configured database target; it is independent of `NODE_ENV`, and there is no hostname/provider guessing. A missing or unsupported classification stops writes. Production writes additionally require `--allow-production`, even when `NODE_ENV` is unset or says `development`. Review that the classification accurately describes the confirmed target. The CLI validates the target and classification before it constructs a pool or opens a connection. It logs the effective host/database target, never the connection URL or credentials. Migrations are not run by `npm install`, app startup, builds, or tests.

## Dedicated QA migration workflow

QA and development use separate configured PostgreSQL targets. The approved QA host, port, database name, role, PostgreSQL major version, and data directory are defined once in `apps/api/src/database/qaDatabaseConfig.json`; the QA API launcher, migration launcher, and live identity verifier all read that configuration.

Do not use the generic `npm run db:migrate` or `npm run db:migrate:status` commands for QA. Outside QA mode, those commands load the root `.env` and use its ordinary `DATABASE_URL`, which may point to `habesha_sites_dev`. `DATABASE_TARGET_CLASS=test` and `--confirm-target` are not evidence that a live server is QA.

From the repository root, use the dedicated PowerShell launcher to check status:

```powershell
.\apps\api\scripts\migrate-qa.ps1 -Operation Status
```

To apply migrations, use the separate operation:

```powershell
.\apps\api\scripts\migrate-qa.ps1 -Operation Apply
```

Both operations prompt for the QA password using a secure prompt and pass it only through a process-scoped `PGPASSWORD`. The launcher builds the QA URL from the shared configuration, clears any inherited `DATABASE_URL`, restores the original process environment afterward, and never prints the password or full URL. QA configuration is required as process-supplied values; the QA migration entry point rejects missing values before loading API configuration, and QA mode does not load the root `.env`.

Before status or application, the migration CLI checks the exact configured URL target, connects, and verifies the live database name, login role, loopback server address, port, PostgreSQL major version, and data directory against the shared approved configuration. Any mismatch or query failure stops the operation before status inspection or migration writes. The target confirmation and `DATABASE_TARGET_CLASS=test` remain required controls, but neither substitutes for this live check.

For `Apply`, the runner takes its existing advisory lock, checks migration history, and prints the complete pending migration list before requesting the exact confirmation `APPLY <QA database name>`. No migration history table is initialized and no migration SQL is run unless that confirmation matches. The runner then rechecks history under the lock and refuses if the pending set changed. Applying through `0072` can apply every earlier pending migration too; it does not skip earlier pending versions to apply only `0071` and `0072`.

Before applying, verify a current backup and a tested restore procedure for the intended QA database. Review the complete status and pending list, investigate checksum or out-of-order history errors, and stop if the live identity check fails. These launchers do not verify that a backup exists or that a restore has succeeded.

The PostgreSQL role `habesha_sites_app` must be created by the database operator before applying migration `0050_pricing_promotions.sql`; migrations `0050` and later grant selected application permissions to that role. The migrations do not create or alter database roles.

Migration `0009_create_auth_login_attempts.sql` adds PostgreSQL-backed login-attempt storage required by the administrator login limiter. It stores HMACed account/source identifiers and timestamps, not raw emails or IP addresses. Login depends on this table; deployments without migration `0009` applied cannot complete login. Its presence in source does not mean it has been applied. Rollback failure during either migration execution or migration-history table initialization causes the checked-out client to be discarded, even if advisory unlock succeeds.

Migration `0012_add_normalized_email_unique_index.sql` adds a unique expression index on `lower(btrim(users.email))` for normalized customer registration. The existing website_memberships user index supports customer-scoped reads. Before applying it to a database with existing users, check for duplicate normalized email values; the unique index intentionally fails rather than merging or changing accounts. This migration reuses the existing `website_memberships` table and adds no plan, subscription, or payment schema.

Migration `0013_customer_plans_and_onboarding.sql` seeds persistent Free (1 website), Basic (1 website), and Premium (unlimited website) definitions without prices or billing fields. It adds one current customer plan assignment, assigns Free to existing clients only where no assignment exists, and creates an insert trigger to assign Free to new client accounts. It also adds validated onboarding progress columns and idempotent customer website-creation fingerprints. Existing customers with an Owner membership are marked as having completed first-site onboarding using their earliest owned website; ownership itself remains determined by `website_memberships`. Review this backfill against the intended development database before applying.

Migration `0014_customer_password_reset_tokens.sql` adds one-time customer reset-token hashes with expiry/consumption timestamps. Reset completion changes the customer's Argon2id password hash and revokes all current sessions in one transaction. The migration does not modify or backfill existing accounts. Customer password recovery also requires `MAIL_HOST`, `MAIL_USER`, `MAIL_PASSWORD`, and `MAIL_FROM` to be configured together (optional `MAIL_PORT` and `MAIL_SECURE`); without a mail sender, the API reports that recovery is unavailable. Adding this migration does not apply it.

Migration `0015_plan_entitlement_engine.sql` copies the established website limits into a typed entitlement registry and seeds registered feature flags and nullable limits for Free, Basic, and Premium. It adds time-bounded plan overrides and append-only audit history. Customer changes that add pages, advanced design settings, menu entries/categories, or gallery images resolve their plan entitlements transactionally. Nullable numeric limits remain unlimited; lowering a limit does not delete or prevent edits to existing content. The API requires this migration before entitlement endpoints or customer writes backed by the new registry can operate; applying it is an explicit operator action.

Migration `0016_customer_plan_management.sql` adds persisted plan prices, immutable pricing audit rows, customer plan-change requests with one active request per customer, and explicit administrator-approved assignment history. A request is not a subscription or payment. Approval of a paid plan request leaves the current assignment unchanged and marks it `awaiting_payment`; Free requests can be applied only through administrator approval of that customer's explicit request. No customer content is removed, and this migration is not automatically applied.

Migration `0018_payments_and_publication_controls.sql` adds manually reviewed CBE/Telebirr payment account instructions, private receipt metadata, immutable-at-submission plan price snapshots, one pending payment per approved plan-change request, review audit rows, and a publication approval setting defaulting to disabled. It does not seed payment account numbers or activate payment requests. Payment approval activates the associated awaiting-payment plan change and writes its assignment history inside one transaction. When publication approval is enabled, direct publishing fails closed until an approval workflow is provided. The migration is forward-only and is not applied automatically.

Migration `0023_plan_availability_audit.sql` adds immutable audit history for administrator changes to the existing `customer_plans.is_active` availability flag. It does not change plan availability, entitlements, prices, assignments, or customer records. It is forward-only and is not applied automatically.

Migration `0024_customer_lifecycle_trials.sql` separates acquisition type, subscription state, and trial state from account and website status. Existing clients are backfilled as active to preserve established access; new registrations begin as self-service and awaiting payment. It adds exactly 24-hour administrator trials with immutable audit history, and an explicit administrator-recorded cash-payment ledger. It does not create administrator customer accounts or apply itself. API access checks enforce trial expiry and suspend public websites while preserving all content.

Migration `0026_paid_plan_catalog.sql` preserves the stable `free`, `basic`, and `premium` plan keys while renaming them Essential, Professional, and Business Plus. Existing assignments keep the same keys and access. It adds a private inactive `legacy_free` entitlement profile for unpaid new registrations, adds audited public/private visibility, and stages ETB 100/300/500 price records inactive because the billing period is an administrator decision. Existing prices remain historical; old Free prices are deactivated and unresolved Free requests are closed so they cannot purchase Essential without a fresh review. The migration is forward-only and is not automatically applied.

Each migration runs in its own transaction while holding a PostgreSQL advisory lock. Its SQL and history row commit together. A failed migration is rolled back and execution stops; earlier successfully committed migrations remain applied. If rollback fails during either migration execution or history-table initialization, the runner preserves the original failure as the error's `cause`, records the rollback failure on the error, and discards the client instead of returning it to the pool—even if advisory unlock succeeds. Advisory unlock is confirmed; if cleanup fails, the connection is discarded and a migration error remains the primary error. The runner stops if an earlier local migration is pending while a later one is recorded as applied or if an applied history entry has no corresponding local migration file; it never backfills out of order. No automatic down migration is provided.

## Required checks before any real connection

1. Review every pending SQL file and the status output; investigate checksum mismatches or missing local files instead of bypassing them.
2. Confirm the host and database name shown by the CLI are the intended target. Do not assume a local server or use an unreviewed `.env` value.
3. Verify a current backup and a tested restore procedure. For production, schedule the change and obtain the required operator approval before using `--allow-production`.
4. Use an appropriately restricted database identity; do not use a superuser for routine migrations or application traffic.
5. Confirm whether the target is a fresh schema. This initial migration set does not baseline or adopt pre-existing tables.
6. Run status, review it, then explicitly apply. Stop on any failure and inspect trusted database logs before retrying.

Adding migration files does not apply them. Verify the intended target and migration history explicitly; no application startup, build, or test should run a migration implicitly.

Migration `0019_publication_approval_queue.sql` adds a unique pending publication request per website, an immutable validated content snapshot and base-live-version pointer, owner/reviewer identities, review outcomes, and append-only approval audit events. While pending, the live website pointer remains unchanged. Approval checks that the live pointer still matches the submitted base before creating a website version from the saved snapshot and moving the pointer. Rejection preserves the current live version. This migration is forward-only and must be reviewed and applied separately; adding this file does not apply it.

Migration `0020_team_invitations_and_customer_notifications.sql` adds hashed, expiring Editor/Viewer invitation records, customer-private notification rows, and hashed-source operation-rate-limit state. It preserves website and user history with restrictive foreign keys. Team invitations and notification rows are only available after this migration is explicitly applied; adding the file does not apply it.

Migration `0021_support_conversations.sql` depends on `0020`. It adds support conversations/messages, extends customer notification types, and registers `priority_support` with a restrictive `false` value for each configured plan. Existing admin plan entitlement controls can configure this code-owned feature after the migration is applied.

Migration `0022_analytics_and_reviews.sql` follows `0021`. It adds minimal pseudonymous website analytics events, bounded public-operation rate-limit state, and owner-moderated customer reviews. Analytics events older than 13 months are removed at most daily when public tracking receives traffic; deployments needing strict cleanup timing during no-traffic periods should schedule the same deletion predicate. Neither migration is applied automatically.

Migration `0027_primary_website_owner_invitations.sql` adds a separate seven-day primary Owner invitation table with SHA-256 token hashes, one pending invitation per website, and accepted/revoked/expired audit state. It does not create customers, memberships, or alter existing website ownership. It must be reviewed and applied explicitly after confirming the target and migration history; rollback is forward-only because accepted invitations and their ownership history must not be deleted.

Migration `0028_subscription_lifecycle_and_renewals.sql` adds account-level start and expiry dates, annual same-plan renewals, immutable subscription event history, legacy Business Plus manual activation event types, and subscription notification types. Existing active annual assignments receive a 12-month period based on their existing assignment timestamp. Only inactive `configure_period` catalog placeholders are converted to the configured ETB annual/manual model, preserving an already-active configured price. Review and apply this migration explicitly after confirming the target and migration history; it does not delete customer, assignment, payment, or notification records.

Migration `0029_platform_template_defaults.sql` adds isolated, revisioned platform master defaults for the six registered cafe designs and a separate table for platform-owned template images. It does not alter existing websites, drafts, published versions, memberships, or customer media. New website creation reads the selected defaults and copies referenced media into website-owned storage as part of the creation transaction. Review the actual database migration status and target before applying it; adding the file does not apply it.

Migration `0030_customer_reviews_all_plans.sql` is the temporary testing configuration for Customer Reviews: it sets only the `customer_reviews` feature to enabled for the three active/public plan keys (`free`, `basic`, and `premium`). The existing `customer_plan_entitlements` rows remain the central runtime availability configuration. To restore the intended Business Plus-only restriction later, change `free` and `basic` to `false` through Admin → Plan Features, or add a forward-only migration for those two rows; no application plan-name checks are needed. This migration changes no pricing, plan names, customer assignments, reviews, or other entitlements. Review migration status and target before applying; adding this file does not apply it.

Migration `0031_customer_review_library.sql` adds the account-owned testimonial library and website selection relation. It also permits `media_assets` rows to be account-owned while retaining all existing website-owned rows unchanged. The library and selection tables begin empty. This migration is proposed and has not been applied; it has no effects until explicitly run.

Migration `0032_product_specific_reviews.sql` adds optional catalog-product and embedded-menu-item references to the existing visitor review table. Existing rows remain general website reviews with no target reference. A composite foreign key prevents cross-website catalog-product references, and deleting a catalog product cascades only its product reviews. Embedded menu targets are validated against the website's current published content on submission and public reads. Separate indexes support target moderation and approved-public reads. Review statuses and existing general reviews are otherwise unchanged; adding this migration does not apply it.
Migration `0033_homepage_demo_template.sql` stores the public homepage café demonstration selection and append-only reasoned change history. The public projection exposes only the selected registered design. Apply this migration before using the Homepage Editor.

Migration `0034_homepage_content.sql` adds validated structured public homepage section content to the existing homepage settings row. It seeds the current homepage copy while retaining the café demo selection. Apply it after 0033 before using the complete Homepage Content workspace.

Migration `0035_remove_plan_and_review_approval.sql` moves legacy pending plan-change requests directly to `awaiting_payment` without changing assignments and removes that obsolete status from the request constraint and active-request index. It registers a customer notification for requests that proceed to payment, makes existing pending visitor reviews public without changing their content or rating, removes `pending` from the review status constraint, and permits approved reviews to be public without an administrator actor. It also allows customer-originated zero-price plan assignment history to have no administrator actor. It preserves review and plan-request rows and must be reviewed and applied explicitly; adding this file does not apply it.

Migration `0036_generated_cafe_templates.sql` adds a separate registry for validated declarative cafe design configurations. It stores structured JSON and generation metadata, never executable React, JavaScript, HTML, or CSS. Generated IDs use a distinct `generated-` namespace and target the existing `cafe` v3 content contract. Existing built-in defaults, customer assignments, drafts, and published snapshots are unchanged. Review the target and migration status before applying; adding this file does not apply it.

Migration `0037_generated_cafe_template_visibility.sql` adds an independent visibility flag for generated templates. Existing generated templates remain visible by default; hiding a template does not change its draft/active/archived lifecycle or delete its configuration. Apply it after 0036 before using generated-template selection lists.

Migration `0038_generated_template_homepage_demo.sql` adds an optional restrictive reference from the platform homepage demonstration to a saved generated template. The existing built-in demo ID remains the fallback, and no customer website assignment or published website snapshot is changed. Apply it after 0037 before selecting a generated design for the homepage demonstration; adding this file does not apply it.

Migration `0039_unified_template_visibility.sql` consolidates built-in and generated template visibility into one authoritative table, copying generated visibility values before removing the generated-only column. It also makes the homepage setting's built-in reference nullable so a generated selection stores exactly one active template reference. Existing homepage selections and generated visibility are preserved; it does not alter customer assignments, drafts, or published versions. Review migration history and take a database backup before explicitly applying it; adding the file does not apply it.

Migration `0040_website_generated_design_snapshots.sql` adds optional generated design JSON snapshots to website drafts, publication approval requests, and immutable published versions. New websites copy the selected visible generated design at creation, so later library edits or visibility changes do not alter existing websites. Existing websites remain unchanged with `NULL` snapshots. Apply this migration explicitly before deploying API code that reads or writes these columns; this migration is not applied by builds or tests.

Migration `0041_generated_template_content_defaults.sql` adds optional café v3 content defaults and a revision to generated templates, and permits generated-template IDs to own media in the existing platform template media store. Generated defaults are copied into new websites, while existing generated rows remain without persisted content until an administrator saves content defaults. Review and apply after `0040`; it is not applied automatically.

Migration `0042_homepage_website_examples.sql` adds administrator-managed public homepage examples and platform-owned preview image metadata. Apply after `0041` before deploying homepage example management; it does not change customer websites or media. This migration is not applied automatically.
The migration also replaces the former explanatory examples copy in saved homepage content with a heading only; managed example records now control whether the public section exists.

Migration `0045_backfill_subscription_event_period_links.sql` repairs missing links between committed subscription periods and their immutable source events after `0044`. It validates event existence, customer/plan identity, one period per event, and any existing link before inserting only missing rows. It does not update or delete historical records. Review the target and migration history before applying; PostgreSQL integration validation remains separate from source-level tests.

Migration `0047_subscription_controls.sql` adds independent cancellation, scheduled downgrade, and scheduled billing-period controls to canonical account subscriptions, plus customer actor identity and append-only event types. Schedules reference immutable plan configuration and price versions. It does not rewrite subscription, payment, cash, or website history and must be applied after `0046` before deploying Batch 3 API code; adding this file does not apply it.

Migration `0048_optional_free_downgrade_price.sql` corrects the Batch 3 downgrade constraint so an Essential downgrade can retain its immutable configuration snapshot without inventing a price version when the catalog has no valid Essential price. Paid downgrade targets still require both price version and billing period snapshots. Apply after `0047`; this migration does not rewrite history and is not applied automatically.

Migration 0050_pricing_promotions.sql adds monthly/yearly pricing mode metadata, separate scheduled percentage promotions and append-only promotion audit events, plus an immutable checkout pricing snapshot on new payment requests. Existing annual rows default to manual to preserve their configured values. The migration does not change existing subscription periods, historical prices, payments, Business Plus manual records, or expiry dates. Review migration history and the target before explicitly applying it; adding the file does not apply it.

Migration `0051_monthly_plan_price_versions.sql` expands the purchasable price-version terms check to include monthly and annual Essential/Professional pricing, while retaining manual Business Plus pricing and requiring positive amounts. It only replaces a constraint and does not rewrite price versions, payments, or subscription periods. Apply it explicitly after `0050` before using monthly recurring prices; adding this file does not apply it.

Migration `0053_entitlement_override_expiry_audit.sql` permits system-authored `override.expired` audit events and enforces one such event per override with a unique partial index. It leaves override rows and prior audit history unchanged. Apply it explicitly after `0052` before deploying the expiry worker; adding this file does not apply it.

Migration `0054_effective_dated_plan_configurations.sql` adds scheduled/active/cancelled lifecycle metadata to immutable plan configuration versions, prevents conflicting scheduled effective times, and adds append-only schedule/activation/cancellation audit events. Existing versions and customer snapshots are preserved. Apply explicitly after `0053` before deploying the scheduling API and activation worker; adding this file does not apply it.

Migration `0055_plan_configuration_schedules.sql` moves mutable pending/activated/cancelled state into a separate schedule table because configuration versions are protected by an immutable-row trigger. It revokes the lifecycle update grant on version rows, preserves all version data and audit history, and adds concurrency indexes and narrowly scoped schedule permissions. Apply explicitly after `0054` before deploying the corrected activation worker.

Migration `0057_customer_account_audit_events.sql` adds immutable, account-scoped suspension and restoration audit events. It uses the existing `users.is_active` account state and does not alter websites or subscriptions. Apply explicitly before deploying the Step 5.7 account status endpoints; adding the file does not apply it.

Migration `0060_customer_lifecycle_deadline_indexes.sql` adds partial indexes for active subscription, grace-period, and trial deadlines scanned by the lifecycle worker. It preserves lifecycle rows and history. Apply explicitly after `0059` before deploying the scheduled lifecycle worker; adding the file does not apply it.

Migration `0061_subscription_billing_period_notification.sql` extends the customer notification type constraint for a changed next-renewal billing period. It preserves all notification history. Apply explicitly after `0060` before deploying the notification change; adding the file does not apply it.

Migration `0062_notification_delivery_reliability.sql` adds nullable stable source-event identities with a partial unique index, retained delivery-attempt records, and an explicit uncertain SMTP outcome. Existing notifications and delivery rows remain in place; expired pre-migration sends without attempt evidence are treated as uncertain by the worker. Apply after `0061` before deploying the reliability changes; adding the file does not apply it.

Migration `0063_admin_email_delivery_reconciliation.sql` preserves each original email delivery while allowing explicitly requested resends linked to that original. It adds append-only administrator reconciliation history and evidence/reason constraints. Apply after `0062`; this migration is not applied automatically.

Migration `0064_subscription_expiry_reminders.sql` records one 7-day and one 1-day reminder for each finite subscription expiry, and extends customer notification types for those reminders. It preserves existing notification and delivery history and must be reviewed and applied explicitly after `0063`; adding this file does not apply it.

Migration `0065_subscription_expiry_reminder_app_permissions.sql` grants `habesha_sites_app` read and insert access to the immutable expiry reminder ledger. It does not grant update or delete access. Apply explicitly after `0064`; adding this file does not apply it.

Migration `0067_fixed_monthly_plan_premium.sql` adds nullable fixed monthly premium metadata to current plan prices and immutable price versions. Existing monthly/yearly amounts, payment snapshots, and subscription periods are unchanged; NULL on an existing monthly row identifies a legacy price whose premium was not recorded. Apply after `0066` before deploying the fixed-premium pricing service; adding this file does not apply it.

Migration `0068_business_plus_recurring_billing.sql` permits positive purchasable monthly and annual price versions for all commercial plans, permits Business Plus same-plan renewals, and deactivates legacy Business Plus/manual catalog offers. Immutable cutover manual price versions and all payment/subscription history remain unchanged; the price-version constraint retains a narrow cutover-only compatibility allowance. Renewal preference values, including historical `manual`, are not converted. Apply explicitly after `0067` before enabling Business Plus recurring pricing; adding this file does not apply it.

Migration `0071_generated_template_category.sql` adds a generated-template category with `cafe-bakery` as the backward-compatible default for all existing and future records. It does not change template IDs, content, configurations, visibility, or assignments. Apply explicitly before deploying code that reads the category; adding this file does not apply it.

Migration `0072_shared_template_defaults.sql` extends built-in template defaults and media identity constraints to the two implemented Restaurant templates while retaining all six Café IDs. It preserves current defaults and media rows. Apply explicitly after `0071` before enabling Restaurant default editing and creation; adding this file does not apply it.

Migration `0076_ecommerce_orders.sql` adds website-scoped guest order and immutable item snapshot tables, uniqueness for public references and idempotency keys, inbox indexes, the `order_create` public-operation rate-limit value, and limited API-role table permissions. It does not modify existing websites, products, customer data, template assignments, or published content. Apply explicitly after `0075` before deploying Phase 3 order endpoints; adding this file does not apply it.

Migration `0077_ecommerce_template_allowlists.sql` adds `ecommerce-brutalist` to built-in platform template defaults and media constraints while retaining all prior built-in IDs and the generated-media ID rule. It does not modify existing defaults, media, assignments, or website content. Apply explicitly after `0076` before deploying E-commerce platform default and media management; adding this file does not apply it.

Migration `0078_template_featured_state.sql` adds independent Featured state and selection time to the existing unified template visibility records. Existing template visibility and assignments are preserved; the three templates already explicitly used beside the homepage hero are retained as the initial Featured selection in their current display order. Apply explicitly after `0077` before deploying Featured template management and homepage hero previews; adding this file does not apply it.

Migration `0079_one_time_test_plan.sql` adds the private Test Plan catalog/configuration, records immutable once-per-customer grants against canonical subscription history, and adds the grant event type. Apply explicitly after `0078` before deploying the Test Plan API or UI; adding this file does not apply it.

Migration `0080_customer_activated_test_plan.sql` adds customer actor attribution to Test Plan subscription and assignment history while preserving prior admin-grant records. Apply after `0079` before deploying customer self-activation; adding this file does not apply it.

Migration `0081_customer_activation_configuration_provenance.sql` allows immutable configuration snapshots created by customer-activated Test Plan while preserving the existing provenance values and configuration rows. Apply after `0080` before deploying the Test Plan activation service; adding this file does not apply it.

Migration `0083_persistent_owner_invitation_links.sql` adds nullable AES-256-GCM token storage for website Owner invitations. Legacy pending links remain usable if already held by the invitee; their hashes cannot recover the link for admin display, so an administrator can replace them to issue a persistently retrievable link. New links remain hash-validated and single-use. Apply explicitly before deploying persistent Owner link retrieval; adding this file does not apply it.

Migration `0084_persistent_team_invitation_links.sql` adds nullable AES-256-GCM token storage for website team invitations. Existing pending invitations remain valid and accept their existing token; their hashes cannot recover a link for display, so they can be revoked and replaced with a new seven-day invitation. Apply explicitly before deploying persistent team invitation link retrieval; adding this file does not apply it.
