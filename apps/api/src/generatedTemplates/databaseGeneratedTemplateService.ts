import { CafeWebsiteContentV3Schema, GeneratedTemplateSchema, PublicGeneratedTemplatePreviewSchema, TemplateDefaultMediaSchema, normalizeGeneratedTemplateDesignConfig, type GeneratedTemplate, type PublicGeneratedTemplatePreview, type TemplateDefaultMedia } from "@habesha/contracts";
import type { ManagedDatabasePool, DatabaseQueryExecutor } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { randomUUID } from "node:crypto";
import { inspectWebsiteImage, MAX_MEDIA_FILE_BYTES } from "../media/imageValidation.js";
import { discardDeletedImage, discardImage, imageLocationColumns, loadImage, locationValues, storeImage, type LoadedImage, type StoredImageRow } from "../media/publicImages.js";
import type { MediaStorage } from "../media/mediaStorage.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const SUPPORTED_SECTIONS = ["home", "menu", "about", "gallery", "contact", "faq", "custom"] as const;
const RETURNING = `template_id,category,display_name,description,design_config,content_config,content_revision,config_schema_version,supported_template_id,supported_template_version,status,generation_metadata,created_by_admin_user_id,created_at,updated_at`;
const SELECT_TEMPLATE = `SELECT template.template_id,template.category,template.display_name,template.description,template.design_config,template.content_config,template.content_revision,template.config_schema_version,template.supported_template_id,template.supported_template_version,template.status,visibility.is_visible,template.generation_metadata,template.created_by_admin_user_id,template.created_at,template.updated_at
  FROM public.generated_cafe_templates template LEFT JOIN public.platform_template_visibility visibility ON visibility.template_id=template.template_id`;
const SELECT_FEATURED_TEMPLATE = `SELECT template.template_id,template.category,template.display_name,template.description,template.design_config,template.content_config,template.content_revision,template.config_schema_version,template.supported_template_id,template.supported_template_version,template.status,visibility.is_visible,visibility.featured_at,template.generation_metadata,template.created_by_admin_user_id,template.created_at,template.updated_at
  FROM public.generated_cafe_templates template JOIN public.platform_template_visibility visibility ON visibility.template_id=template.template_id`;

interface GeneratedTemplateRow {
  template_id: unknown;
  category?: unknown;
  display_name: unknown;
  description: unknown;
  design_config: unknown;
  content_config?: unknown;
  content_revision?: unknown;
  config_schema_version: unknown;
  supported_template_id: unknown;
  supported_template_version: unknown;
  status: unknown;
  is_visible?: unknown;
  featured_at?: Date | string | null;
  generation_metadata: unknown;
  created_by_admin_user_id?: unknown;
  created_at: Date | string;
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  let parsed = value;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); }
    catch (cause) { throw new ApiError(500, "GENERATED_TEMPLATE_DATA_INVALID", "A saved generated template could not be loaded.", { cause }); }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(500, "GENERATED_TEMPLATE_DATA_INVALID", "A saved generated template could not be loaded.");
  }
  return parsed as Record<string, unknown>;
}

function toGeneratedTemplate(row: GeneratedTemplateRow): GeneratedTemplate {
  const metadata = parseJsonObject(row.generation_metadata);
  return GeneratedTemplateSchema.parse({
    templateId: row.template_id,
    category: row.category ?? "cafe-bakery",
    displayName: row.display_name,
    description: row.description,
    designConfig: normalizeGeneratedTemplateDesignConfig(parseJsonObject(row.design_config)),
    ...(row.content_config == null ? {} : { contentConfig: CafeWebsiteContentV3Schema.parse(parseJsonObject(row.content_config)), contentRevision: Number(row.content_revision ?? 1) }),
    configSchemaVersion: Number(row.config_schema_version),
    compatibility: {
      templateId: row.supported_template_id,
      templateVersion: row.supported_template_version,
      supportedSections: SUPPORTED_SECTIONS,
    },
    status: row.status,
    isVisible: typeof row.is_visible === "boolean" ? row.is_visible : true,
    createdAt: (row.created_at instanceof Date ? row.created_at : new Date(row.created_at)).toISOString(),
    ...(Object.keys(metadata).length ? { generationMetadata: metadata } : {}),
  });
}

