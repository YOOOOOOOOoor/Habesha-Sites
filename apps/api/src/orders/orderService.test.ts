import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import { createInitialCafeTemplateDefaults, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { createStoreOrder } from "./orderService.js";

const websiteId = "5f0c2a52-0b55-4e62-9c55-6f0f8f0c1a11";
const coffeeId = "6a1d6b0e-5d3e-4a39-8a55-0e7c2a1b9c01";
const mugId = "6a1d6b0e-5d3e-4a39-8a55-0e7c2a1b9c02";
const draftOnlyId = "6a1d6b0e-5d3e-4a39-8a55-0e7c2a1b9c03";
const imageId = "7b2e7c1f-6e4f-4b4a-9b66-1f8d3b2cad01";
const stamp = "2026-11-01T08:00:00.000Z";

type PublishedProduct = { id: string; name: string; price: string; salePrice?: string; availability?: "available" | "unavailable" | "preorder"; publicationStatus?: "draft" | "published" };
type LiveProduct = { id: string; availability: string; publication_status: string };

function snapshot(products: PublishedProduct[]): CafeWebsiteContentV3 {
  const base = createInitialCafeTemplateDefaults("cafe-urban");
  return {
    ...base,
    slug: "demo-store",
    productCatalog: {
      ...base.productCatalog,
      currency: "ETB",
      commerce: { fulfillment: "both", deliveryFee: "50.00" },
      categories: [],
      products: products.map((product, index) => ({
        id: product.id, slug: `product-${index + 1}`, name: product.name, shortDescription: "", description: "",
        price: product.price, ...(product.salePrice ? { salePrice: product.salePrice } : {}),
        categoryId: null, images: [{ id: imageId, imageUrl: `/media/${imageId}`, alt: product.name }], colors: [], variants: [], specifications: [],
        availability: product.availability ?? "available", featured: false, publicationStatus: product.publicationStatus ?? "published", createdAt: stamp, updatedAt: stamp,
      })),
    },
  } as CafeWebsiteContentV3;
}

function fixture(published: PublishedProduct[], live: LiveProduct[]) {
  const content = snapshot(published);
  const insertedItems: Array<{ product_id: string; product_name: string; unit_price: string; quantity: number; line_subtotal: string }> = [];
  let order: Record<string, unknown> | undefined;
  const statements: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      statements.push(sql);
      const result = (rows: unknown[], rowCount = rows.length) => ({ rows, rowCount }) as unknown as QueryResult<Row>;
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return result([]);
      if (sql.includes("JOIN public.website_versions version")) return result([{ id: websiteId, slug: "demo-store", content_snapshot: content, catalog_template_id: "ecommerce-brutalist" }]);
      if (sql.startsWith("SELECT id,request_hash FROM public.website_orders")) return result([]);
      if (sql.includes("FROM public.website_products")) {
        assert.doesNotMatch(sql, /\bprice\b/u, "live product rows must not be read for pricing");
        const ids = values[1] as string[];
        return result(live.filter((row) => ids.includes(row.id)));
      }
      if (sql.includes("INSERT INTO public.website_orders")) {
        order = {
          id: values[0], website_id: values[1], public_reference: values[2], customer_name: values[5], customer_phone: values[6], customer_city: values[7],
          customer_area: values[8], fulfillment: values[9], delivery_address: values[10], customer_note: values[11], status: "new", currency: "ETB",
          payment_method: values[12], payment_instructions: values[13], subtotal: values[14], delivery_fee: values[15], delivery_fee_configured: values[16],
          total: values[17], created_at: stamp, updated_at: stamp,
        };
        return result([{ id: values[0] }]);
      }
      if (sql.includes("INSERT INTO public.website_order_items")) {
        insertedItems.push({ product_id: values[3] as string, product_name: values[4] as string, unit_price: values[5] as string, quantity: values[6] as number, line_subtotal: values[7] as string });
        return result([], 1);
      }
      if (sql.startsWith("SELECT * FROM public.website_orders")) return result(order ? [order] : []);
      if (sql.includes("FROM public.website_order_items")) return result(insertedItems.map((item, index) => ({ id: `8c3f8d20-7f50-4c5b-ac77-2a9e4c3dbe0${index}`, ...item })));
      throw new Error(`Unexpected order SQL: ${sql}`);
    },
    release() {},
  } as unknown as DatabaseClient;
  const pool = { connect: async () => client } as unknown as Pick<ManagedDatabasePool, "connect">;
  return { getPool: () => pool, insertedItems, statements };
}

function orderInput(items: Array<{ productId: string; quantity: number }>) {
  return {
    idempotencyKey: "9d4a9e31-8a61-4d6c-bd88-3b0f5d4e2f10",
    customer: { fullName: "Abebe Kebede", phone: "+251911000000", city: "Addis Ababa" },
    fulfillment: "pickup", paymentMethod: "cash_on_pickup", items,
  };
}

