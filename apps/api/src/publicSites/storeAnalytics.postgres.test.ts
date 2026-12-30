import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { Pool, type QueryResult, type QueryResultRow } from "pg";
import { AnalyticsReportSchema } from "@habesha/contracts";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { env } from "../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { withRollbackTestTransaction } from "../subscriptions/postgresTestTransaction.js";
import { getAnalytics } from "./analyticsReviewService.js";

const targetIsApproved = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;
const RANGES = ["7d", "30d", "90d", "year", "all"] as const;
const STORE = "ecommerce-brutalist";

test("isolated PostgreSQL reports store analytics for draft and published stores in every range", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  try {
    const client = await pool.connect();
    await withRollbackTestTransaction(client, async () => {
      const suffix = randomUUID().slice(0, 8), ownerId = randomUUID();
      const now = new Date("2026-12-15T12:00:00.000Z");
      await client.query("INSERT INTO public.users(id,email,password_hash,display_name,platform_role,is_active) VALUES($1,$2,'integration-test-only','Store Owner','client',true)", [ownerId, `store-${suffix}@example.test`]);

      const createSite = async (label: string, draft: string, published?: string) => {
        const websiteId = randomUUID();
        await client.query("INSERT INTO public.websites(id,slug,status,created_by_user_id) VALUES($1,$2,'active',$3)", [websiteId, `${label}-${suffix}`, ownerId]);
        await client.query("INSERT INTO public.website_memberships(id,website_id,user_id,role) VALUES($1,$2,$3,'owner')", [randomUUID(), websiteId, ownerId]);
        await client.query(`INSERT INTO public.website_drafts(website_id,template_key,template_revision,content,revision,updated_by_user_id,catalog_template_id)
          VALUES($1,'cafe','1','{}'::jsonb,1,$2,$3)`, [websiteId, ownerId, draft]);
        if (published) {
          const versionId = randomUUID();
          await client.query(`INSERT INTO public.website_versions(id,website_id,version_number,template_key,template_revision,content_snapshot,published_by_user_id,catalog_template_id)
            VALUES($1,$2,1,'cafe','1','{}'::jsonb,$3,$4)`, [versionId, websiteId, ownerId, published]);
          await client.query("UPDATE public.websites SET published_version_id=$2 WHERE id=$1", [websiteId, versionId]);
        }
        return websiteId;
      };
      const addOrder = async (websiteId: string, createdAt: string, status: string, quantity: number) => {
        const orderId = randomUUID(), total = quantity * 100;
        await client.query(`INSERT INTO public.website_orders(id,website_id,public_reference,idempotency_key,request_hash,customer_name,customer_phone,customer_city,fulfillment,status,payment_method,subtotal,total,created_at)
          VALUES($1,$2,$3,$4,$5,'Test Buyer','0900000000','Addis Ababa','pickup',$6,'cash_on_pickup',$7,$7,$8)`,
        [orderId, websiteId, `HS-${randomBytes(8).toString("hex").toUpperCase()}`, randomUUID(), randomBytes(32).toString("hex"), status, total, createdAt]);
        await client.query(`INSERT INTO public.website_order_items(id,website_id,order_id,product_name,unit_price,quantity,line_subtotal) VALUES($1,$2,$3,'Test Mug',100,$4,$5)`,
          [randomUUID(), websiteId, orderId, quantity, total]);
      };

      const transactionClient: DatabaseClient = {
        async query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) { return client.query<Row>(sql, values as never) as Promise<QueryResult<Row>>; },
        release() {},
      };
      const transactionPool: ManagedDatabasePool = { async connect() { return transactionClient; }, async end() {} };
      const report = async (websiteId: string, range: typeof RANGES[number]) =>
        AnalyticsReportSchema.parse(await getAnalytics(ownerId, websiteId, range, () => transactionPool, now, "detailed"));

      // The portal opens store analytics from the draft, so an unpublished store reports zeros, not a missing section.
      const draftStore = await createSite("draft-store", STORE);
      const switchedToStore = await createSite("switched-store", STORE, "cafe-urban");
      for (const websiteId of [draftStore, switchedToStore]) for (const range of RANGES) {
        const { ecommerce } = await report(websiteId, range);
        assert.ok(ecommerce, `store section for ${range}`);
        assert.equal(ecommerce.totalOrders, 0);
        assert.equal(ecommerce.totalSales, 0);
        assert.deepEqual(ecommerce.recentOrders, []);
      }

      const publishedStore = await createSite("live-store", STORE, STORE);
      await addOrder(publishedStore, "2026-12-14T10:00:00Z", "new", 1);
      await addOrder(publishedStore, "2026-12-13T10:00:00Z", "cancelled", 5);
      await addOrder(publishedStore, "2026-11-25T10:00:00Z", "fulfilled", 2);
      await addOrder(publishedStore, "2026-10-10T10:00:00Z", "confirmed", 3);
      await addOrder(publishedStore, "2026-02-01T10:00:00Z", "fulfilled", 4);
      await addOrder(publishedStore, "2025-06-01T10:00:00Z", "fulfilled", 6);
      const expected = { "7d": [2, 1], "30d": [3, 3], "90d": [4, 6], year: [5, 10], all: [6, 16] } as const;
      for (const range of RANGES) {
        const { ecommerce } = await report(publishedStore, range);
        assert.ok(ecommerce, range);
        const [orders, units] = expected[range];
        assert.equal(ecommerce.totalOrders, orders, range);
        assert.equal(ecommerce.productsSold, units, `${range} excludes cancelled items`);
        assert.equal(ecommerce.totalSales, units * 100, range);
        assert.equal(ecommerce.orderTrend.reduce((sum, bucket) => sum + bucket.orders, 0), orders, `${range} trend covers every order`);
      }

      const cafe = await createSite("cafe", "cafe-urban", "cafe-urban");
      assert.equal((await report(cafe, "30d")).ecommerce, undefined, "other websites have no store section");
      await assert.rejects(getAnalytics(randomUUID(), draftStore, "30d", () => transactionPool, now, "detailed"), { code: "WEBSITE_NOT_FOUND" });
    });
  } finally {
    await pool.end();
  }
});