export async function updateGeneratedTemplateDefaults(templateId: string, expectedRevision: number, designConfigInput: unknown, contentInput: unknown, getPool: GetPool): Promise<GeneratedTemplate> {
  const designConfig = normalizeGeneratedTemplateDesignConfig(designConfigInput);
  const contentConfig = CafeWebsiteContentV3Schema.parse(contentInput);
  const refs = imageReferences(contentConfig);
  if (refs.invalid) throw new ApiError(422, "TEMPLATE_DEFAULT_IMAGE_INVALID", "Template images must use bundled assets or images uploaded for this template.");
  return withTransaction(async (tx) => {
    if (refs.ids.size) {
      const owned = await tx.query<{ id: string }>("SELECT id FROM public.platform_template_media WHERE template_id=$1 AND id=ANY($2::uuid[]) FOR KEY SHARE", [templateId, [...refs.ids]]);
      if (owned.rows.length !== refs.ids.size) throw new ApiError(422, "INVALID_TEMPLATE_MEDIA_REFERENCE", "One or more uploaded images do not belong to this template.");
    }
    const result = await tx.query<{ template_id: string }>(
      `UPDATE public.generated_cafe_templates
       SET design_config=$3::jsonb,content_config=$4::jsonb,content_revision=content_revision+1,updated_at=clock_timestamp()
       WHERE template_id=$1 AND content_revision=$2 AND status='draft' RETURNING template_id`,
      [templateId, expectedRevision, JSON.stringify(designConfig), JSON.stringify(contentConfig)],
    );
    if (!result.rows[0]) {
      const current = await tx.query<{ status: string }>("SELECT status FROM public.generated_cafe_templates WHERE template_id=$1", [templateId]);
      if (!current.rows[0]) throw new ApiError(404, "GENERATED_TEMPLATE_NOT_FOUND", "The requested generated template was not found.");
      if (current.rows[0].status !== "draft") throw new ApiError(409, "GENERATED_TEMPLATE_NOT_EDITABLE", "Only saved draft templates can be edited.");
      throw new ApiError(409, "GENERATED_TEMPLATE_REVISION_CONFLICT", "These defaults changed while you were editing. Reload the latest version before saving.");
    }
    const loaded = await tx.query<GeneratedTemplateRow>(`${SELECT_TEMPLATE} WHERE template.template_id=$1`, [templateId]);
    if (!loaded.rows[0]) throw new Error("Updated generated template could not be read back.");
    return toGeneratedTemplate(loaded.rows[0]);
  }, getPool);
}

interface GeneratedMediaRow { id: string; template_id: string; storage_key: string; media_type: "image/jpeg" | "image/png" | "image/webp"; width: number; height: number; size_bytes: number | string; original_filename: string | null; created_at: Date | string }
function generatedMediaRecord(row: GeneratedMediaRow): TemplateDefaultMedia {
  return TemplateDefaultMediaSchema.parse({ id: row.id, templateId: row.template_id, imageUrl: `/media/${row.id}`, mediaType: row.media_type, width: Number(row.width), height: Number(row.height), sizeBytes: Number(row.size_bytes), originalFilename: row.original_filename, createdAt: (row.created_at instanceof Date ? row.created_at : new Date(row.created_at)).toISOString() });
}

export async function uploadGeneratedTemplateMedia(templateId: string, actorId: string, bytes: Buffer, storage: MediaStorage, getPool: GetPool, originalFilename?: string): Promise<TemplateDefaultMedia> {
  if (!bytes.length || bytes.length > MAX_MEDIA_FILE_BYTES) throw new ApiError(413, "IMAGE_SIZE_UNSUPPORTED", "Images must be no larger than 5 MiB.");
  const image = inspectWebsiteImage(bytes); const id = randomUUID();
  const stored = await storeImage(storage, { kind: "template", templateId }, id, bytes, image); const storageKey = stored.storageKey;
  try {
    const createdAt = await withTransaction(async (tx) => {
      const template = await tx.query("SELECT template_id FROM public.generated_cafe_templates WHERE template_id=$1 AND status='draft' FOR KEY SHARE", [templateId]);
      if (!template.rows[0]) throw new ApiError(409, "GENERATED_TEMPLATE_NOT_EDITABLE", "Only saved draft templates can be edited.");
      const inserted = await tx.query<{ created_at: Date | string }>(`INSERT INTO public.platform_template_media(id,template_id,storage_key,media_type,width,height,size_bytes,original_filename,created_by_admin_user_id,provider,cloudinary_public_id,cloudinary_version,cloudinary_format) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING created_at`, [id, templateId, storageKey, image.mediaType, image.width, image.height, bytes.length, originalFilename?.slice(0,255) || null, actorId, ...locationValues(stored, "storage")]);
      return inserted.rows[0]!.created_at;
    }, getPool);
    return generatedMediaRecord({ id, template_id: templateId, storage_key: storageKey, media_type: image.mediaType, width: image.width, height: image.height, size_bytes: bytes.length, original_filename: originalFilename?.slice(0,255) || null, created_at: createdAt });
  } catch (error) { await discardImage(storage, stored).catch(() => undefined); throw error; }
}

