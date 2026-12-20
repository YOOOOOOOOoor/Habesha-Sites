import { randomUUID } from "node:crypto";
import { CafeWebsiteAnyContentSchema, CafeWebsiteContentV3Schema, CafeWebsiteEditorAnyContentSchema, PersonalBuiltInTemplateIdSchema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema, WebsiteContentAnySchema, CafeTemplateDesignIdSchema, CatalogTemplateIdSchema, GeneratedTemplateIdSchema, GeneratedTemplateDesignConfigSchema, isSelectableBuiltInTemplateId, type WebsiteEditorData, type WebsiteMediaAsset, type UpdateWebsiteEditorInput } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { inspectWebsiteImage, MAX_MEDIA_FILE_BYTES, type InspectedWebsiteImage } from "./imageValidation.js";
import { discardDeletedImage, discardImage, imageLocationColumns, loadImage, locationValues, storeImage, uploadsToCloudinary, type LoadedImage, type StoredImageRow } from "./publicImages.js";
import type { MediaStorage } from "./mediaStorage.js";
import { enforceAdditionalLimit, requireEnabledFeature } from "../entitlements/entitlementService.js";
import { FREE_DRAFT_MEDIA_LIMITS, upgradeCafeWebsiteContent, type FreeDraftMediaErrorCode } from "@habesha/contracts";
import { accountCategoryOfTemplate, assertTemplateCategoryForTemplateChange } from "../subscriptions/accountCategoryService.js";
import { PUBLIC_WEBSITE_ACCESS_SQL } from "../publicSites/publicWebsiteLifecycle.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const WEBSITE_MEDIA_QUOTA_BYTES = 50 * 1024 * 1024;
const WEBSITE_MEDIA_LIMIT = 100;
const MiB = 1024 * 1024;

/** Limits for a free draft account. The messages are fallbacks; the editors show their own text for these codes. */
function freeDraftMediaError(code: FreeDraftMediaErrorCode): ApiError {
  const { maxImages, maxFileBytes, maxTotalBytes } = FREE_DRAFT_MEDIA_LIMITS;
  if (code === "FREE_IMAGE_TOO_LARGE") return new ApiError(413, code, `On the free plan each image can be up to ${maxFileBytes / MiB} MB. Try a smaller photo, or choose a plan for larger images.`);
  if (code === "FREE_IMAGE_LIMIT_REACHED") return new ApiError(413, code, `The free plan includes up to ${maxImages} images. Remove one you no longer use, or choose a plan to add more.`);
  return new ApiError(413, code, `The free plan includes ${maxTotalBytes / MiB} MB of image storage. Remove images you no longer use, or choose a plan for more space.`);
}
const MEDIA_URL_PATTERN = /^\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/u;

interface WebsiteEditorRow {
  id: string;
  slug: string;
  status: "active" | "suspended";
  expires_at: Date | string | null;
  updated_at: Date | string;
  revision: number | string | null;
  draft_content: unknown;
  catalog_template_id?: string | null;
  generated_design_config?: unknown;
  lifecycle_state: WebsiteEditorData["lifecycleState"];
}

interface AssetRow {
  id: string;
  storage_key: string;
  original_filename?: string | null;
  media_type: "image/jpeg" | "image/png" | "image/webp";
  provider?: string | null;
  cloudinary_public_id?: string | null;
  cloudinary_version?: string | number | null;
  cloudinary_format?: string | null;
  width: number;
  height: number;
  size_bytes: string | number;
  created_at: Date | string;
  draft_content?: unknown;
  content_snapshot?: unknown;
  product_referenced_by_draft?: boolean;
}

export interface MediaUploadResult {
  asset: WebsiteMediaAsset;
  bytes: Buffer;
  image: InspectedWebsiteImage;
}

function dateIso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function editorData(row: WebsiteEditorRow): WebsiteEditorData {
  const parsed = WebsiteContentAnySchema.safeParse(row.draft_content);
  if (!parsed.success) throw new ApiError(409, "WEBSITE_TEMPLATE_UNSUPPORTED", "The visual editor does not support this website template version. Use the existing settings for this legacy draft.");
  if (row.revision === null) throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft.");
  return {
    id: row.id,
    slug: row.slug,
    revision: Number(row.revision),
    expiresAt: row.expires_at === null ? null : dateIso(row.expires_at),
    status: row.status,
    lifecycleState: row.lifecycle_state,
    updatedAt: dateIso(row.updated_at),
    content: parsed.data,
    catalogTemplateId: row.catalog_template_id ?? null,
    generatedDesignConfig: row.generated_design_config == null ? null : GeneratedTemplateDesignConfigSchema.parse(row.generated_design_config),
  };
}

