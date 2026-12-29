import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool, type QueryResult, type QueryResultRow } from "pg";
import { WebsitePlanPricesSchema, WebsiteSubscriptionSummarySchema } from "@habesha/contracts";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { env } from "../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { recordAdminWebsiteCashPayment } from "./paymentService.js";
import { withRollbackTestTransaction } from "./postgresTestTransaction.js";
import { createWebsitePlanChangeRequest, getWebsiteSubscriptionSummary, listWebsitePlanPrices } from "./websiteBillingService.js";

const targetIsApproved = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

// Mocked pools answer any SQL, so only a real database can catch a wrong column name in these queries.
test("isolated PostgreSQL serves website billing for every template type", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  try {
    const client = await pool.connect();
    await withRollbackTestTransaction(client, async () => {
      const suffix = randomUUID().slice(0, 8), customerId = randomUUID(), adminId = randomUUID(), strangerId = randomUUID();
      await client.query(`INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active)
        VALUES($1,$2,'integration-test-only','Billing Owner','client',true),($3,$4,'integration-test-only','Billing Admin','admin',true),($5,$6,'integration-test-only','Stranger','client',true)`,
      [customerId, `owner-${suffix}@example.test`, adminId, `admin-${suffix}@example.test`, strangerId, `stranger-${suffix}@example.test`]);

      const priceId = randomUUID();
      await client.query("UPDATE public.customer_plan_prices SET is_active=false WHERE plan_key='basic' AND billing_period='annual'");
      await client.query(`INSERT INTO public.customer_plan_prices(id,plan_key,currency,billing_period,amount,created_by_user_id,updated_by_user_id)
        VALUES($1,'basic','ETB','annual',9000,$2,$2)`, [priceId, adminId]);
      const version = await client.query<{ id: string }>(`INSERT INTO public.customer_plan_price_versions(source_price_id,plan_key,currency,billing_period,amount,purchasable,provenance)
        VALUES($1,'basic','ETB','annual',9000,true,'admin_update') RETURNING id`, [priceId]);
      await client.query("UPDATE public.customer_plan_prices SET current_price_version_id=$2 WHERE id=$1", [priceId, version.rows[0]!.id]);

      const generated = async (category: string) => {
        const id = `generated-${category}-${suffix}`;
        await client.query(`INSERT INTO public.generated_cafe_templates(template_id,display_name,description,design_config,config_schema_version,created_by_admin_user_id,category)
          VALUES($1,'Test','Test','{}'::jsonb,1,$2,$3)`, [id, adminId, category]);
        return id;
      };
      const cases: Array<{ catalogId: string | null; templateKey: string; category: string }> = [
        { catalogId: null, templateKey: "cafe", category: "cafe-bakery" },
        { catalogId: "cafe-urban", templateKey: "cafe", category: "cafe-bakery" },
        { catalogId: "restaurant-modern", templateKey: "shared", category: "restaurant" },
        { catalogId: "personal-portfolio", templateKey: "personal", category: "personal" },
        { catalogId: "ecommerce-brutalist", templateKey: "cafe", category: "e-commerce" },
        { catalogId: await generated("restaurant"), templateKey: "cafe", category: "restaurant" },
        { catalogId: await generated("personal"), templateKey: "cafe", category: "personal" },
        // No prices exist for this type, so it uses the default category instead of failing.
        { catalogId: await generated("business-services"), templateKey: "cafe", category: "cafe-bakery" },
      ];
      const websiteIds: string[] = [];
      for (const [index, item] of cases.entries()) {
        const websiteId = randomUUID();
        websiteIds.push(websiteId);
        await client.query("INSERT INTO public.websites(id,slug,status,created_by_user_id) VALUES($1,$2,'active',$3)", [websiteId, `billing-${suffix}-${index}`, customerId]);
        await client.query("INSERT INTO public.website_memberships(id,website_id,user_id,role) VALUES($1,$2,$3,'owner')", [randomUUID(), websiteId, customerId]);
        await client.query(`INSERT INTO public.website_drafts(website_id,template_key,template_revision,content,revision,updated_by_user_id,catalog_template_id)
          VALUES($1,$2,'1','{}'::jsonb,1,$3,$4)`, [websiteId, item.templateKey, customerId, item.catalogId]);
      }

      // The services manage their own transactions; here they all stay inside the one that is rolled back.
      const transactionClient: DatabaseClient = {
        async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
          if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql.trim().toUpperCase())) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          return client.query<Row>(sql, values as never);
        },
        release() {},
      };
      const transactionPool: ManagedDatabasePool = { async connect() { return transactionClient; }, async end() {} };
      const getPool = () => transactionPool;

      for (const [index, item] of cases.entries()) {
        const label = item.catalogId ?? "no catalog template";
        const summary = WebsiteSubscriptionSummarySchema.parse(await getWebsiteSubscriptionSummary(customerId, websiteIds[index]!, getPool));
        assert.equal(summary.website.categoryKey, item.category, label);
        assert.equal(summary.subscription, null, label);
        const prices = WebsitePlanPricesSchema.parse(await listWebsitePlanPrices(customerId, websiteIds[index]!, getPool));
        assert.equal(prices.website.categoryKey, item.category, label);
        assert.ok(prices.prices.some((price) => price.id === priceId), label);
      }
      await assert.rejects(getWebsiteSubscriptionSummary(strangerId, websiteIds[0]!, getPool), { code: "WEBSITE_NOT_FOUND" });

      // A generated-template website can be paid for, and only that website gets the plan.
      const paidWebsite = websiteIds[5]!;
      const quoted = (await listWebsitePlanPrices(customerId, paidWebsite, getPool)).prices.find((price) => price.id === priceId)!;
      const request = await createWebsitePlanChangeRequest({ customerId, websiteId: paidWebsite, planKey: "basic", billingPeriod: "annual", requestType: "plan_change" }, getPool);
      assert.equal(request.status, "awaiting_payment");
      await recordAdminWebsiteCashPayment({ idempotencyKey: request.id, websiteId: paidWebsite, customerId, planKey: "basic", priceId, amount: quoted.amount, currency: "ETB" }, adminId, getPool);
      const paid = WebsiteSubscriptionSummarySchema.parse(await getWebsiteSubscriptionSummary(customerId, paidWebsite, getPool));
      assert.equal(paid.subscription?.planKey, "basic");
      assert.equal(paid.subscription?.status, "active");
      assert.equal(paid.payments.length, 1);
      assert.equal((await getWebsiteSubscriptionSummary(customerId, websiteIds[0]!, getPool)).subscription, null);
    });
  } finally {
    await pool.end();
  }
});