export async function deleteGeneratedTemplateMedia(templateId: string, assetId: string, storage: MediaStorage, getPool: GetPool): Promise<void> {
  const deleted = await withTransaction(async (tx) => {
    const media = await tx.query<StoredImageRow>(`SELECT media.storage_key,media.media_type,${imageLocationColumns("media")} FROM public.platform_template_media media JOIN public.generated_cafe_templates template ON template.template_id=media.template_id WHERE media.template_id=$1 AND media.id=$2 AND template.status='draft' FOR UPDATE OF media,template`, [templateId, assetId]);
    if (!media.rows[0]) throw new ApiError(404, "TEMPLATE_MEDIA_NOT_FOUND", "The template image was not found.");
    const saved = await tx.query<{ content_config: unknown }>("SELECT content_config FROM public.generated_cafe_templates WHERE template_id=$1", [templateId]);
    if (imageReferences(saved.rows[0]?.content_config).ids.has(assetId)) throw new ApiError(409, "TEMPLATE_MEDIA_IN_USE", "Remove this image from the template defaults and save before deleting it.");
    await tx.query("DELETE FROM public.platform_template_media WHERE template_id=$1 AND id=$2", [templateId, assetId]);
    return media.rows[0]!;
  }, getPool);
  await discardDeletedImage(storage, deleted);
}

function imageReferences(value: unknown): { ids: Set<string>; invalid: boolean } {
  const ids = new Set<string>(); let invalid = false;
  const visit = (current: unknown, key?: string) => {
    if (typeof current === "string" && (key === "imageUrl" || key === "openGraphImageUrl")) {
      if (current.startsWith("/assets/") && !current.includes("..")) return;
      const match = current.match(/^\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/iu); if (match) ids.add(match[1]!); else invalid = true;
    } else if (Array.isArray(current)) current.forEach((entry) => visit(entry));
    else if (current && typeof current === "object") Object.entries(current).forEach(([childKey, child]) => visit(child, childKey));
  };
  visit(value); return { ids, invalid };
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "23505");
}

async function insertTemplate(tx: DatabaseQueryExecutor, template: GeneratedTemplate, adminId: string): Promise<void> {
  const result = await tx.query<GeneratedTemplateRow>(
    `INSERT INTO public.generated_cafe_templates
       (template_id,display_name,description,design_config,config_schema_version,supported_template_id,supported_template_version,status,generation_metadata,created_by_admin_user_id,created_at,updated_at)
     VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,'draft',$8::jsonb,$9,clock_timestamp(),clock_timestamp())
     ON CONFLICT(template_id) DO UPDATE SET
       display_name=EXCLUDED.display_name,
       description=EXCLUDED.description,
       design_config=EXCLUDED.design_config,
       config_schema_version=EXCLUDED.config_schema_version,
       supported_template_id=EXCLUDED.supported_template_id,
       supported_template_version=EXCLUDED.supported_template_version,
       generation_metadata=EXCLUDED.generation_metadata,
       content_revision=public.generated_cafe_templates.content_revision+1,
       updated_at=clock_timestamp()
     WHERE public.generated_cafe_templates.status='draft'
     RETURNING ${RETURNING}`,
    [template.templateId, template.displayName, template.description, JSON.stringify(template.designConfig), template.configSchemaVersion, template.compatibility.templateId, template.compatibility.templateVersion, JSON.stringify(template.generationMetadata ?? {}), adminId],
  );
  if (!result.rows[0]) throw new ApiError(409, "GENERATED_TEMPLATE_NOT_EDITABLE", "Only saved draft templates can be updated.");
  await tx.query("INSERT INTO public.platform_template_visibility(template_id,is_visible) VALUES($1,true) ON CONFLICT(template_id) DO NOTHING", [template.templateId]);
}

export async function saveGeneratedTemplate(templateInput: GeneratedTemplate, adminId: string, getPool: GetPool): Promise<GeneratedTemplate> {
  const template = GeneratedTemplateSchema.parse(templateInput);
  try {
    return await withTransaction(async (tx) => {
      await insertTemplate(tx, template, adminId);
      const result = await tx.query<GeneratedTemplateRow>(`${SELECT_TEMPLATE} WHERE template.template_id=$1`, [template.templateId]);
      if (!result.rows[0]) throw new Error("Saved generated template could not be read back.");
      return toGeneratedTemplate(result.rows[0]);
    }, getPool);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, "GENERATED_TEMPLATE_ID_CONFLICT", "A generated template with this ID has already been saved.");
    throw error;
  }
}