function referencedMediaIds(value: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (current: unknown): void => {
    if (!current || typeof current !== "object") return;
    if (Array.isArray(current)) { current.forEach(visit); return; }
    for (const [key, child] of Object.entries(current)) {
      if ((key === "imageUrl" || key === "photoUrl" || key === "url") && typeof child === "string") {
        const match = MEDIA_URL_PATTERN.exec(child);
        if (match) ids.add(match[1]!);
      } else visit(child);
    }
  };
  visit(value);
  return ids;
}

function mediaRecord(row: AssetRow, draftIds: Set<string>, publishedIds: Set<string>): WebsiteMediaAsset {
  return {
    id: row.id,
    mediaType: row.media_type,
    width: Number(row.width),
    height: Number(row.height),
    sizeBytes: Number(row.size_bytes),
    imageUrl: `/media/${row.id}`,
    ...(row.original_filename ? { originalFilename: row.original_filename } : {}),
    createdAt: dateIso(row.created_at),
    referencedByDraft: draftIds.has(row.id) || row.product_referenced_by_draft === true,
    referencedByPublishedVersion: publishedIds.has(row.id),
  };
}

export async function getWebsiteEditorData(websiteId: string, getPool: GetPool): Promise<WebsiteEditorData> {
  const client = await getPool().connect();
  let discard: Error | undefined;
  try {
    const result = await client.query<WebsiteEditorRow>(
      `SELECT site.id, site.slug, site.status, site.expires_at, site.updated_at,
         draft.revision, draft.content AS draft_content, draft.generated_design_config, draft.catalog_template_id,
         CASE WHEN site.status = 'suspended' THEN 'suspended'
           WHEN site.expires_at IS NOT NULL AND site.expires_at <= transaction_timestamp() THEN 'expired'
           ELSE 'active' END AS lifecycle_state
       FROM public.websites AS site
       LEFT JOIN public.website_drafts AS draft ON draft.website_id = site.id
       WHERE site.id = $1`,
      [websiteId],
    );
    const row = result.rows[0];
    if (!row) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    if (row.draft_content === null || row.draft_content === undefined) throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft.");
    return editorData(row);
  } catch (error) {
    if (!(error instanceof ApiError)) discard = error instanceof Error ? error : new Error("Website content lookup failed.", { cause: error });
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function updateWebsiteEditorContent(
  websiteId: string,
  input: UpdateWebsiteEditorInput,
  actorId: string,
  getPool: GetPool,
  customerId?: string,
  canChangeExpiry = true,
  canManageCustomerReviews = false,
): Promise<WebsiteEditorData> {
  return withTransaction(async (transaction) => {
    const currentResult = await transaction.query<WebsiteEditorRow>(
      `SELECT site.id, site.slug, site.status, site.expires_at, site.updated_at,
         draft.revision, draft.content AS draft_content, draft.generated_design_config, draft.catalog_template_id,
         CASE WHEN site.status = 'suspended' THEN 'suspended'
           WHEN site.expires_at IS NOT NULL AND site.expires_at <= transaction_timestamp() THEN 'expired'
           ELSE 'active' END AS lifecycle_state
       FROM public.websites AS site
       JOIN public.website_drafts AS draft ON draft.website_id = site.id
       WHERE site.id = $1
       FOR UPDATE OF site, draft`,
      [websiteId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      const exists = await transaction.query<{ exists: boolean }>("SELECT EXISTS (SELECT 1 FROM public.websites WHERE id = $1) AS exists", [websiteId]);
      if (exists.rows[0]?.exists) throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft.");
      throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    }
    if (current.revision === null || current.draft_content === null) throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft.");
    const sharedPrevious = SharedWebsiteContentV1Schema.safeParse(current.draft_content);
    const sharedIncoming = SharedWebsiteContentV1Schema.safeParse(input.content);
    const personalPrevious = PersonalWebsiteContentV1Schema.safeParse(current.draft_content);
    const personalIncoming = PersonalWebsiteContentV1Schema.safeParse(input.content);
    if (personalIncoming.success) {
      if (!personalPrevious.success) throw new ApiError(422, "TEMPLATE_FAMILY_SWITCH_UNSUPPORTED", "Personal content cannot replace a website from another content family.");
      if (input.generatedTemplateId !== undefined) throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "Personal content cannot use a generated Café template.");
      const requested = input.catalogTemplateId ?? current.catalog_template_id;
      if (!PersonalBuiltInTemplateIdSchema.safeParse(requested).success || requested !== current.catalog_template_id) throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "Personal content must keep its matching Personal template identity.");
      const ids = [...referencedMediaIds(personalIncoming.data)];
      if (ids.length) {
        const owned = await transaction.query<{ id: string }>("SELECT id FROM public.media_assets WHERE website_id=$1 AND id=ANY($2::uuid[]) FOR KEY SHARE", [websiteId, ids]);
        if (owned.rows.length !== ids.length) throw new ApiError(422, "INVALID_MEDIA_REFERENCE", "One or more images do not belong to this website.");
      }
      const updatedWebsite = await transaction.query<WebsiteEditorRow>(`UPDATE public.websites SET expires_at=$2::timestamptz,updated_at=clock_timestamp() WHERE id=$1 RETURNING id,slug,status,expires_at,updated_at,NULL::bigint AS revision,NULL::jsonb AS draft_content,CASE WHEN status='suspended' THEN 'suspended' WHEN expires_at IS NOT NULL AND expires_at<=transaction_timestamp() THEN 'expired' ELSE 'active' END AS lifecycle_state`, [websiteId, input.expiresAt]);
      const updatedDraft = await transaction.query<{ revision: number | string }>(`UPDATE public.website_drafts SET content=$3::jsonb,generated_design_config=NULL,catalog_template_id=$4,revision=revision+1,updated_by_user_id=$5,template_key='personal',template_revision='1',updated_at=clock_timestamp() WHERE website_id=$1 AND revision=$2 RETURNING revision`, [websiteId, input.expectedRevision, JSON.stringify(personalIncoming.data), requested, actorId]);
      if (!updatedWebsite.rows[0] || !updatedDraft.rows[0]) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload the latest revision before saving.");
      await transaction.query(`INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id) VALUES($1,$2,$3,'website.content.updated','website',$2)`, [randomUUID(), websiteId, actorId]);
      return editorData({ ...updatedWebsite.rows[0], revision: updatedDraft.rows[0].revision, draft_content: personalIncoming.data, catalog_template_id: requested, generated_design_config: null });
    }
    if (sharedIncoming.success) {
      if (!sharedPrevious.success) throw new ApiError(422, "TEMPLATE_FAMILY_SWITCH_UNSUPPORTED", "This editor cannot convert Café content to Restaurant content. Your existing content was not changed.");
      if (input.generatedTemplateId !== undefined) throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "Restaurant shared content cannot use a generated Café template.");
      const requested = input.catalogTemplateId ?? current.catalog_template_id;
      if (requested !== "restaurant-heritage" && requested !== "restaurant-modern") throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "Restaurant content must use a registered Restaurant template identity.");
      const visible = await transaction.query<{ is_visible: boolean }>("SELECT is_visible FROM public.platform_template_visibility WHERE template_id=$1", [requested]);
      if (visible.rows[0]?.is_visible === false && current.catalog_template_id !== requested) throw new ApiError(422, "TEMPLATE_NOT_SELECTABLE", "The selected website template is not available for customer websites.");
      if (current.catalog_template_id !== requested) await assertTemplateCategoryForTemplateChange(transaction, { websiteId, currentCategory: "restaurant", requestedCategory: accountCategoryOfTemplate(requested) });
      const ids = [...referencedMediaIds(sharedIncoming.data)];
      if (ids.length) {
        const owned = await transaction.query<{ id: string }>("SELECT id FROM public.media_assets WHERE website_id=$1 AND id=ANY($2::uuid[]) FOR KEY SHARE", [websiteId, ids]);
        if (owned.rows.length !== ids.length) throw new ApiError(422, "INVALID_MEDIA_REFERENCE", "One or more images do not belong to this website.");
      }
      const updatedWebsite = await transaction.query<WebsiteEditorRow>(`UPDATE public.websites SET expires_at=$2::timestamptz,updated_at=clock_timestamp() WHERE id=$1 RETURNING id,slug,status,expires_at,updated_at,NULL::bigint AS revision,NULL::jsonb AS draft_content,CASE WHEN status='suspended' THEN 'suspended' WHEN expires_at IS NOT NULL AND expires_at<=transaction_timestamp() THEN 'expired' ELSE 'active' END AS lifecycle_state`, [websiteId, input.expiresAt]);
      const updatedDraft = await transaction.query<{ revision: number | string }>(`UPDATE public.website_drafts SET content=$3::jsonb,generated_design_config=NULL,catalog_template_id=$4,revision=revision+1,updated_by_user_id=$5,template_key='shared',template_revision='1',updated_at=clock_timestamp() WHERE website_id=$1 AND revision=$2 RETURNING revision`, [websiteId, input.expectedRevision, JSON.stringify(sharedIncoming.data), requested, actorId]);
      if (!updatedWebsite.rows[0] || !updatedDraft.rows[0]) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload the latest revision before saving.");
      await transaction.query(`INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id) VALUES($1,$2,$3,'website.content.updated','website',$2)`, [randomUUID(), websiteId, actorId]);
      return editorData({ ...updatedWebsite.rows[0], revision: updatedDraft.rows[0].revision, draft_content: sharedIncoming.data, catalog_template_id: requested, generated_design_config: null });
    }
    const previousContent = CafeWebsiteAnyContentSchema.safeParse(current.draft_content);
    if (!previousContent.success) throw new ApiError(409, "WEBSITE_TEMPLATE_UNSUPPORTED", "The visual editor does not support this website template version. The legacy settings remain available.");
    if (Number(current.revision) !== input.expectedRevision) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload the latest revision before saving.");
    if (!canChangeExpiry) {
      const currentExpiry = current.expires_at === null ? null : new Date(current.expires_at).getTime();
      const requestedExpiry = input.expiresAt === null ? null : new Date(input.expiresAt).getTime();
      if (currentExpiry !== requestedExpiry) throw new ApiError(403, "OWNER_PERMISSION_REQUIRED", "Only a website owner can change its expiration settings.");
    }

    const parsedContent = CafeWebsiteEditorAnyContentSchema.safeParse(input.content);
    if (!parsedContent.success) throw new ApiError(422, "INVALID_WEBSITE_CONTENT", "The website content contains invalid fields.", {
      cause: parsedContent.error,
      details: parsedContent.error.issues.map((issue) => ({ source: "body", path: issue.path.map(String), code: issue.code, message: issue.message })),
    });
    let content = parsedContent.data;
    if (content.templateVersion === "3") {
      const catalogRevision = previousContent.data.templateVersion === "3" ? previousContent.data.productCatalog.revision : 0;
      content = CafeWebsiteContentV3Schema.parse({ ...content, productCatalog: { ...content.productCatalog, revision: catalogRevision, categories: [], products: [] } });
    }
    if (content.slug !== current.slug) throw new ApiError(422, "WEBSITE_SLUG_IMMUTABLE", "The website address cannot be changed in the content editor.");

    const contentDesign = content.templateVersion === "1"
      ? upgradeCafeWebsiteContent(content).presentation.design
      : content.presentation.design;
    const previousDesign = previousContent.data.templateVersion === "1"
      ? upgradeCafeWebsiteContent(previousContent.data).presentation.design
      : previousContent.data.presentation.design;
    const currentIdentityIsGenerated = GeneratedTemplateIdSchema.safeParse(current.catalog_template_id).success;
    const builtInSelectionChanged = contentDesign !== previousDesign
      || (input.generatedTemplateId === null && currentIdentityIsGenerated);
    const requestedTemplateId = input.catalogTemplateId
      ?? (input.generatedTemplateId !== undefined
        ? input.generatedTemplateId ?? (builtInSelectionChanged ? contentDesign : undefined)
        : builtInSelectionChanged ? contentDesign : undefined);
    let catalogTemplateId = current.catalog_template_id ?? null;
    let generatedDesignConfig = current.generated_design_config;
    let requestedGeneratedCategory: string | null = null;
    if (requestedTemplateId !== undefined) {
      const parsedCatalogId = CatalogTemplateIdSchema.safeParse(requestedTemplateId);
      if (!parsedCatalogId.success) throw new ApiError(422, "TEMPLATE_NOT_SELECTABLE", "The selected website template is not available for customer websites.");
      const generatedId = GeneratedTemplateIdSchema.safeParse(requestedTemplateId);
      if (generatedId.success) {
        if (input.generatedTemplateId && input.generatedTemplateId !== generatedId.data) {
          throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "The catalog and generated template selections must match.");
        }
        const generated = await transaction.query<{ design_config: unknown; status: string; is_visible: boolean; category?: string | null }>(
          `SELECT template.design_config, template.status, COALESCE(visibility.is_visible, true) AS is_visible, template.category
           FROM public.generated_cafe_templates AS template
           LEFT JOIN public.platform_template_visibility AS visibility ON visibility.template_id = template.template_id
           WHERE template.template_id = $1`,
          [generatedId.data],
        );
        const selected = generated.rows[0];
        if (!selected) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "The selected website template is no longer available.");
        if ((!selected.is_visible || selected.status === "archived") && current.catalog_template_id !== generatedId.data) throw new ApiError(422, "TEMPLATE_NOT_SELECTABLE", "The selected website template is not available for customer websites.");
        generatedDesignConfig = GeneratedTemplateDesignConfigSchema.parse(selected.design_config);
        catalogTemplateId = generatedId.data;
        requestedGeneratedCategory = selected.category ?? null;
      } else {
        const cafeId = CafeTemplateDesignIdSchema.safeParse(requestedTemplateId);
        if (!cafeId.success) throw new ApiError(422, "TEMPLATE_NOT_READY", "This catalog template is not available for website editing yet.");
        if (!isSelectableBuiltInTemplateId(cafeId.data) && current.catalog_template_id !== cafeId.data) throw new ApiError(422, "TEMPLATE_NOT_SELECTABLE", "This Café & Bakery template is no longer available for new selections.");
        if (cafeId.data !== contentDesign) throw new ApiError(422, "TEMPLATE_IDENTITY_MISMATCH", "The selected catalog template does not match the café design in this draft.");
        const visibility = await transaction.query<{ is_visible: boolean }>(
          "SELECT is_visible FROM public.platform_template_visibility WHERE template_id=$1",
          [cafeId.data],
        );
        if (visibility.rows[0]?.is_visible === false && current.catalog_template_id !== cafeId.data) throw new ApiError(422, "TEMPLATE_NOT_SELECTABLE", "The selected website template is not available for customer websites.");
        generatedDesignConfig = null;
        catalogTemplateId = cafeId.data;
      }
      // Template changes stay inside the account's category (switching within it is free).
      if (catalogTemplateId !== (current.catalog_template_id ?? null)) {
        await assertTemplateCategoryForTemplateChange(transaction, {
          websiteId,
          currentCategory: accountCategoryOfTemplate(current.catalog_template_id) ?? "cafe-bakery",
          requestedCategory: accountCategoryOfTemplate(catalogTemplateId, requestedGeneratedCategory),
        });
      }
    }

    if (customerId) {
      const previous = previousContent.data;
      const previousPages = previous.templateVersion === "3" ? previous.pages : [];
      const nextPages = content.templateVersion === "3" ? content.pages : [];
      const oldPageIds = new Set(previousPages.map((page) => page.id));
      if (nextPages.some((page) => page.id !== "home" && !oldPageIds.has(page.id))) {
        await requireEnabledFeature(transaction, customerId, "custom_pages");
      }

      const designSettings = (value: typeof previous) => {
        const presentation = value.templateVersion === "1" ? upgradeCafeWebsiteContent(value).presentation : value.presentation;
        return {
          design: presentation.design, palette: presentation.palette,
          brandColors: presentation.brandColors ?? null, mode: presentation.mode, font: presentation.font,
        };
      };
      const oldDesign = designSettings(previous);
      const nextDesign = designSettings(content);
      if (JSON.stringify(oldDesign) !== JSON.stringify(nextDesign)) {
        await requireEnabledFeature(transaction, customerId, "advanced_design");
      }
      if (requestedTemplateId !== undefined && GeneratedTemplateIdSchema.safeParse(requestedTemplateId).success && current.generated_design_config === null) {
        await requireEnabledFeature(transaction, customerId, "advanced_design");
      }

      const galleryCount = (value: typeof previous) => value.gallery?.images.length ?? 0;
      await enforceAdditionalLimit(transaction, customerId, "gallery_image_limit", galleryCount(previous), galleryCount(content));

      const nestedCounts = (value: typeof previous) => ({
        categories: value.menu?.categories.length ?? 0,
        items: value.menu?.categories.reduce((total, category) => total + category.items.length, 0) ?? 0,
      });
      const [relationalItems, relationalCategories] = await Promise.all([
        transaction.query<{ count: number }>("SELECT count(*)::int AS count FROM public.website_products WHERE website_id = $1", [websiteId]),
        transaction.query<{ count: number }>("SELECT count(*)::int AS count FROM public.website_product_categories WHERE website_id = $1", [websiteId]),
      ]);
      const beforeCounts = nestedCounts(previous);
      const afterCounts = nestedCounts(content);
      const productCount = Number(relationalItems.rows[0]?.count ?? 0);
      const categoryCount = Number(relationalCategories.rows[0]?.count ?? 0);
      await enforceAdditionalLimit(transaction, customerId, "menu_item_limit", productCount + beforeCounts.items, productCount + afterCounts.items);
      await enforceAdditionalLimit(transaction, customerId, "menu_category_limit", categoryCount + beforeCounts.categories, categoryCount + afterCounts.categories);
      if(content.templateVersion === "3") {
        const previousReviewIds=previous.templateVersion === "3" ? previous.customerReviews.selectedReviewIds : [];
        const selectedIds=content.customerReviews.selectedReviewIds;
        const selectionChanged=previousReviewIds.length!==selectedIds.length||previousReviewIds.some((id,index)=>id!==selectedIds[index]);
        if(selectionChanged&&!canManageCustomerReviews) throw new ApiError(403,"WEBSITE_OWNER_REQUIRED","Only the website owner can manage customer reviews.");
        if(canManageCustomerReviews&&selectionChanged) {
          const owner=await transaction.query("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role='owner' FOR KEY SHARE",[websiteId,customerId]);
          if(!owner.rows[0]) throw new ApiError(403,"WEBSITE_OWNER_REQUIRED","Only the website owner can manage customer reviews.");
          if(selectedIds.length) await requireEnabledFeature(transaction,customerId,"customer_reviews");
          const ownedReviews=selectedIds.length ? await transaction.query<{id:string}>("SELECT id FROM public.customer_review_library WHERE owner_user_id=$1 AND id=ANY($2::uuid[]) FOR KEY SHARE",[customerId,selectedIds]) : {rows:[]};
          if(ownedReviews.rows.length!==selectedIds.length) throw new ApiError(422,"INVALID_CUSTOMER_REVIEW_REFERENCE","One or more selected reviews are unavailable for this account.");
          await transaction.query("DELETE FROM public.website_customer_review_selections WHERE website_id=$1",[websiteId]);
          for(const [displayOrder,reviewId] of selectedIds.entries()) await transaction.query("INSERT INTO public.website_customer_review_selections(website_id,owner_user_id,review_id,display_order) VALUES($1,$2,$3,$4)",[websiteId,customerId,reviewId,displayOrder]);
          content = CafeWebsiteContentV3Schema.parse({...content,customerReviews:{selectedReviewIds:selectedIds,items:[]}});
        } else {
          const preservedReviews=previous.templateVersion === "3" ? previous.customerReviews : {selectedReviewIds:[],items:[]};
          content=CafeWebsiteContentV3Schema.parse({...content,customerReviews:preservedReviews});
        }
      }
    }

    const mediaIds = [...referencedMediaIds(content)];
    if (mediaIds.length > 0) {
      const owned = await transaction.query<{ id: string }>(
        "SELECT id FROM public.media_assets WHERE website_id = $1 AND id = ANY($2::uuid[]) FOR KEY SHARE",
        [websiteId, mediaIds],
      );
      if (owned.rows.length !== mediaIds.length) throw new ApiError(422, "INVALID_MEDIA_REFERENCE", "One or more images do not belong to this website.");
    }

    const updatedWebsite = await transaction.query<WebsiteEditorRow>(
      `UPDATE public.websites SET expires_at = $2::timestamptz, updated_at = clock_timestamp()
       WHERE id = $1 RETURNING id, slug, status, expires_at, updated_at,
         NULL::bigint AS revision, NULL::jsonb AS draft_content,
         CASE WHEN status = 'suspended' THEN 'suspended'
           WHEN expires_at IS NOT NULL AND expires_at <= transaction_timestamp() THEN 'expired'
           ELSE 'active' END AS lifecycle_state`,
      [websiteId, input.expiresAt],
    );
    const updatedDraft = await transaction.query<{ revision: number | string }>(
      `UPDATE public.website_drafts SET content = $3::jsonb, generated_design_config = $7::jsonb,
         catalog_template_id = COALESCE($8, catalog_template_id), revision = revision + 1,
         updated_by_user_id = $4, template_key = $5, template_revision = $6, updated_at = clock_timestamp()
       WHERE website_id = $1 AND revision = $2 RETURNING revision`,
      [websiteId, input.expectedRevision, JSON.stringify(content), actorId, content.templateId, content.templateVersion, generatedDesignConfig == null ? null : JSON.stringify(generatedDesignConfig), requestedTemplateId ?? null],
    );
    const website = updatedWebsite.rows[0];
    const draft = updatedDraft.rows[0];
    if (!website || !draft) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload the latest revision before saving.");
    await transaction.query(
      `INSERT INTO public.activity_events (id, website_id, actor_user_id, action_type, target_type, target_id)
       VALUES ($1, $2, $3, 'website.content.updated', 'website', $2)`,
      [randomUUID(), websiteId, actorId],
    );
    // Content edits and the visual design snapshot are stored independently.
    // Keep returning the locked snapshot so the editor preview does not fall
    // back to the built-in design after a successful content save.
    return editorData({ ...website, revision: draft.revision, draft_content: content, generated_design_config: generatedDesignConfig, catalog_template_id: catalogTemplateId });
  }, getPool);
}

