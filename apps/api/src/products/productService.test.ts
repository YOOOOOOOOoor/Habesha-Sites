import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { createProduct, deleteProductCategory } from "./productService.js";

const websiteId = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d";
const actorId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const mediaId = "a9bfc0d3-a26e-486e-9ffb-f23e193e0d0b";
const productId = "d505f968-7441-4e58-a864-2123daf6c916";
const stamp = new Date("2026-11-09T08:00:00.000Z");
const productInput = { slug: "coffee-beans", name: "Coffee beans", shortDescription: "Single origin", description: "Freshly roasted beans.", price: "550.00", categoryId: null, images: [{ id: mediaId, imageUrl: `/media/${mediaId}`, alt: "Bag of coffee beans" }], colors: [], variants: [], specifications: [], availability: "available", featured: true, publicationStatus: "published" };

function fixture(options: { revision?: number; templateRevision?: string; ownedMedia?: boolean; menuItemLimit?: number | null } = {}) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const events: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      events.push(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT chosen.plan_key")) {
        // Entitlements resolve per website: only this website and its owner match.
        const rows = values?.[0] === websiteId && values?.[1] === actorId ? [{ plan_key: "free", display_name: "Free", customer_id: actorId, feature_snapshot: Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => [key, key === "menu_item_limit" ? options.menuItemLimit ?? null : valueType === "boolean" ? true : null])) }] : [];
        return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
      }
      if (sql.includes("FROM public.customer_subscriptions subscription")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.customer_lifecycles lifecycle")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.includes("customer_plan_entitlement_overrides")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.includes("SELECT (SELECT count(*) FROM public.website_products")) return { rows: [{ count: 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.includes("SELECT draft.revision")) return { rows: [{ revision: options.revision ?? 7, template_revision: options.templateRevision ?? "3" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.media_assets")) return { rows: options.ownedMedia === false ? [] : [{ id: mediaId }], rowCount: options.ownedMedia === false ? 0 : 1 } as unknown as QueryResult<Row>;
      if (sql.includes("INSERT INTO public.website_products")) return { rows: [{ id: productId, website_id: websiteId, category_id: null, slug: "coffee-beans", name: "Coffee beans", short_description: "Single origin", description: "Freshly roasted beans.", price: "550.00", sale_price: null, images: [{ id: mediaId, imageUrl: `/media/${mediaId}`, alt: "Bag of coffee beans" }], colors: [], variants: [], specifications: [], availability: "available", featured: true, publication_status: "published", created_at: stamp, updated_at: stamp }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.website_drafts SET")) return { rows: [{ revision: 8 }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.websites")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.activity_events")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id FROM public.website_product_categories")) return { rows: [{ id: "f437b9f1-6260-471b-a8d9-567d6623e4ad" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("UPDATE public.website_products SET category_id=NULL")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("DELETE FROM public.website_product_categories")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected product SQL: ${sql}`);
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { calls, events, getPool: () => pool };
}

test("product creation validates website-owned media and advances the common draft revision", async () => {
  const fake = fixture();
  const result = await createProduct(websiteId, productInput, 7, actorId, fake.getPool);
  assert.equal(result.revision, 8);
  assert.equal(result.product.id, productId);
  assert.equal(result.product.price, "550.00");
  assert.ok(fake.calls.some(({ sql }) => sql.includes("FOR KEY SHARE")));
  assert.ok(fake.calls.some(({ sql }) => sql.includes("productCatalog,revision")));
  assert.equal(fake.events.at(-1), "COMMIT");
});

test("customer product creation checks the central menu item entitlement before inserting", async () => {
  const allowed = fixture({ menuItemLimit: 1 });
  await createProduct(websiteId, productInput, 7, actorId, allowed.getPool, actorId);
  assert.ok(allowed.calls.some(({ sql }) => sql.startsWith("SELECT chosen.plan_key")));
  const blocked = fixture({ menuItemLimit: 0 });
  await assert.rejects(createProduct(websiteId, productInput, 7, actorId, blocked.getPool, actorId), (error) => error instanceof ApiError && error.code === "PLAN_LIMIT_REACHED");
  assert.equal(blocked.calls.some(({ sql }) => sql.includes("INSERT INTO public.website_products")), false);
});

test("product APIs refuse pre-v3 drafts, stale revisions, and cross-website media references", async () => {
  const legacy = fixture({ templateRevision: "2" });
  await assert.rejects(createProduct(websiteId, productInput, 7, actorId, legacy.getPool), (error) => error instanceof ApiError && error.code === "WEBSITE_UPGRADE_REQUIRED");
  assert.equal(legacy.events.at(-1), "ROLLBACK");
  const stale = fixture({ revision: 8 });
  await assert.rejects(createProduct(websiteId, productInput, 7, actorId, stale.getPool), (error) => error instanceof ApiError && error.code === "WEBSITE_REVISION_CONFLICT");
  const foreignMedia = fixture({ ownedMedia: false });
  await assert.rejects(createProduct(websiteId, productInput, 7, actorId, foreignMedia.getPool), (error) => error instanceof ApiError && error.code === "INVALID_MEDIA_REFERENCE");
  assert.equal(foreignMedia.events.at(-1), "ROLLBACK");
});

test("removing a category uncategorizes products before deleting the category", async () => {
  const fake = fixture();
  await deleteProductCategory(websiteId, "f437b9f1-6260-471b-a8d9-567d6623e4ad", 7, actorId, fake.getPool);
  const updateIndex = fake.calls.findIndex(({ sql }) => sql.startsWith("UPDATE public.website_products SET category_id=NULL"));
  const deleteIndex = fake.calls.findIndex(({ sql }) => sql.startsWith("DELETE FROM public.website_product_categories"));
  assert.ok(updateIndex >= 0 && updateIndex < deleteIndex);
});
