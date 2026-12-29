import { randomUUID } from "node:crypto";
import { ProductSchema, ProductCategorySchema, ProductInputSchema, ProductCategoryInputSchema, type Product, type ProductCategory, type CafeWebsiteContentV3 } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { enforceAdditionalLimit } from "../entitlements/entitlementService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
type ProductRow = Record<string, unknown> & { id: string; website_id: string; category_id: string | null; slug: string; name: string; short_description: string; description: string; price: string | number; sale_price: string | number | null; images: unknown; colors: unknown; variants: unknown; specifications: unknown; availability: string; featured: boolean; publication_status: string; created_at: Date | string; updated_at: Date | string; category_name?: string | null };
type CategoryRow = { id: string; name: string; slug: string; sort_order: number; created_at?: Date | string; updated_at?: Date | string };
type Executor = Parameters<Parameters<typeof withTransaction>[0]>[0];

function iso(value: Date | string): string { return (value instanceof Date ? value : new Date(value)).toISOString(); }
function product(row: ProductRow): Product {
  return ProductSchema.parse({ id: row.id, slug: row.slug, name: row.name, shortDescription: row.short_description, description: row.description,
    price: String(row.price), ...(row.sale_price === null ? {} : { salePrice: String(row.sale_price) }), categoryId: row.category_id,
    images: row.images, colors: row.colors, variants: row.variants, specifications: row.specifications,
    availability: row.availability, featured: row.featured, publicationStatus: row.publication_status,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) });
}
function category(row: CategoryRow): ProductCategory { return ProductCategorySchema.parse({ id: row.id, name: row.name, slug: row.slug, order: row.sort_order }); }
function mapConflict(error: unknown): never {
  if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "23505") throw new ApiError(409, "PRODUCT_SLUG_CONFLICT", "A product or category already uses that URL slug.");
  throw error;
}
async function lockDraft(tx: Executor, websiteId: string, expectedRevision: number) {
  const locked = await tx.query<{ revision: number | string; template_revision: string }>("SELECT draft.revision, draft.template_revision FROM public.websites AS site JOIN public.website_drafts AS draft ON draft.website_id = site.id WHERE site.id = $1 FOR UPDATE OF site, draft", [websiteId]);
  if (!locked.rows[0]) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
  if (locked.rows[0].template_revision !== "3") throw new ApiError(409, "WEBSITE_UPGRADE_REQUIRED", "Save this website once in the visual builder before managing products.");
  if (Number(locked.rows[0].revision) !== expectedRevision) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload the latest revision before saving.");
}
async function advanceRevision(tx: Executor, websiteId: string, actorId: string) {
  const result = await tx.query<{ revision: number | string }>(`UPDATE public.website_drafts SET
    content = jsonb_set(content, '{productCatalog,revision}', to_jsonb(COALESCE((content #>> '{productCatalog,revision}')::bigint, 0) + 1), true),
    revision = revision + 1, updated_by_user_id = $2, updated_at = clock_timestamp()
    WHERE website_id = $1 RETURNING revision`, [websiteId, actorId]);
  await tx.query("UPDATE public.websites SET updated_at = clock_timestamp() WHERE id = $1", [websiteId]);
  await tx.query("INSERT INTO public.activity_events (id, website_id, actor_user_id, action_type, target_type, target_id) VALUES ($1, $2, $3, 'website.products.updated', 'website', $2)", [randomUUID(), websiteId, actorId]);
  return Number(result.rows[0]?.revision);
}
async function verifyImages(tx: Executor, websiteId: string, images: Product["images"]) {
  const ids = [...new Set(images.map((image) => image.id))];
  if (!ids.length) throw new ApiError(422, "PRODUCT_IMAGE_REQUIRED", "Add at least one image to the product.");
  const owned = await tx.query<{ id: string }>("SELECT id FROM public.media_assets WHERE website_id = $1 AND id = ANY($2::uuid[]) FOR KEY SHARE", [websiteId, ids]);
  if (owned.rows.length !== ids.length) throw new ApiError(422, "INVALID_MEDIA_REFERENCE", "One or more product images do not belong to this website.");
}

const productSelect = `SELECT p.*, c.name AS category_name FROM public.website_products p LEFT JOIN public.website_product_categories c ON c.website_id = p.website_id AND c.id = p.category_id`;