export async function uploadWebsiteMedia(
  websiteId: string,
  actorId: string,
  bytes: Buffer,
  storage: MediaStorage,
  getPool: GetPool,
  originalFilename?: string,
  options: { freeDraftOwnerId?: string } = {},
): Promise<WebsiteMediaAsset> {
  if (bytes.length < 1 || bytes.length > MAX_MEDIA_FILE_BYTES) throw new ApiError(413, "IMAGE_SIZE_UNSUPPORTED", "Images must be no larger than 5 MiB.");
  const freeDraftOwnerId = options.freeDraftOwnerId;
  if (freeDraftOwnerId && bytes.length > FREE_DRAFT_MEDIA_LIMITS.maxFileBytes) throw freeDraftMediaError("FREE_IMAGE_TOO_LARGE");
  const image = inspectWebsiteImage(bytes);
  const id = randomUUID();
  // The Cloudinary folder belongs to the website's Owner (the customer account), chosen here, never by the request.
  const ownerId = uploadsToCloudinary(storage) ? await websiteOwnerId(websiteId, getPool) : null;
  const stored = await storeImage(storage, { kind: "website", websiteId }, id, bytes, image);
  const storageKey = stored.storageKey;
  try {
    const createdAt = await withTransaction(async (transaction) => {
      const website = await transaction.query<{ id: string }>("SELECT id FROM public.websites WHERE id = $1 FOR UPDATE", [websiteId]);
      if (!website.rows[0]) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
      const usage = await transaction.query<{ bytes: string | number; count: number }>(
        "SELECT COALESCE(sum(size_bytes), 0)::bigint AS bytes, count(*)::int AS count FROM public.media_assets WHERE website_id = $1",
        [websiteId],
      );
      const currentBytes = Number(usage.rows[0]?.bytes ?? 0);
      const count = Number(usage.rows[0]?.count ?? 0);
      if (count >= WEBSITE_MEDIA_LIMIT || currentBytes + bytes.length > WEBSITE_MEDIA_QUOTA_BYTES) {
        throw new ApiError(413, "WEBSITE_MEDIA_QUOTA_EXCEEDED", "This website has reached its image storage limit.");
      }
      if (freeDraftOwnerId) {
        // Free limits count every website the account owns; the owner row serializes uploads across them.
        await transaction.query("SELECT id FROM public.users WHERE id = $1 FOR UPDATE", [freeDraftOwnerId]);
        const owned = await transaction.query<{ bytes: string | number; count: number }>(
          `SELECT COALESCE(sum(asset.size_bytes), 0)::bigint AS bytes, count(*)::int AS count
             FROM public.media_assets asset
             JOIN public.website_memberships owner ON owner.website_id = asset.website_id AND owner.role = 'owner'
            WHERE owner.user_id = $1`,
          [freeDraftOwnerId],
        );
        if (Number(owned.rows[0]?.count ?? 0) >= FREE_DRAFT_MEDIA_LIMITS.maxImages) throw freeDraftMediaError("FREE_IMAGE_LIMIT_REACHED");
        if (Number(owned.rows[0]?.bytes ?? 0) + bytes.length > FREE_DRAFT_MEDIA_LIMITS.maxTotalBytes) throw freeDraftMediaError("FREE_STORAGE_LIMIT_REACHED");
      }
      const inserted = await transaction.query<{ created_at: Date | string }>(
        `INSERT INTO public.media_assets (id, website_id, provider, storage_key, media_type, width, height, size_bytes, created_by_user_id, original_filename, cloudinary_public_id, cloudinary_version, cloudinary_format)
         VALUES ($1, $2, $10, $3, $4, $5, $6, $7, $8, $9, $11, $12, $13) RETURNING created_at`,
        [id, websiteId, storageKey, image.mediaType, image.width, image.height, bytes.length, actorId, originalFilename?.slice(0, 255) || null, ...locationValues(stored, "local")],
      );
      await transaction.query(
        `INSERT INTO public.activity_events (id, website_id, actor_user_id, action_type, target_type, target_id)
         VALUES ($1, $2, $3, 'website.media.uploaded', 'media_asset', $4)`,
        [randomUUID(), websiteId, actorId, id],
      );
      return inserted.rows[0]?.created_at ?? new Date();
    }, getPool);
    return mediaRecord({ id, storage_key: storageKey, original_filename: originalFilename?.slice(0, 255), media_type: image.mediaType, width: image.width, height: image.height, size_bytes: bytes.length, created_at: createdAt }, new Set(), new Set());
  } catch (error) {
    await discardImage(storage, stored).catch(() => undefined);
    throw error;
  }
}

