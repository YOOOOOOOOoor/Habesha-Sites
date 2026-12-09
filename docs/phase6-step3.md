# Phase 6 Step 3: Advanced SEO and final integration

## SEO editing and publication

V3 website pages accept optional `seo` values for search title and description, canonical URL, social image, and social title and description. Omitted values preserve compatibility with existing drafts and immutable published snapshots. The shared page editor uses the existing save, membership authorization, media picker, and publication approval flow. Viewers remain read-only; editors can save content but cannot publish; owner publication requests still require approval when the platform setting requires it.

Public rendering uses the published snapshot only. Search and Open Graph metadata share page-specific values when present and otherwise use the page or site defaults. Canonicals are emitted only for the configured public origin and within the current website path; invalid or unrelated legacy canonicals fall back to the current page. Open Graph and Twitter tags are emitted once in the SSR head. JSON-LD describes only the configured business name, description, contact details, and opening hours.

## Crawling

`/sitemap.xml` lists active, unexpired sites that have a valid published snapshot and their publicly accessible V3 pages. It omits drafts, private pages, suspended and expired sites. The response is XML escaped and cached for five minutes. `/robots.txt` leaves public sites crawlable and disallows internal account and API paths. Absolute discovery URLs use `CORS_ORIGIN`, the configured public application origin.

## Notifications

The pending migration chain extends the existing notification type constraint for plan decisions, payment outcomes, website publication, and publication approval decisions. Each notification is written in the same transaction as its state change. Existing team and support notifications remain in place. The copy avoids including payment details, private support message content, or invitation secrets.

## Validation and deployment

Set `PUBLIC_SITE_ORIGIN` to the public HTTP(S) origin for production builds; `CORS_ORIGIN` is used as the fallback. Run `npm run build:contracts`, `npm run typecheck:api`, `npm run typecheck`, `npm run test:contracts`, the API authentication suite, migration tests, and `npm run test:integration:api`. Public SSR and discovery endpoints have HTTP integration coverage. Migration `0021_support_conversations.sql` remains unapplied; review and apply the ordered migration chain only through the documented database workflow. No migration was applied as part of this step.