/** Compose public products from relational draft rows inside the publishing transaction. */
export async function getPublishedProductCatalog(tx: Executor, websiteId: string, draftCatalog: CafeWebsiteContentV3["productCatalog"]): Promise<CafeWebsiteContentV3["productCatalog"]> {
  const [categories, products] = await Promise.all([
    tx.query<CategoryRow>("SELECT id, name, slug, sort_order FROM public.website_product_categories WHERE website_id=$1 ORDER BY sort_order,id", [websiteId]),
    tx.query<ProductRow>(`${productSelect} WHERE p.website_id=$1 AND p.publication_status='published' ORDER BY p.featured DESC,p.created_at DESC,p.id`, [websiteId]),
  ]);
  return { ...draftCatalog, categories: categories.rows.map(category), products: products.rows.map(product) };
}

export async function listAdminProducts(websiteId: string, getPool: GetPool): Promise<{ products: Product[]; categories: ProductCategory[] }> {
  return withTransaction(async (tx) => {
    const exists = await tx.query("SELECT id FROM public.websites WHERE id = $1", [websiteId]);
    if (!exists.rows[0]) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    const [products, categories] = await Promise.all([
      tx.query<ProductRow>(`${productSelect} WHERE p.website_id = $1 ORDER BY p.created_at DESC, p.id`, [websiteId]),
      tx.query<CategoryRow>("SELECT id, name, slug, sort_order FROM public.website_product_categories WHERE website_id = $1 ORDER BY sort_order, id", [websiteId]),
    ]);
    return { products: products.rows.map(product), categories: categories.rows.map(category) };
  }, getPool);
}

export async function createProduct(websiteId: string, input: unknown, expectedRevision: number, actorId: string, getPool: GetPool, customerId?: string): Promise<{ product: Product; revision: number }> {
  const data = ProductInputSchema.parse(input);
  const id = randomUUID();
  try {
    return await withTransaction(async (tx) => {
      await lockDraft(tx, websiteId, expectedRevision);
      if (customerId) {
        const count = await tx.query<{ count: number }>(`SELECT (SELECT count(*) FROM public.website_products WHERE website_id = $1)
          + COALESCE((SELECT sum(jsonb_array_length(category->'items')) FROM public.website_drafts draft, jsonb_array_elements(COALESCE(draft.content->'menu'->'categories', '[]'::jsonb)) category WHERE draft.website_id = $1), 0)::int AS count`, [websiteId]);
        const currentCount = Number(count.rows[0]?.count ?? 0);
        await enforceAdditionalLimit(tx, customerId, "menu_item_limit", currentCount, currentCount + 1,websiteId);
      }
      await verifyImages(tx, websiteId, data.images);
      if (data.categoryId) {
        const found = await tx.query("SELECT id FROM public.website_product_categories WHERE website_id = $1 AND id = $2", [websiteId, data.categoryId]);
        if (!found.rows[0]) throw new ApiError(422, "PRODUCT_CATEGORY_INVALID", "Choose a category belonging to this website.");
      }
      const inserted = await tx.query<ProductRow>(`INSERT INTO public.website_products (id, website_id, category_id, slug, name, short_description, description, price, sale_price, images, colors, variants, specifications, availability, featured, publication_status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14,$15,$16) RETURNING *`,
      [id, websiteId, data.categoryId, data.slug, data.name, data.shortDescription, data.description, data.price, data.salePrice ?? null, JSON.stringify(data.images), JSON.stringify(data.colors), JSON.stringify(data.variants), JSON.stringify(data.specifications), data.availability, data.featured, data.publicationStatus]);
      const revision = await advanceRevision(tx, websiteId, actorId);
      if (!inserted.rows[0]) throw new Error("Product insert did not return its row.");
      return { product: product(inserted.rows[0]), revision };
    }, getPool);
  } catch (error) { return mapConflict(error); }
}