/** The website's Owner (its customer account), or null while an administrator-created website has none. */
async function websiteOwnerId(websiteId: string, getPool: GetPool): Promise<string | null> {
  const client = await getPool().connect();
  try {
    const result = await client.query<{ user_id: string }>("SELECT user_id FROM public.website_memberships WHERE website_id = $1 AND role = 'owner'", [websiteId]);
    return result.rows[0]?.user_id ?? null;
  } finally { client.release(); }
}

export async function listWebsiteMedia(websiteId: string, getPool: GetPool): Promise<WebsiteMediaAsset[]> {
  return withTransaction(async (transaction) => {
    const website = await transaction.query<{ id: string }>("SELECT id FROM public.websites WHERE id = $1", [websiteId]);
    if (!website.rows[0]) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    const result = await transaction.query<AssetRow>(
      `SELECT asset.id, asset.storage_key, asset.original_filename, asset.media_type, asset.width, asset.height, asset.size_bytes, asset.created_at,
         draft.content AS draft_content, version.content_snapshot,
         EXISTS (SELECT 1 FROM public.website_products product, jsonb_array_elements(product.images) image
           WHERE product.website_id = asset.website_id AND image->>'id' = asset.id::text) AS product_referenced_by_draft
       FROM public.media_assets AS asset
       LEFT JOIN public.website_drafts AS draft ON draft.website_id = asset.website_id
       LEFT JOIN public.websites AS site ON site.id = asset.website_id
       LEFT JOIN public.website_versions AS version ON version.website_id = site.id AND version.id = site.published_version_id
       WHERE asset.website_id = $1 ORDER BY asset.created_at DESC, asset.id`,
      [websiteId],
    );
    return result.rows.map((row) => mediaRecord(row, referencedMediaIds(row.draft_content), referencedMediaIds(row.content_snapshot)));
  }, getPool);
}

