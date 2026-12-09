# Phase 6 Step 2: Support and premium engagement

## Existing foundations

This step reuses customer sessions and website memberships, the platform-admin session guard, the code-owned entitlement registry/resolver and admin plan controls, customer notification rows introduced by migration 0020, website activity events, public website status resolution, PostgreSQL transactions, and the current immutable published snapshot model. It does not modify published snapshots.

## Migrations

- `0021_support_conversations.sql` adds customer support conversations and ordered messages, notification types for support replies/status changes, and the `priority_support` entitlement (false for every existing configured plan by default).
- `0022_analytics_and_reviews.sql` adds website analytics events, bounded public operation limits, and visitor reviews/moderation metadata.

Both are forward-only. Migration 0021 follows 0020, and 0022 follows 0021. Review these SQL files before applying them. The application does not run them. Use the exact target-confirmation steps in `database/migrations/README.md` to inspect or apply migrations later.

## Support

Customers can create and read only their own conversations. Platform administrators use `/api/v1/admin/support`; no new platform roles are introduced. Customer replies are allowed until closed. Administrator status transitions are: `open` → `in_progress`, `waiting_for_customer`, `resolved`, or `closed`; `in_progress` → `waiting_for_customer`, `resolved`, or `closed`; `waiting_for_customer` → `in_progress`, `resolved`, or `closed`; `resolved` → `open`, `in_progress`, or `closed`; `closed` is terminal. A customer reply reopens a resolved conversation and advances a waiting conversation to in-progress. Messages identify the authenticated sender on the server. Priority is resolved for the website owner through effective entitlements at inbox read time; eligible unresolved conversations sort before standard items, oldest first within a group. Account-level tickets without a website have no website priority entitlement.

Support API groups are `/api/v1/customer/support` and `/api/v1/admin/support`. Customer conversation creation is limited to 10 requests per source address per hour; customer replies are limited to 60. Active platform administrators can be assigned to conversations through the admin inbox. New admin messages and admin status updates create safe customer notifications. Website-scoped support activity is recorded in the existing activity event table.

## Analytics and privacy

Analytics API is `GET /api/v1/websites/:websiteId/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD`; public page events use `POST /api/v1/public/websites/:slug/track`. The reporting range is limited to 91 inclusive UTC calendar days. Page views are accepted public page-load events; estimated unique visitors count distinct website-scoped pseudonymous first-party browser identifiers in the selected range; sessions count distinct website-scoped identifiers renewed on activity and expiring after 30 minutes idle. Referrers are reduced to direct/search/social/referral and are not retained. Device category is derived transiently from the request user-agent; raw user-agent and raw IP are not stored. Rate-limit source addresses are HMACed. Website-scoped random cookies are HttpOnly and SameSite=Lax; visitor identifiers expire after 30 days and session identifiers after 30 minutes of inactivity. These are pseudonymous counts, not proof of human identities.

Events are retained for 13 months and old events are cleaned at most once per day when public tracking receives traffic. Operators should schedule the same deletion predicate periodically if a precise retention deadline is required during extended zero-traffic periods. Queries are website-scoped and date bounded. Obvious bot/headless/health requests are ignored. Preview/editor traffic is not routed through the public tracker.

The owner must have effective `visitor_analytics=true` to read analytics; access is checked by the backend against website ownership and the entitlement resolver. There is no individual visitor history API.

## Customer reviews

Public visitors submit 1–5 star reviews with optional display names. Text is trimmed and validated, then held as `pending`; submission never implies publication. Public review output includes only approved and visible entries. Owners alone can list and moderate reviews; Editors and Viewers cannot. Moderation actions are recorded in activity events. Effective `customer_reviews` entitlement gates public submission and display; disabling it preserves stored reviews and hides them until re-enabled. Dynamic review records are fetched separately from published snapshots.

Public submission/read paths are `/api/v1/public/websites/:slug/reviews`; owner paths are `/api/v1/websites/:websiteId/reviews` and `/api/v1/websites/:websiteId/reviews/:reviewId`.

## Limitations

Analytics currently stores one minimal event row per accepted view rather than pre-aggregated daily buckets. Cookie identifiers are scoped by a slug-specific cookie name and are pseudonymous, not fully anonymous. Public source categorization is intentionally coarse. Attachments and SLA promises are not provided. The database integration tests require the repository's explicitly classified isolated PostgreSQL test target; no migration is applied by this step.
