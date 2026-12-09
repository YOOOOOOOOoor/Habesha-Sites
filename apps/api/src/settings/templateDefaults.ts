import { randomUUID } from "node:crypto";
import {
  CafeWebsiteContentV3Schema,
  TemplateDefaultMediaSchema,
  TemplateDefaultSchema,
  createInitialCafeTemplateDefaults,
  createRestaurantCatalogDefaults,
  createInitialPersonalWebsiteContent,
  SelectableBuiltInTemplateIdSchema,
  PersonalWebsiteContentV1Schema,
  SharedWebsiteContentV1Schema,
  type CafeTemplateDesignId,
  type PlatformBuiltInTemplateId,
  type TemplateDefaultMedia,
  type TemplateDefault,
} from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { inspectImage, MAX_MEDIA_FILE_BYTES } from "../media/imageValidation.js";
import type { MediaStorage } from "../media/mediaStorage.js";
import { PUBLIC_WEBSITE_ACCESS_SQL } from "../publicSites/publicWebsiteLifecycle.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

const TEMPLATE_IDS: readonly PlatformBuiltInTemplateId[] = [...SelectableBuiltInTemplateIdSchema.options];
const MEDIA_URL = /^\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/u;

function createEcommerceTemplateDefaults() {
  const content = createInitialCafeTemplateDefaults("modern-editorial");
  content.slug = "template-ecommerce-brutalist";
  content.businessName = "Your Store";
  content.description = "A bold storefront for products worth discovering.";
  content.hero.title = "Good things. No small print.";
  content.hero.description = "A flexible storefront starter. Add your own products, images, and story to make it yours.";
  delete content.hero.imageUrl;
  delete content.hero.imageAlt;
  delete content.hero.secondaryImageUrl;
  delete content.hero.secondaryImageAlt;
  content.productCatalog.title = "Shop the collection";
  content.productCatalog.description = "Thoughtful finds, selected for everyday life.";
  content.productCatalog.commerce = { fulfillment: "both" };
  content.productCatalog.showFeaturedOnHome = true;
  content.productCatalog.products = [];
  content.productCatalog.categories = [];
  content.about = { title: "A little about us", story: "Tell people what you care about, what you make available, and what they can expect when they shop with you." };
  content.contact = {};
  content.menu = undefined;
  content.gallery = undefined;
  content.faq = undefined;
  content.customSections = [];
  return content;
}

interface DefaultsRow { template_id: PlatformBuiltInTemplateId; content: unknown; revision: number | string; updated_at: Date | string }
interface MediaRow { id: string; template_id: PlatformBuiltInTemplateId; storage_key: string; media_type: "image/jpeg" | "image/png"; width: number; height: number; size_bytes: number | string; original_filename: string | null; created_at: Date | string }

function asIso(value: Date | string): string { return (value instanceof Date ? value : new Date(value)).toISOString(); }

function parseRow(row: DefaultsRow): TemplateDefault {
  return TemplateDefaultSchema.parse({ templateId: row.template_id, content: row.content, revision: Number(row.revision), updatedAt: asIso(row.updated_at) });
}

function mediaRecord(row: MediaRow): TemplateDefaultMedia {
  return TemplateDefaultMediaSchema.parse({ id: row.id, templateId: row.template_id, imageUrl: `/media/${row.id}`, mediaType: row.media_type, width: Number(row.width), height: Number(row.height), sizeBytes: Number(row.size_bytes), originalFilename: row.original_filename, createdAt: asIso(row.created_at) });
}

async function ensureDefault(executor: DatabaseQueryExecutor, templateId: PlatformBuiltInTemplateId): Promise<DefaultsRow> {
  const initial = templateId === "personal-portfolio" || templateId === "personal-brand"
    ? createInitialPersonalWebsiteContent(templateId)
    : templateId.startsWith("restaurant-")
    ? createRestaurantCatalogDefaults(templateId === "restaurant-heritage" ? "Sable & Stone" : "Good Company", templateId === "restaurant-heritage" ? "luxury" : "modern")
    : templateId === "ecommerce-brutalist"
      ? createEcommerceTemplateDefaults()
    : createInitialCafeTemplateDefaults(templateId as CafeTemplateDesignId);
  await executor.query(
    `INSERT INTO public.platform_template_defaults(template_id,content)
     VALUES($1,$2::jsonb) ON CONFLICT(template_id) DO NOTHING`,
    [templateId, JSON.stringify(initial)],
  );
  const selected = await executor.query<DefaultsRow>(
    "SELECT template_id,content,revision,updated_at FROM public.platform_template_defaults WHERE template_id=$1",
    [templateId],
  );
  const row = selected.rows[0];
  if (!row) throw new Error("Template defaults were not available after initialization.");
  return row;
}