export async function readAdminWebsiteMedia(websiteId: string, assetId: string, storage: MediaStorage, getPool: GetPool): Promise<LoadedImage> {
  const client = await getPool().connect();
  let asset: AssetRow | undefined;
  try {
    const result = await client.query<AssetRow>(`SELECT id, storage_key, media_type, ${imageLocationColumns()} FROM public.media_assets WHERE website_id = $1 AND id = $2`, [websiteId, assetId]);
    asset = result.rows[0];
  } catch (error) {
    client.release(error instanceof Error ? error : new Error("Media metadata lookup failed.", { cause: error }));
    throw error;
  }
  client.release();
  if (!asset) throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
  return loadImage(asset as StoredImageRow, storage);
}

export async function readPublishedWebsiteMedia(assetId: string, storage: MediaStorage, getPool: GetPool): Promise<LoadedImage> {
  const client = await getPool().connect();
  let asset: AssetRow | undefined;
  try {
    const result = await client.query<AssetRow>(
      `SELECT asset.id, asset.storage_key, asset.media_type, ${imageLocationColumns("asset")}, version.content_snapshot
       FROM public.media_assets AS asset
       JOIN public.websites AS site ON site.id = asset.website_id
       JOIN public.website_memberships AS owner ON owner.website_id=site.id AND owner.role='owner'
       JOIN public.customer_lifecycles AS lifecycle ON lifecycle.customer_id=owner.user_id
       JOIN public.website_versions AS version ON version.website_id = site.id AND version.id = site.published_version_id
       WHERE asset.id = $1 AND ${PUBLIC_WEBSITE_ACCESS_SQL}`,
      [assetId],
    );
    asset = result.rows[0];
  } catch (error) {
    client.release(error instanceof Error ? error : new Error("Published media lookup failed.", { cause: error }));
    throw error;
  }
  client.release();
  if (!asset || !referencedMediaIds(asset.content_snapshot).has(assetId)) throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
  return loadImage(asset as StoredImageRow, storage);
}