export async function listGeneratedTemplates(input: { limit: number; offset: number }, getPool: GetPool): Promise<{ templates: GeneratedTemplate[]; limit: number; offset: number; total: number }> {
  return withTransaction(async (tx) => {
    const totalResult = await tx.query<{ total: number | string }>("SELECT count(*)::int AS total FROM public.generated_cafe_templates");
    const result = await tx.query<GeneratedTemplateRow>(
      `${SELECT_TEMPLATE} ORDER BY template.created_at DESC,template.template_id LIMIT $1 OFFSET $2`,
      [input.limit, input.offset],
    );
    return { templates: result.rows.map(toGeneratedTemplate), limit: input.limit, offset: input.offset, total: Number(totalResult.rows[0]?.total ?? 0) };
  }, getPool);
}

export type PublicFeaturedGeneratedTemplate = Pick<GeneratedTemplate, "templateId" | "category" | "displayName" | "description" | "designConfig" | "configSchemaVersion" | "compatibility" | "status" | "isVisible" | "createdAt"> & { featuredAt: string };

/** Returns only the three most recently featured eligible generated designs and the full public generated count. */
export async function listPublicFeaturedGeneratedTemplates(getPool: GetPool): Promise<{ templates: PublicFeaturedGeneratedTemplate[]; publicCount: number }> {
  return withTransaction(async (tx) => {
    const countResult = await tx.query<{ count: number | string }>(
      `SELECT count(*)::int AS count FROM public.generated_cafe_templates template
       LEFT JOIN public.platform_template_visibility visibility ON visibility.template_id=template.template_id
       WHERE template.status<>'archived' AND COALESCE(visibility.is_visible,true)=true`,
    );
    const result = await tx.query<GeneratedTemplateRow>(
      `${SELECT_FEATURED_TEMPLATE}
       WHERE template.status<>'archived' AND visibility.is_visible=true AND visibility.is_featured=true
       ORDER BY visibility.featured_at DESC,template.template_id LIMIT 3`,
    );
    const templates = result.rows.map((row) => {
      const { generationMetadata: _generationMetadata, contentConfig: _contentConfig, ...template } = toGeneratedTemplate(row);
      const featuredAt = row.featured_at instanceof Date ? row.featured_at.toISOString() : row.featured_at;
      if (!featuredAt) throw new ApiError(500, "GENERATED_TEMPLATE_DATA_INVALID", "A featured generated template is missing its selection time.");
      return { ...template, featuredAt };
    });
    return { templates, publicCount: Number(countResult.rows[0]?.count ?? 0) };
  }, getPool);
}

export async function getGeneratedTemplate(templateId: string, getPool: GetPool): Promise<GeneratedTemplate> {
  return withTransaction(async (tx) => {
    const result = await tx.query<GeneratedTemplateRow>(`${SELECT_TEMPLATE} WHERE template.template_id=$1`, [templateId]);
    const row = result.rows[0];
    if (!row) throw new ApiError(404, "GENERATED_TEMPLATE_NOT_FOUND", "The requested generated template was not found.");
    return toGeneratedTemplate(row);
  }, getPool);
}

const PUBLIC_PREVIEW_FILTER = `template.status='active' AND visibility.is_visible=true AND template.category='cafe-bakery' AND template.supported_template_id='cafe' AND template.supported_template_version='3' AND template.config_schema_version=1`;
const SELECT_PUBLIC_PREVIEW = `SELECT template.template_id,template.category,template.display_name,template.description,template.design_config,template.content_config,template.config_schema_version,template.supported_template_id,template.supported_template_version
  FROM public.generated_cafe_templates template JOIN public.platform_template_visibility visibility ON visibility.template_id=template.template_id`;

function toPublicPreview(row: Pick<GeneratedTemplateRow, "template_id" | "category" | "display_name" | "description" | "design_config" | "content_config" | "config_schema_version" | "supported_template_id" | "supported_template_version">): PublicGeneratedTemplatePreview {
  return PublicGeneratedTemplatePreviewSchema.parse({
    templateId: row.template_id,
    category: row.category,
    displayName: row.display_name,
    description: row.description,
    designConfig: normalizeGeneratedTemplateDesignConfig(parseJsonObject(row.design_config)),
    ...(row.content_config == null ? {} : { contentConfig: CafeWebsiteContentV3Schema.parse(parseJsonObject(row.content_config)) }),
    configSchemaVersion: Number(row.config_schema_version),
    compatibility: { templateId: row.supported_template_id, templateVersion: row.supported_template_version, supportedSections: SUPPORTED_SECTIONS },
  });
}