export async function listTemplateDefaults(getPool: GetPool): Promise<TemplateDefault[]> {
  return withTransaction(async (tx) => {
    const rows: DefaultsRow[] = [];
    for (const templateId of TEMPLATE_IDS) rows.push(await ensureDefault(tx, templateId));
    return rows.map(parseRow);
  }, getPool);
}

export async function getTemplateDefaults(templateId: PlatformBuiltInTemplateId, getPool: GetPool): Promise<TemplateDefault> {
  return withTransaction(async (tx) => parseRow(await ensureDefault(tx, templateId)), getPool);
}

/** Read a creation-time snapshot without mutating the platform configuration. */
export async function readTemplateDefaultsSnapshot(executor: DatabaseQueryExecutor, templateId: PlatformBuiltInTemplateId): Promise<unknown | undefined> {
  const result = await executor.query<DefaultsRow>(
    "SELECT template_id,content,revision,updated_at FROM public.platform_template_defaults WHERE template_id=$1 FOR SHARE",
    [templateId],
  );
  if (!result.rows[0]) return undefined;
  try {
    return validateContent(templateId, result.rows[0].content).content;
  } catch (error) {
    if (error instanceof ApiError) {
      throw new ApiError(500, "TEMPLATE_DEFAULTS_INVALID", "Saved platform template defaults are invalid and cannot be used to create a website.", { cause: error });
    }
    throw error;
  }
}

export async function readTemplateDefaultMediaForCopy(
  executor: DatabaseQueryExecutor,
  templateId: string,
  assetId: string,
  storage: MediaStorage,
): Promise<{ bytes: Buffer; mediaType: "image/jpeg" | "image/png" }> {
  const result = await executor.query<{ storage_key: string; media_type: "image/jpeg" | "image/png" }>(
    "SELECT storage_key,media_type FROM public.platform_template_media WHERE template_id=$1 AND id=$2 FOR KEY SHARE",
    [templateId, assetId],
  );
  const row = result.rows[0];
  if (!row) throw new ApiError(500, "TEMPLATE_DEFAULT_MEDIA_MISSING", "Saved template defaults refer to an unavailable image.");
  try { return { bytes: await storage.read(row.storage_key), mediaType: row.media_type }; }
  catch (error) {
    throw new ApiError(500, "TEMPLATE_DEFAULT_MEDIA_UNAVAILABLE", "A saved template image could not be loaded for website creation.", { cause: error });
  }
}

function imageReferences(value: unknown): { ids: Set<string>; invalid: boolean } {
  const ids = new Set<string>();
  let invalid = false;
  const visit = (current: unknown, key?: string) => {
    if (typeof current === "string" && (key === "imageUrl" || key === "openGraphImageUrl" || key === "url")) {
      if ((key === "url" && !current.startsWith("/media/")) || (key === "imageUrl" && current.startsWith("/assets/") && !current.includes(".."))) return;
      const match = MEDIA_URL.exec(current);
      if (match) ids.add(match[1]!);
      else invalid = true;
      return;
    }
    if (Array.isArray(current)) { current.forEach((entry) => visit(entry)); return; }
    if (current && typeof current === "object") for (const [childKey, child] of Object.entries(current)) visit(child, childKey);
  };
  visit(value);
  return { ids, invalid };
}