export async function updateProduct(websiteId: string, productId: string, input: unknown, expectedRevision: number, actorId: string, getPool: GetPool): Promise<{ product: Product; revision: number }> {
  const data = ProductInputSchema.parse(input);
  try {
    return await withTransaction(async (tx) => {
      await lockDraft(tx, websiteId, expectedRevision);
      const exists = await tx.query("SELECT id FROM public.website_products WHERE website_id = $1 AND id = $2 FOR UPDATE", [websiteId, productId]);
      if (!exists.rows[0]) throw new ApiError(404, "PRODUCT_NOT_FOUND", "The requested product was not found.");
      await verifyImages(tx, websiteId, data.images);
      if (data.categoryId) {
        const found = await tx.query("SELECT id FROM public.website_product_categories WHERE website_id = $1 AND id = $2", [websiteId, data.categoryId]);
        if (!found.rows[0]) throw new ApiError(422, "PRODUCT_CATEGORY_INVALID", "Choose a category belonging to this website.");
      }
      const updated = await tx.query<ProductRow>(`UPDATE public.website_products SET category_id=$3, slug=$4, name=$5, short_description=$6, description=$7, price=$8::numeric, sale_price=$9::numeric,
        images=$10::jsonb, colors=$11::jsonb, variants=$12::jsonb, specifications=$13::jsonb, availability=$14, featured=$15, publication_status=$16, updated_at=clock_timestamp()
        WHERE website_id=$1 AND id=$2 RETURNING *`, [websiteId, productId, data.categoryId, data.slug, data.name, data.shortDescription, data.description, data.price, data.salePrice ?? null, JSON.stringify(data.images), JSON.stringify(data.colors), JSON.stringify(data.variants), JSON.stringify(data.specifications), data.availability, data.featured, data.publicationStatus]);
      const revision = await advanceRevision(tx, websiteId, actorId);
      return { product: product(updated.rows[0]!), revision };
    }, getPool);
  } catch (error) { return mapConflict(error); }
}

export async function deleteProduct(websiteId: string, productId: string, expectedRevision: number, actorId: string, getPool: GetPool): Promise<{ revision: number }> {
  return withTransaction(async (tx) => {
    await lockDraft(tx, websiteId, expectedRevision);
    const removed = await tx.query("DELETE FROM public.website_products WHERE website_id = $1 AND id = $2 RETURNING id", [websiteId, productId]);
    if (!removed.rows[0]) throw new ApiError(404, "PRODUCT_NOT_FOUND", "The requested product was not found.");
    return { revision: await advanceRevision(tx, websiteId, actorId) };
  }, getPool);
}

export async function createProductCategory(websiteId: string, input: unknown, expectedRevision: number, actorId: string, getPool: GetPool, customerId?: string): Promise<{ category: ProductCategory; revision: number }> {
  const data = ProductCategoryInputSchema.parse(input); const id = randomUUID();
  try { return await withTransaction(async (tx) => {
    await lockDraft(tx, websiteId, expectedRevision);
    if (customerId) {
      const count = await tx.query<{ count: number }>(`SELECT (SELECT count(*) FROM public.website_product_categories WHERE website_id = $1)
        + COALESCE(jsonb_array_length(content->'menu'->'categories'), 0)::int AS count FROM public.website_drafts WHERE website_id = $1`, [websiteId]);
      const currentCount = Number(count.rows[0]?.count ?? 0);
      await enforceAdditionalLimit(tx, customerId, "menu_category_limit", currentCount, currentCount + 1,websiteId);
    }
    const row = await tx.query<CategoryRow>("INSERT INTO public.website_product_categories (id, website_id, name, slug, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id,name,slug,sort_order", [id, websiteId, data.name, data.slug, data.order]);
    return { category: category(row.rows[0]!), revision: await advanceRevision(tx, websiteId, actorId) };
  }, getPool); } catch (error) { return mapConflict(error); }
}

export async function deleteProductCategory(websiteId: string, categoryId: string, expectedRevision: number, actorId: string, getPool: GetPool): Promise<{ revision: number }> {
  return withTransaction(async (tx) => {
    await lockDraft(tx, websiteId, expectedRevision);
    const exists = await tx.query("SELECT id FROM public.website_product_categories WHERE website_id=$1 AND id=$2 FOR UPDATE", [websiteId, categoryId]);
    if (!exists.rows[0]) throw new ApiError(404, "PRODUCT_CATEGORY_NOT_FOUND", "The requested category was not found.");
    await tx.query("UPDATE public.website_products SET category_id=NULL, updated_at=clock_timestamp() WHERE website_id=$1 AND category_id=$2", [websiteId, categoryId]);
    await tx.query("DELETE FROM public.website_product_categories WHERE website_id=$1 AND id=$2", [websiteId, categoryId]);
    return { revision: await advanceRevision(tx, websiteId, actorId) };
  }, getPool);
}