const liveRow = (id: string, overrides: Partial<LiveProduct> = {}): LiveProduct => ({ id, availability: "available", publication_status: "published", ...overrides });
const unavailable = (error: unknown) => error instanceof ApiError && error.statusCode === 409 && error.code === "ORDER_PRODUCT_UNAVAILABLE";

test("orders charge the published price and published sale price shown on the storefront", async () => {
  const { getPool, insertedItems } = fixture(
    [{ id: coffeeId, name: "Coffee beans", price: "550.00" }, { id: mugId, name: "Clay mug", price: "300.00", salePrice: "249.50" }],
    [liveRow(coffeeId), liveRow(mugId)],
  );
  const order = await createStoreOrder("demo-store", orderInput([{ productId: coffeeId, quantity: 2 }, { productId: mugId, quantity: 1 }]), getPool);
  assert.deepEqual(order.items.map((item) => [item.productName, item.unitPrice, item.quantity, item.lineSubtotal]).sort(), [
    ["Clay mug", "249.50", 1, "249.50"],
    ["Coffee beans", "550.00", 2, "1100.00"],
  ]);
  assert.equal(order.subtotal, "1349.50");
  assert.equal(order.total, "1349.50");
  assert.equal(insertedItems.length, 2);
});

test("unpublished draft price edits do not change the charged price", async () => {
  // The live table may hold a newer draft price; the fake rejects any pricing read from it, and the
  // published snapshot still says 550.00.
  const { getPool } = fixture([{ id: coffeeId, name: "Coffee beans", price: "550.00" }], [liveRow(coffeeId)]);
  const order = await createStoreOrder("demo-store", orderInput([{ productId: coffeeId, quantity: 1 }]), getPool);
  assert.equal(order.items[0]?.unitPrice, "550.00");
  assert.equal(order.total, "550.00");
});

test("delivery fee comes from the published commerce settings", async () => {
  const { getPool } = fixture([{ id: coffeeId, name: "Coffee beans", price: "550.00" }], [liveRow(coffeeId)]);
  const order = await createStoreOrder("demo-store", { ...orderInput([{ productId: coffeeId, quantity: 1 }]), fulfillment: "delivery", paymentMethod: "cash_on_delivery", customer: { fullName: "Abebe Kebede", phone: "+251911000000", city: "Addis Ababa", deliveryAddress: "Bole, house 12" } }, getPool);
  assert.equal(order.deliveryFee, "50.00");
  assert.equal(order.total, "600.00");
});

test("products deleted, unpublished, or made unavailable since publication cannot be ordered", async () => {
  const published = [{ id: coffeeId, name: "Coffee beans", price: "550.00" }];
  await assert.rejects(createStoreOrder("demo-store", orderInput([{ productId: coffeeId, quantity: 1 }]), fixture(published, []).getPool), unavailable);
  await assert.rejects(createStoreOrder("demo-store", orderInput([{ productId: coffeeId, quantity: 1 }]), fixture(published, [liveRow(coffeeId, { publication_status: "draft" })]).getPool), unavailable);
  await assert.rejects(createStoreOrder("demo-store", orderInput([{ productId: coffeeId, quantity: 1 }]), fixture(published, [liveRow(coffeeId, { availability: "unavailable" })]).getPool), unavailable);
});

test("products missing from the published snapshot, draft-only, or published as unavailable cannot be ordered", async () => {
  await assert.rejects(createStoreOrder("demo-store", orderInput([{ productId: draftOnlyId, quantity: 1 }]),
    fixture([{ id: coffeeId, name: "Coffee beans", price: "550.00" }], [liveRow(coffeeId), liveRow(draftOnlyId)]).getPool), unavailable);
  await assert.rejects(createStoreOrder("demo-store", orderInput([{ productId: draftOnlyId, quantity: 1 }]),
    fixture([{ id: draftOnlyId, name: "Draft", price: "10.00", publicationStatus: "draft" }], [liveRow(draftOnlyId)]).getPool), unavailable);
  await assert.rejects(createStoreOrder("demo-store", orderInput([{ productId: coffeeId, quantity: 1 }]),
    fixture([{ id: coffeeId, name: "Coffee beans", price: "550.00", availability: "unavailable" }], [liveRow(coffeeId)]).getPool), unavailable);
});

test("browser-supplied prices are rejected by the order contract", async () => {
  const { getPool, statements } = fixture([{ id: coffeeId, name: "Coffee beans", price: "550.00" }], [liveRow(coffeeId)]);
  await assert.rejects(createStoreOrder("demo-store", orderInput([{ productId: coffeeId, quantity: 1, unitPrice: "1.00" } as { productId: string; quantity: number }]), getPool));
  assert.equal(statements.length, 0);
});
