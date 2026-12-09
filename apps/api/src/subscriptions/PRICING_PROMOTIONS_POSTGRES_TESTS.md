# Pricing and promotions PostgreSQL integration test

The focused test uses only this isolated target:

- Host: `127.0.0.1`
- Port: `55432`
- Database: `habesha_sites_cash_idempotency_test_20261124`
- Role: `habesha_migration_test`
- `DATABASE_TARGET_CLASS`: `test`

It requires migrations 0001–0051 to already be applied with matching checksums. Migration 0051 corrects the price-version check that previously rejected purchasable monthly Free/Basic prices written by the pricing service. The test verifies the live database identity and migration status in a read-only transaction before any fixture write. The test never runs migrations and refuses any different target. It does not read `DATABASE_URL` from `.env`.

Set `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, and `DATABASE_TARGET_CLASS` in the PowerShell process. Set `PGPASSWORD` to the isolated test-role password without printing it. Then run:

```powershell
$env:PGHOST = '127.0.0.1'
$env:PGPORT = '55432'
$env:PGDATABASE = 'habesha_sites_cash_idempotency_test_20261124'
$env:PGUSER = 'habesha_migration_test'
$env:DATABASE_TARGET_CLASS = 'test'
npm run test:pricing-promotions:postgres --workspace=@habesha/api
```

All price, checkout, and ordinary promotion scenarios run inside an outer transaction that is rolled back. If no active payment method exists, the checkout scenario temporarily configures a synthetic CBE method through the production payment-account service on the same transaction client; any insert/update and audit row roll back with the scenario. The concurrency scenario commits one unique, expired synthetic promotion and its required append-only audit row because the database prevents safely deleting that audit history. Its date window is historical and unique, so it is not eligible for checkout and does not affect existing customer data. The test does not permanently change payment-account configuration or update/delete pre-existing synthetic records.
