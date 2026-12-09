# Phase 3.1 plan configuration

Internal plan keys remain `free` (Essential), `basic` (Professional), and `premium` (Business Plus). Entitlements continue to use the existing registry and configuration-version service.

## Final entitlement matrix

| Feature | Essential (`free`) | Professional (`basic`) | Business Plus (`premium`) |
| --- | ---: | ---: | ---: |
| `custom_pages` | false | true | true |
| `advanced_design` | false | true | true |
| `remove_branding` | false | false | true |
| `visitor_analytics` | false | true | true |
| `customer_reviews` | true | true | true |
| `priority_support` | false | false | true |
| `website_limit` | 1 | 1 | null (unlimited) |
| `menu_item_limit` | 30 | 100 | null (unlimited) |
| `menu_category_limit` | 5 | 15 | null (unlimited) |
| `gallery_image_limit` | 10 | 30 | null (unlimited) |
| `team_member_limit` | 2 | 5 | null (unlimited) |

`null` is the existing contract representation for unlimited. `website_limit` must match the compatibility field on `customer_plans` when changed; the existing entitlement update service maintains that match.

## Applying the matrix

These values are stored in database configuration, not hard-coded application defaults. Applying the matrix to an existing database requires saving the 11 entitlement values for each plan through the existing admin configuration workflow. That workflow audits changes and publishes a new immutable plan configuration version. It does not rewrite existing subscription periods or their benefit snapshots. `customer_reviews` remains enabled for every plan.

The matrix in this document describes the finalized target. It does not assert that it has been applied to any database. Database configuration changes and migrations require separate approval.
