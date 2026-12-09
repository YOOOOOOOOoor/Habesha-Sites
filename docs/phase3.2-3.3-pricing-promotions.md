# Phase 3.2–3.3: Pricing and promotions

Recurring prices use the existing `customer_plan_prices` catalog and append-only `customer_plan_price_versions`. The catalog uses `monthly` and `annual` billing-period keys; UI copy presents `annual` as yearly. Admin recurring-price saves replace only the active monthly and annual catalog rows. Existing manual Business Plus (`manual`) prices and customer activations are left alone.

Yearly pricing is either automatic (monthly price × 12, rounded to cents) or a manual override. Existing annual rows are marked `manual` by the additive schema default so their amounts are not reinterpreted. A plan can have no recurring prices; only rows with active, purchasable price-version snapshots are offered to checkout.

Promotions are separate from base prices. Active promotions apply only when `starts_at <= now < ends_at`; overlaps for a plan and monthly/yearly scope are rejected. The backend computes the rounded discount during payment submission and stores the immutable calculation, promotion identity, and price-version identity in the payment row. Later expiry or deactivation does not alter a submitted payment. Promotion audit entries are append-only.

Migration `0050_pricing_promotions.sql` is additive and is not applied automatically. Review and explicitly apply it after checking the database target and migration history. Do not use the development or production database for tests; use only the approved isolated PostgreSQL test target.

**Business rule pending:** A 100% promotion calculates to a zero payable amount, while the existing manual payment record requires a positive amount. Decide whether a fully discounted order should auto-activate through the existing zero-price path or be blocked at checkout before enabling 100% promotions.
