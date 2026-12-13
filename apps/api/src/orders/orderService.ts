import { createHash, randomBytes, randomUUID } from "node:crypto";
import { CafeWebsiteContentV3Schema, StoreOrderCreateInputSchema, StoreOrderSchema, StoreOrderStatusSchema, type CafeWebsiteContentV3, type StoreOrder, type StoreOrderCreateInput } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import type { DatabaseQueryExecutor } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL } from "../publicSites/publicWebsiteLifecycle.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type OrderRow = Record<string, unknown> & { id: string; website_id: string; public_reference: string; customer_name: string; customer_phone: string; customer_city: string; customer_area: string | null; fulfillment: string; delivery_address: string | null; customer_note: string | null; status: string; currency: string; payment_method: string; payment_instructions: string | null; subtotal: string | number; delivery_fee: string | number; delivery_fee_configured: boolean; total: string | number; created_at: Date | string; updated_at: Date | string };
type ItemRow = { id: string; product_id: string | null; product_name: string; unit_price: string | number; quantity: number; line_subtotal: string | number };
const iso = (value: Date | string) => (value instanceof Date ? value : new Date(value)).toISOString();
function cents(value: string | number): bigint {
  const text = String(value);
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/u.exec(text);
  if (!match) throw new ApiError(409, "ORDER_PRICE_INVALID", "A product has an invalid price and cannot be ordered.");
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? "").padEnd(2, "0") || "0");
}
function money(value: bigint): string { return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`; }
function moneyFromDb(value: string | number) { return money(cents(value)); }
function mapOrder(row: OrderRow, items: ItemRow[]): StoreOrder {
  return StoreOrderSchema.parse({
    id: row.id, websiteId: row.website_id, publicReference: row.public_reference,
    customerName: row.customer_name, customerPhone: row.customer_phone, customerCity: row.customer_city, customerArea: row.customer_area,
    fulfillment: row.fulfillment, deliveryAddress: row.delivery_address, customerNote: row.customer_note,
    status: row.status, currency: row.currency, paymentMethod: row.payment_method, paymentInstructions: row.payment_instructions,
    subtotal: moneyFromDb(row.subtotal), deliveryFee: moneyFromDb(row.delivery_fee), deliveryFeeConfigured: row.delivery_fee_configured,
    total: moneyFromDb(row.total), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    items: items.map((item) => ({ id: item.id, productId: item.product_id, productName: item.product_name, unitPrice: moneyFromDb(item.unit_price), quantity: item.quantity, lineSubtotal: moneyFromDb(item.line_subtotal) })),
  });
}
async function orderItems(tx: DatabaseQueryExecutor, websiteId: string, orderId: string) {
  const result = await tx.query<ItemRow>("SELECT id,product_id,product_name,unit_price,quantity,line_subtotal FROM public.website_order_items WHERE website_id=$1 AND order_id=$2 ORDER BY created_at,id", [websiteId, orderId]);
  return result.rows;
}
async function readOrder(tx: DatabaseQueryExecutor, websiteId: string, orderId: string): Promise<StoreOrder> {
  const result = await tx.query<OrderRow>("SELECT * FROM public.website_orders WHERE website_id=$1 AND id=$2", [websiteId, orderId]);
  const row = result.rows[0];
  if (!row) throw new ApiError(404, "ORDER_NOT_FOUND", "The order was not found.");
  return mapOrder(row, await orderItems(tx, websiteId, orderId));
}

type PublishedStore = { id: string; slug: string; content_snapshot: unknown; catalog_template_id: string | null };
async function publishedStore(tx: DatabaseQueryExecutor, slug: string): Promise<{ row: PublishedStore; content: CafeWebsiteContentV3 }> {
  const result = await tx.query<PublishedStore>(`SELECT site.id,site.slug,version.content_snapshot,version.catalog_template_id
    FROM public.websites site
    JOIN public.website_versions version ON version.website_id=site.id AND version.id=site.published_version_id
    JOIN public.website_memberships owner ON owner.website_id=site.id AND owner.role='owner'
    JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=owner.user_id
    WHERE site.slug=$1 AND site.status='active' AND (site.expires_at IS NULL OR site.expires_at>transaction_timestamp())
      AND ${PUBLIC_WEBSITE_LIFECYCLE_ACCESS_SQL}
    FOR SHARE OF site`, [slug]);
  const row = result.rows[0];
  if (!row || row.catalog_template_id !== "ecommerce-brutalist") throw new ApiError(404, "STORE_NOT_FOUND", "This published store is not available.");
  const parsed = CafeWebsiteContentV3Schema.safeParse(row.content_snapshot);
  if (!parsed.success || parsed.data.slug !== row.slug) throw new ApiError(503, "STORE_CONTENT_UNAVAILABLE", "This store is temporarily unavailable.");
  return { row, content: parsed.data };
}

const statusEdges: Record<string, string[]> = { new: ["confirmed", "cancelled"], confirmed: ["fulfilled", "cancelled"], fulfilled: [], cancelled: [] };
function assertTransition(from: string, to: string) {
  if (from !== to && !statusEdges[from]?.includes(to)) throw new ApiError(409, "ORDER_STATUS_TRANSITION_INVALID", "This order cannot move to the selected status.");
}

export async function createStoreOrder(slug: string, rawInput: unknown, getPool: GetPool): Promise<StoreOrder> {
  const input = StoreOrderCreateInputSchema.parse(rawInput) as StoreOrderCreateInput;
  const canonical = { ...input, items: [...input.items].sort((a, b) => a.productId.localeCompare(b.productId)) };
  const requestHash = createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  return withTransaction(async (tx) => {
    const { row: site, content } = await publishedStore(tx, slug);
    const prior = await tx.query<{ id: string; request_hash: string }>("SELECT id,request_hash FROM public.website_orders WHERE website_id=$1 AND idempotency_key=$2", [site.id, input.idempotencyKey]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_hash !== requestHash) throw new ApiError(409, "ORDER_IDEMPOTENCY_CONFLICT", "A previous order request used this checkout key with different details. Retry the original submission or start a new checkout.");
      return readOrder(tx, site.id, prior.rows[0].id);
    }

    const settings = content.productCatalog.commerce ?? { fulfillment: "both" as const };
    if (content.productCatalog.currency !== "ETB") throw new ApiError(409, "STORE_CURRENCY_UNSUPPORTED", "This store must use ETB prices before accepting orders.");
    if (settings.fulfillment !== "both" && settings.fulfillment !== input.fulfillment) throw new ApiError(409, "FULFILLMENT_UNAVAILABLE", "The selected delivery or pickup option is no longer available.");
    const hasManualTransfer = Boolean(settings.manualTransferInstructions?.trim());
    if (input.paymentMethod === "manual_transfer" && !hasManualTransfer) throw new ApiError(409, "PAYMENT_METHOD_UNAVAILABLE", "Manual transfer is not configured for this store.");
    if ((input.fulfillment === "delivery" && input.paymentMethod === "cash_on_pickup") || (input.fulfillment === "pickup" && input.paymentMethod === "cash_on_delivery")) throw new ApiError(422, "PAYMENT_METHOD_INVALID", "Choose a payment method for the selected fulfillment option.");
    const deliveryFeeConfigured = input.fulfillment === "delivery" && settings.deliveryFee !== undefined;
    const deliveryFee = deliveryFeeConfigured ? cents(settings.deliveryFee!) : 0n;
    const publishedProducts = new Map(content.productCatalog.products.filter((product) => product.publicationStatus === "published").map((product) => [product.id, product]));
    const productIds = input.items.map((item) => item.productId).sort();
    const loaded = await tx.query<{ id: string; availability: string; publication_status: string }>(
      `SELECT id,availability,publication_status FROM public.website_products
       WHERE website_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE`, [site.id, productIds]);
    const databaseProducts = new Map(loaded.rows.map((product) => [product.id, product]));
    if (databaseProducts.size !== productIds.length) throw new ApiError(409, "ORDER_PRODUCT_UNAVAILABLE", "One or more products no longer belong to this store.");
    const selected = input.items.map((item) => {
      const publishedProduct = publishedProducts.get(item.productId);
      const databaseProduct = databaseProducts.get(item.productId);
      // The published snapshot is what shoppers see, so it is the only source of the charged price and name.
      // Live product rows may only withhold a sale (product deleted, unpublished, or marked unavailable since
      // publication); unpublished draft edits never change what a shopper is charged.
      if (
        !publishedProduct || publishedProduct.availability === "unavailable"
        || !databaseProduct || databaseProduct.publication_status !== "published" || databaseProduct.availability === "unavailable"
      ) {
        throw new ApiError(409, "ORDER_PRODUCT_UNAVAILABLE", "One or more products are no longer available. Refresh the store and review your cart.");
      }
      const unitPrice = cents(publishedProduct.salePrice ?? publishedProduct.price);
      return { ...item, productName: publishedProduct.name, unitPrice, lineSubtotal: unitPrice * BigInt(item.quantity) };
    });
    const subtotal = selected.reduce((sum, item) => sum + item.lineSubtotal, 0n);
    const total = subtotal + deliveryFee;
    if ([subtotal, deliveryFee, total, ...selected.flatMap((item) => [item.unitPrice, item.lineSubtotal])].some((amount) => amount > 999999999999n)) throw new ApiError(422, "ORDER_TOTAL_TOO_LARGE", "This order total is too large to process.");
    const orderId = randomUUID();
    const reference = `HS-${randomBytes(8).toString("hex").toUpperCase()}`;
    const inserted = await tx.query<{ id: string }>(`INSERT INTO public.website_orders
      (id,website_id,public_reference,idempotency_key,request_hash,customer_name,customer_phone,customer_city,customer_area,fulfillment,delivery_address,customer_note,status,currency,payment_method,payment_instructions,subtotal,delivery_fee,delivery_fee_configured,total)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'new','ETB',$13,$14,$15::numeric,$16::numeric,$17,$18::numeric)
      ON CONFLICT ON CONSTRAINT website_orders_idempotency_unique DO NOTHING RETURNING id`, [orderId,site.id,reference,input.idempotencyKey,requestHash,input.customer.fullName,input.customer.phone,input.customer.city,input.customer.area?.trim() || null,input.fulfillment,input.fulfillment === "delivery" ? input.customer.deliveryAddress?.trim() : null,input.customer.note?.trim() || null,input.paymentMethod,input.paymentMethod === "manual_transfer" ? settings.manualTransferInstructions!.trim() : null,money(subtotal),money(deliveryFee),deliveryFeeConfigured,money(total)]);
    if (!inserted.rows[0]) {
      const replay = await tx.query<{ id: string; request_hash: string }>("SELECT id,request_hash FROM public.website_orders WHERE website_id=$1 AND idempotency_key=$2", [site.id,input.idempotencyKey]);
      if (!replay.rows[0]) throw new ApiError(409, "ORDER_RETRY_REQUIRED", "The order could not be confirmed. Retry the same checkout request.");
      if (replay.rows[0].request_hash !== requestHash) throw new ApiError(409, "ORDER_IDEMPOTENCY_CONFLICT", "A previous order request used this checkout key with different details.");
      return readOrder(tx,site.id,replay.rows[0].id);
    }
    for (const item of selected) await tx.query(`INSERT INTO public.website_order_items(id,website_id,order_id,product_id,product_name,unit_price,quantity,line_subtotal)
      VALUES($1,$2,$3,$4,$5,$6::numeric,$7,$8::numeric)`, [randomUUID(),site.id,orderId,item.productId,item.productName,money(item.unitPrice),item.quantity,money(item.lineSubtotal)]);
    return readOrder(tx,site.id,orderId);
  }, getPool);
}

export async function listWebsiteOrders(userId: string, websiteId: string, query: { limit: number; offset: number }, getPool: GetPool) {
  return withTransaction(async (tx) => {
    const rows = await tx.query<OrderRow>(`SELECT order_row.* FROM public.website_orders order_row
      JOIN public.website_memberships member ON member.website_id=order_row.website_id AND member.user_id=$2
      WHERE order_row.website_id=$1 ORDER BY order_row.created_at DESC,order_row.id DESC LIMIT $3 OFFSET $4`, [websiteId,userId,query.limit,query.offset]);
    const orders = await Promise.all(rows.rows.map((row) => readOrder(tx,websiteId,row.id)));
    return { orders, limit: query.limit, offset: query.offset };
  },getPool);
}

export async function updateWebsiteOrderStatus(userId: string, websiteId: string, orderId: string, expectedStatus: string, nextStatus: string, getPool: GetPool) {
  const from = StoreOrderStatusSchema.parse(expectedStatus);
  const to = StoreOrderStatusSchema.parse(nextStatus);
  return withTransaction(async (tx) => {
    const result = await tx.query<{ id: string; status: string }>(`SELECT order_row.id,order_row.status FROM public.website_orders order_row
      JOIN public.website_memberships member ON member.website_id=order_row.website_id AND member.user_id=$3 AND member.role IN ('owner','editor')
      WHERE order_row.website_id=$1 AND order_row.id=$2 FOR UPDATE OF order_row`, [websiteId,orderId,userId]);
    const row = result.rows[0];
    if (!row) throw new ApiError(404,"ORDER_NOT_FOUND","The order was not found.");
    if (row.status !== from) throw new ApiError(409,"ORDER_STATUS_CONFLICT","This order changed while you were viewing it. Refresh the order inbox.");
    assertTransition(row.status,to);
    if (from !== to) await tx.query("UPDATE public.website_orders SET status=$3,updated_at=clock_timestamp() WHERE website_id=$1 AND id=$2", [websiteId,orderId,to]);
    return readOrder(tx,websiteId,orderId);
  },getPool);
}