/** Public preview list is constrained in SQL to active, visible designs supported by the public Café renderer. */
export async function listPublicGeneratedTemplatePreviews(getPool: GetPool): Promise<PublicGeneratedTemplatePreview[]> {
  return withTransaction(async (tx) => {
    const result = await tx.query<GeneratedTemplateRow>(
      `SELECT template.template_id,template.category,template.display_name,template.description,template.design_config,template.config_schema_version,template.supported_template_id,template.supported_template_version
       FROM public.generated_cafe_templates template JOIN public.platform_template_visibility visibility ON visibility.template_id=template.template_id
       WHERE ${PUBLIC_PREVIEW_FILTER} ORDER BY template.created_at DESC,template.template_id`,
    );
    return result.rows.map(toPublicPreview);
  }, getPool);
}

/** A blocked ID intentionally has the same response as an ID that does not exist. */
export async function getPublicGeneratedTemplatePreview(templateId: string, getPool: GetPool): Promise<PublicGeneratedTemplatePreview> {
  return withTransaction(async (tx) => {
    const result = await tx.query<GeneratedTemplateRow>(`${SELECT_PUBLIC_PREVIEW} WHERE ${PUBLIC_PREVIEW_FILTER} AND template.template_id=$1`, [templateId]);
    const row = result.rows[0];
    if (!row) throw new ApiError(404, "GENERATED_TEMPLATE_PREVIEW_NOT_FOUND", "The requested template preview was not found.");
    return toPublicPreview(row);
  }, getPool);
}

/** Serves only an image owned by and referenced from an active public generated template. */
export async function readPublicGeneratedTemplatePreviewMedia(templateId: string, assetId: string, storage: MediaStorage, getPool: GetPool): Promise<LoadedImage> {
  const client = await getPool().connect();
  let row: (StoredImageRow & { content_config: unknown }) | undefined;
  try {
    const result = await client.query<StoredImageRow & { content_config: unknown }>(
      `SELECT media.storage_key,media.media_type,${imageLocationColumns("media")},template.content_config
       FROM public.generated_cafe_templates template
       JOIN public.platform_template_visibility visibility ON visibility.template_id=template.template_id
       JOIN public.platform_template_media media ON media.template_id=template.template_id
       WHERE ${PUBLIC_PREVIEW_FILTER} AND template.template_id=$1 AND media.id=$2`,
      [templateId, assetId],
    );
    row = result.rows[0];
  } finally { client.release(); }
  if (!row || !row.content_config || !imageReferences(parseJsonObject(row.content_config)).ids.has(assetId)) {
    throw new ApiError(404, "TEMPLATE_MEDIA_NOT_FOUND", "The requested image was not found.");
  }
  try { return await loadImage(row, storage); }
  catch (error) {
    if (error instanceof ApiError && error.statusCode === 404) throw new ApiError(404, "TEMPLATE_MEDIA_NOT_FOUND", "The requested image was not found.");
    throw error;
  }
}

export async function updateGeneratedTemplateDesignConfig(templateId: string, designConfig: unknown, getPool: GetPool): Promise<GeneratedTemplate> {
  const config = normalizeGeneratedTemplateDesignConfig(designConfig);
  return withTransaction(async (tx) => {
    const updated = await tx.query<GeneratedTemplateRow>(
      `UPDATE public.generated_cafe_templates SET design_config=$2::jsonb,content_revision=content_revision+1,updated_at=clock_timestamp()
       WHERE template_id=$1 AND status='draft' RETURNING template_id`,
      [templateId, JSON.stringify(config)],
    );
    if (updated.rows[0]) {
      const loaded = await tx.query<GeneratedTemplateRow>(`${SELECT_TEMPLATE} WHERE template.template_id=$1`, [templateId]);
      if (!loaded.rows[0]) throw new Error("Updated generated template could not be read back.");
      return toGeneratedTemplate(loaded.rows[0]);
    }
    const existing = await tx.query<{ status: string }>("SELECT status FROM public.generated_cafe_templates WHERE template_id=$1", [templateId]);
    if (!existing.rows[0]) throw new ApiError(404, "GENERATED_TEMPLATE_NOT_FOUND", "The requested generated template was not found.");
    throw new ApiError(409, "GENERATED_TEMPLATE_NOT_EDITABLE", "Only saved draft templates can be edited.");
  }, getPool);
}