function validateContent(templateId: PlatformBuiltInTemplateId, content: unknown) {
  if (templateId === "ecommerce-brutalist") {
    const ecommerce = CafeWebsiteContentV3Schema.safeParse(content);
    if (!ecommerce.success) throw new ApiError(422, "INVALID_TEMPLATE_DEFAULTS", "Template defaults contain invalid website fields.", { cause: ecommerce.error });
    if (ecommerce.data.slug !== "template-ecommerce-brutalist" || ecommerce.data.presentation.design !== "modern-editorial") {
      throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "The E-commerce template identity must remain unchanged.");
    }
    const refs = imageReferences(ecommerce.data);
    if (refs.invalid) throw new ApiError(422, "TEMPLATE_DEFAULT_IMAGE_INVALID", "Template images must use bundled assets or uploaded images owned by this template.");
    return { content: ecommerce.data, mediaIds: refs.ids };
  }
  const isRestaurant = templateId.startsWith("restaurant-");
  const isPersonal = templateId === "personal-portfolio" || templateId === "personal-brand";
  const parsed = isPersonal
    ? PersonalWebsiteContentV1Schema.safeParse(content)
    : isRestaurant ? SharedWebsiteContentV1Schema.safeParse(content) : CafeWebsiteContentV3Schema.safeParse(content);
  if (!parsed.success) throw new ApiError(422, "INVALID_TEMPLATE_DEFAULTS", "Template defaults contain invalid website fields.", { cause: parsed.error });
  if (!isRestaurant && !isPersonal && ((parsed.data as import("@habesha/contracts").CafeWebsiteContentV3).presentation.design !== templateId || (parsed.data as import("@habesha/contracts").CafeWebsiteContentV3).slug !== `template-${templateId}`)) {
    throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "Template identity and default website identity must remain unchanged.");
  }
  const refs = imageReferences(parsed.data);
  if (refs.invalid) throw new ApiError(422, "TEMPLATE_DEFAULT_IMAGE_INVALID", "Template images must use bundled assets or uploaded images owned by this template.");
  return { content: parsed.data, mediaIds: refs.ids };
}

export async function updateTemplateDefaults(
  templateId: PlatformBuiltInTemplateId,
  expectedRevision: number,
  content: unknown,
  actorId: string,
  getPool: GetPool,
): Promise<TemplateDefault> {
  const valid = validateContent(templateId, content);
  return withTransaction(async (tx) => {
    await ensureDefault(tx, templateId);
    if (valid.mediaIds.size) {
      const owned = await tx.query<{ id: string }>(
        "SELECT id FROM public.platform_template_media WHERE template_id=$1 AND id=ANY($2::uuid[]) FOR KEY SHARE",
        [templateId, [...valid.mediaIds]],
      );
      if (owned.rows.length !== valid.mediaIds.size) throw new ApiError(422, "INVALID_TEMPLATE_MEDIA_REFERENCE", "One or more uploaded images do not belong to this template.");
    }
    const saved = await tx.query<DefaultsRow>(
      `UPDATE public.platform_template_defaults
       SET content=$3::jsonb,revision=revision+1,updated_by_admin_user_id=$4,updated_at=clock_timestamp()
       WHERE template_id=$1 AND revision=$2
       RETURNING template_id,content,revision,updated_at`,
      [templateId, expectedRevision, JSON.stringify(valid.content), actorId],
    );
    const row = saved.rows[0];
    if (!row) throw new ApiError(409, "TEMPLATE_DEFAULTS_REVISION_CONFLICT", "These defaults changed while you were editing. Reload the latest version before saving.");
    return parseRow(row);
  }, getPool);
}

export async function uploadTemplateDefaultMedia(
  templateId: PlatformBuiltInTemplateId,
  actorId: string,
  bytes: Buffer,
  storage: MediaStorage,
  getPool: GetPool,
  originalFilename?: string,
): Promise<TemplateDefaultMedia> {
  if (!bytes.length || bytes.length > MAX_MEDIA_FILE_BYTES) throw new ApiError(413, "IMAGE_SIZE_UNSUPPORTED", "Images must be no larger than 5 MiB.");
  const image = inspectImage(bytes);
  const id = randomUUID();
  const storageKey = `${id}.${image.extension}`;
  await storage.write(storageKey, bytes);
  try {
    const createdAt = await withTransaction(async (tx) => {
      await ensureDefault(tx, templateId);
      const result = await tx.query<{ created_at: Date | string }>(
        `INSERT INTO public.platform_template_media(id,template_id,storage_key,media_type,width,height,size_bytes,original_filename,created_by_admin_user_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING created_at`,
        [id, templateId, storageKey, image.mediaType, image.width, image.height, bytes.length, originalFilename?.slice(0, 255) || null, actorId],
      );
      return result.rows[0]!.created_at;
    }, getPool);
    return mediaRecord({ id, template_id: templateId, storage_key: storageKey, media_type: image.mediaType, width: image.width, height: image.height, size_bytes: bytes.length, original_filename: originalFilename?.slice(0, 255) || null, created_at: createdAt });
  } catch (error) {
    await storage.remove(storageKey).catch(() => undefined);
    throw error;
  }
}