export async function deleteWebsiteMedia(websiteId: string, assetId: string, actorId: string, storage: MediaStorage, getPool: GetPool): Promise<void> {
  const deleted = await withTransaction(async (transaction) => {
    const result = await transaction.query<AssetRow>(
      `SELECT asset.id, asset.storage_key, asset.media_type, ${imageLocationColumns("asset")}, draft.content AS draft_content, version.content_snapshot,
         EXISTS (SELECT 1 FROM public.website_products product, jsonb_array_elements(product.images) image
           WHERE product.website_id = asset.website_id AND image->>'id' = asset.id::text) AS product_referenced_by_draft
       FROM public.websites AS site JOIN public.media_assets AS asset ON asset.website_id = site.id
       LEFT JOIN public.website_drafts AS draft ON draft.website_id = site.id
       LEFT JOIN public.website_versions AS version ON version.website_id = site.id AND version.id = site.published_version_id
       WHERE site.id = $1 AND asset.id = $2 FOR UPDATE OF site, asset`,
      [websiteId, assetId],
    );
    const asset = result.rows[0];
    if (!asset) throw new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
    if (referencedMediaIds(asset.draft_content).has(assetId) || referencedMediaIds(asset.content_snapshot).has(assetId) || asset.product_referenced_by_draft === true) {
      throw new ApiError(409, "MEDIA_ASSET_IN_USE", "Remove this image from the draft and any published version before deleting it.");
    }
    await transaction.query("DELETE FROM public.media_assets WHERE website_id = $1 AND id = $2", [websiteId, assetId]);
    await transaction.query(
      `INSERT INTO public.activity_events (id, website_id, actor_user_id, action_type, target_type, target_id)
       VALUES ($1, $2, $3, 'website.media.deleted', 'media_asset', $4)`,
      [randomUUID(), websiteId, actorId, assetId],
    );
    return asset;
  }, getPool);
  await discardDeletedImage(storage, deleted as StoredImageRow);
}