export async function deleteTemplateDefaultMedia(templateId: PlatformBuiltInTemplateId, assetId: string, storage: MediaStorage, getPool: GetPool): Promise<void> {
  const storageKey = await withTransaction(async (tx) => {
    const media = await tx.query<{ storage_key: string }>(
      `SELECT media.storage_key FROM public.platform_template_media media
       JOIN public.platform_template_defaults defaults ON defaults.template_id=media.template_id
       WHERE media.template_id=$1 AND media.id=$2 FOR UPDATE OF media,defaults`,
      [templateId, assetId],
    );
    if (!media.rows[0]) throw new ApiError(404, "TEMPLATE_MEDIA_NOT_FOUND", "The template image was not found.");
    const defaults = await tx.query<{ content: unknown }>("SELECT content FROM public.platform_template_defaults WHERE template_id=$1", [templateId]);
    if (imageReferences(defaults.rows[0]?.content).ids.has(assetId)) throw new ApiError(409, "TEMPLATE_MEDIA_IN_USE", "Remove this image from the template defaults and save before deleting it.");
    const references = await tx.query<{ in_use: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM public.website_drafts draft
         WHERE jsonb_path_exists(draft.content,'$.** ? (@ == $mediaUrl)',jsonb_build_object('mediaUrl',$1))
         UNION ALL
         SELECT 1 FROM public.website_versions version
         WHERE jsonb_path_exists(version.content_snapshot,'$.** ? (@ == $mediaUrl)',jsonb_build_object('mediaUrl',$1))
       ) AS in_use`,
      [`/media/${assetId}`],
    );
    if (references.rows[0]?.in_use) throw new ApiError(409, "TEMPLATE_MEDIA_IN_USE", "This image is still referenced by a customer website and cannot be deleted.");
    await tx.query("DELETE FROM public.platform_template_media WHERE template_id=$1 AND id=$2", [templateId, assetId]);
    return media.rows[0]!.storage_key;
  }, getPool);
  await storage.remove(storageKey);
}

export async function readTemplateDefaultMedia(assetId: string, storage: MediaStorage, getPool: GetPool): Promise<{ bytes: Buffer; mediaType: "image/jpeg" | "image/png" }> {
  const client = await getPool().connect();
  let row: { storage_key: string; media_type: "image/jpeg" | "image/png" } | undefined;
  try {
    const result = await client.query<{ storage_key: string; media_type: "image/jpeg" | "image/png" }>(
      `SELECT media.storage_key,media.media_type
       FROM public.platform_template_media media
       WHERE media.id=$1 AND EXISTS (
         SELECT 1 FROM public.website_versions version
         JOIN public.websites site ON version.website_id=site.id AND version.id=site.published_version_id
         JOIN public.website_memberships owner ON owner.website_id=site.id AND owner.role='owner'
         JOIN public.customer_lifecycles lifecycle ON lifecycle.customer_id=owner.user_id
         WHERE ${PUBLIC_WEBSITE_ACCESS_SQL}
           AND jsonb_path_exists(version.content_snapshot,'$.** ? (@ == $mediaUrl)',jsonb_build_object('mediaUrl','/media/' || media.id::text))
       )`,
      [assetId],
    );
    row = result.rows[0];
  } finally { client.release(); }
  if (!row) throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
  try { return { bytes: await storage.read(row.storage_key), mediaType: row.media_type }; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
    throw error;
  }
}

/** Authenticated admin preview path for platform template media. */
export async function readAdminTemplateMedia(templateId: string, assetId: string, storage: MediaStorage, getPool: GetPool): Promise<{ bytes: Buffer; mediaType: "image/jpeg" | "image/png" }> {
  const client = await getPool().connect();
  let row: { storage_key: string; media_type: "image/jpeg" | "image/png" } | undefined;
  try {
    const result = await client.query<{ storage_key: string; media_type: "image/jpeg" | "image/png" }>(
      "SELECT storage_key,media_type FROM public.platform_template_media WHERE template_id=$1 AND id=$2",
      [templateId, assetId],
    );
    row = result.rows[0];
  } finally { client.release(); }
  if (!row) throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
  try { return { bytes: await storage.read(row.storage_key), mediaType: row.media_type }; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
    throw error;
  }
}
