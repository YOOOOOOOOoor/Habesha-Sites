import { randomUUID } from "node:crypto";
import {
  DEFAULT_WEBSITE_TEMPLATE,
  WebsiteDraftContentSchema,
  createInitialWebsiteTemplateContent,
  parseWebsiteTemplateContent,
  type CreateWebsiteInput,
  type UpdateWebsiteSettingsInput,
  type WebsiteCollection,
  type WebsiteDetail,
  type WebsiteRecord,
  CafeTemplateDesignIdSchema,
  CatalogTemplateIdSchema,
  GeneratedTemplateIdSchema,
  isSelectableBuiltInTemplateId,
  PersonalBuiltInTemplateIdSchema,
  PlatformBuiltInTemplateIdSchema,
  type PlatformBuiltInTemplateId,
  SharedWebsiteContentV1Schema,
  PersonalWebsiteContentV1Schema,
  createInitialPersonalWebsiteContent,
  type PersonalBuiltInTemplateId,
  createRestaurantCatalogDefaults,
} from "@habesha/contracts";
import type { DatabaseQueryExecutor, ManagedDatabasePool } from "../database/pool.js";
import { registerTransactionRollbackCleanup, withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { readTemplateDefaultMediaForCopy, readTemplateDefaultsSnapshot } from "../settings/templateDefaults.js";

/** Café designs whose first draft is the template sample when no platform defaults have been saved yet. */
const STUDIO_SAMPLE_DESIGNS: ReadonlySet<string> = new Set(["cafe-urban", "cafe-heritage", "butter-crumb"]);
import { createInitialCafeTemplateDefaults, CafeWebsiteContentV3Schema, GeneratedTemplateDesignConfigSchema, normalizeGeneratedTemplateDesignConfig } from "@habesha/contracts";
import type { MediaStorage } from "../media/mediaStorage.js";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { inspectImage } from "../media/imageValidation.js";
import { accountCategoryOfTemplate, assertTemplateCategoryForNewWebsite } from "../subscriptions/accountCategoryService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;

function customerWebsiteMembershipFilter(userParameter: string) {
  return `(${userParameter}::uuid IS NULL OR EXISTS (
    SELECT 1 FROM public.website_memberships AS membership
    JOIN public.website_memberships AS owner ON owner.website_id=membership.website_id AND owner.role='owner'
    JOIN public.users AS owner_account ON owner_account.id=owner.user_id AND owner_account.is_active=true
    WHERE membership.website_id=site.id AND membership.user_id=${userParameter}
  ))`;
}
export type WebsiteCreationEntitlementCheck = (
  transaction: DatabaseQueryExecutor,
  customerId: string,
) => Promise<string | void>;
export type WebsiteCreationFinalizer = (
  transaction: DatabaseQueryExecutor,
  customerId: string,
  websiteId: string,
) => Promise<void>;
export type WebsiteInitialContentTransform = (content: unknown) => unknown;
export interface WebsiteTemplateMediaOptions { templateStorage: MediaStorage; websiteStorage: MediaStorage }

interface WebsiteRow {
  id: string;
  slug: string;
  business_name: string | null;
  content: unknown;
  status: "active" | "suspended";
  expires_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  revision: string | number | null;
  lifecycle_state: WebsiteRecord["lifecycleState"];
  catalog_template_id?: string | null;
}

interface WebsiteDetailRow extends WebsiteRow {
  draft_content: unknown;
}

function toIso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function toWebsiteRecord(row: WebsiteRow): WebsiteRecord {
  const parsedContent = row.content === null ? undefined : parseWebsiteTemplateContent(row.content)?.content;
  const sharedContent = row.content === null ? undefined : SharedWebsiteContentV1Schema.safeParse(row.content);
  const personalContent = row.content === null ? undefined : PersonalWebsiteContentV1Schema.safeParse(row.content);
  const candidateDesign = (parsedContent as { presentation?: { design?: unknown } } | undefined)?.presentation?.design;
  const parsedDesign = CafeTemplateDesignIdSchema.safeParse(candidateDesign);
  return {
    id: row.id,
    slug: row.slug,
    businessName: row.business_name ?? (sharedContent?.success ? sharedContent.data.identity.name : personalContent?.success ? personalContent.data.identity.name : row.content === null ? null : parsedContent?.businessName ?? WebsiteDraftContentSchema.parse(row.content).businessName),
    status: row.status,
    lifecycleState: row.lifecycle_state,
    expiresAt: row.expires_at === null ? null : toIso(row.expires_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    revision: row.revision === null ? null : Number(row.revision),
    catalogTemplateId: row.catalog_template_id ?? null,
    ...(parsedDesign.success ? { templateId: parsedDesign.data } : {}),
  };
}

function toWebsiteDetail(row: WebsiteDetailRow): WebsiteDetail {
  if (row.revision === null || row.draft_content === null || row.draft_content === undefined) {
    throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft. Its settings cannot be opened.");
  }
  const shared = SharedWebsiteContentV1Schema.safeParse(row.draft_content);
  const personal = PersonalWebsiteContentV1Schema.safeParse(row.draft_content);
  const unified = shared.success ? shared.data : personal.success ? personal.data : undefined;
  const cafeContent = unified ? undefined : parseWebsiteTemplateContent(row.draft_content)?.content ?? WebsiteDraftContentSchema.parse(row.draft_content);
  return {
    ...toWebsiteRecord({ ...row, content: row.draft_content }),
    businessName: unified ? unified.identity.name : cafeContent!.businessName,
    revision: Number(row.revision),
    description: unified ? unified.seo.description ?? unified.identity.tagline ?? "" : cafeContent!.description,
    seoTitle: unified ? unified.seo.title ?? unified.identity.name : cafeContent!.seo.title,
    seoDescription: unified ? unified.seo.description ?? "" : cafeContent!.seo.description,
    canonicalUrl: unified ? unified.seo.canonicalUrl ?? null : cafeContent!.seo.canonicalUrl || null,
    openGraphImageUrl: unified ? unified.seo.openGraphImageUrl ?? unified.seo.socialImage?.url ?? null : cafeContent!.seo.openGraphImageUrl || null,
  };
}

function containsSlugConflict(error: unknown): boolean {
  const pending: unknown[] = [error];
  const seen = new Set<unknown>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    if (typeof current === "object") {
      const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown; errors?: unknown };
      if (candidate.code === "23505" && candidate.constraint === "websites_slug_key") return true;
      if (candidate.cause) pending.push(candidate.cause);
      if (Array.isArray(candidate.errors)) pending.push(...candidate.errors);
    }
  }
  return false;
}

function throwIfSlugConflict(error: unknown): never {
  if (containsSlugConflict(error)) {
    throw new ApiError(409, "WEBSITE_SLUG_TAKEN", "That website address is already in use.", { cause: error });
  }
  throw error;
}

function createEvent(executor: { query: (sql: string, values?: unknown[]) => Promise<unknown> }, websiteId: string, actorId: string, action: string) {
  return executor.query(
    `INSERT INTO public.activity_events (id, website_id, actor_user_id, action_type, target_type, target_id)
     VALUES ($1, $2, $3, $4, 'website', $2)`,
    [randomUUID(), websiteId, actorId, action],
  );
}

export async function listWebsites(
  query: { search?: string; status: "all" | "active" | "suspended" | "expired"; page: number; pageSize: number },
  getPool: GetPool,
  accessibleToUserId?: string,
): Promise<WebsiteCollection> {
  const client = await getPool().connect();
  let discard: Error | undefined;
  let transactionOpen = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionOpen = true;
    const search = query.search?.trim() || null;
    const statusExpression = `CASE
      WHEN site.status = 'suspended' THEN 'suspended'
      WHEN site.expires_at IS NOT NULL AND site.expires_at <= transaction_timestamp() THEN 'expired'
      ELSE 'active' END`;
    const result = await client.query<WebsiteRow>(
      `SELECT site.id, site.slug, draft.content, draft.catalog_template_id,
         draft.content->>'businessName' AS business_name,
         site.status, site.expires_at, site.created_at, site.updated_at, draft.revision,
         ${statusExpression} AS lifecycle_state
       FROM public.websites AS site
       LEFT JOIN public.website_drafts AS draft ON draft.website_id = site.id
       WHERE ${customerWebsiteMembershipFilter("$5")}
         AND ($1::text IS NULL OR site.slug ILIKE '%' || $1 || '%'
         OR draft.content->>'businessName' ILIKE '%' || $1 || '%'
         OR draft.content->'identity'->>'name' ILIKE '%' || $1 || '%')
         AND ($2::text = 'all' OR ${statusExpression} = $2)
       ORDER BY site.updated_at DESC, site.id
       LIMIT $3 OFFSET $4`,
      [search, query.status, query.pageSize, (query.page - 1) * query.pageSize, accessibleToUserId ?? null],
    );
    const totalResult = await client.query<{ total: string | number }>(
      `SELECT count(*)::int AS total
       FROM public.websites AS site
       LEFT JOIN public.website_drafts AS draft ON draft.website_id = site.id
       WHERE ${customerWebsiteMembershipFilter("$3")}
         AND ($1::text IS NULL OR site.slug ILIKE '%' || $1 || '%'
         OR draft.content->>'businessName' ILIKE '%' || $1 || '%'
         OR draft.content->'identity'->>'name' ILIKE '%' || $1 || '%')
         AND ($2::text = 'all' OR ${statusExpression} = $2)`,
      [search, query.status, accessibleToUserId ?? null],
    );
    const summaryResult = await client.query<{ total: string | number; active: string | number; suspended: string | number; expired: string | number }>(
      `SELECT count(*)::int AS total,
         count(*) FILTER (WHERE site.status = 'suspended')::int AS suspended,
         count(*) FILTER (WHERE ${statusExpression} = 'expired')::int AS expired,
         count(*) FILTER (WHERE ${statusExpression} = 'active')::int AS active
       FROM public.websites AS site
       WHERE ${customerWebsiteMembershipFilter("$1")}`,
      [accessibleToUserId ?? null],
    );
    const totalItems = Number(totalResult.rows[0]?.total ?? 0);
    const summary = summaryResult.rows[0];
    const response: WebsiteCollection = {
      items: result.rows.map(toWebsiteRecord),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / query.pageSize),
      },
      summary: {
        total: Number(summary?.total ?? 0),
        active: Number(summary?.active ?? 0),
        suspended: Number(summary?.suspended ?? 0),
        expired: Number(summary?.expired ?? 0),
      },
    };
    await client.query("COMMIT");
    transactionOpen = false;
    return response;
  } catch (error) {
    discard = error instanceof Error ? error : new Error("Website listing failed.", { cause: error });
    if (transactionOpen) {
      try {
        await client.query("ROLLBACK");
        transactionOpen = false;
      } catch (rollbackError) {
        discard = new AggregateError([discard, rollbackError], "Website listing and rollback both failed.");
      }
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function getWebsite(websiteId: string, getPool: GetPool): Promise<WebsiteDetail> {
  const client = await getPool().connect();
  let discard: Error | undefined;
  try {
    const result = await client.query<WebsiteDetailRow>(
      `SELECT site.id, site.slug, site.status, site.expires_at, site.created_at, site.updated_at,
         draft.revision, draft.content AS draft_content,
         draft.catalog_template_id,
         draft.content->>'businessName' AS business_name,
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
    if (row.revision === null || row.draft_content === null) {
      throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft. Its settings cannot be opened.");
    }
    return toWebsiteDetail(row);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    discard = error instanceof Error ? error : new Error("Website lookup failed.", { cause: error });
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function createWebsite(
  input: CreateWebsiteInput,
  actorId: string,
  getPool: GetPool,
  ownerUserId?: string,
  entitlementCheck?: WebsiteCreationEntitlementCheck,
  finalizeCustomerCreation?: WebsiteCreationFinalizer,
  transformInitialContent?: WebsiteInitialContentTransform,
  transactionOverride?: DatabaseQueryExecutor,
  templateMedia?: WebsiteTemplateMediaOptions,
): Promise<WebsiteDetail> {
  if (ownerUserId && !entitlementCheck) {
    throw new ApiError(503, "ENTITLEMENT_POLICY_UNAVAILABLE", "Customer website creation is not configured.");
  }
  const websiteId = randomUUID();
  const catalogTemplateId = input.catalogTemplateId;
  const legacyDesignId = input.templateId;
  const legacyGeneratedTemplateId = input.generatedTemplateId;
  const hasConflictingTemplateSelection =
    (legacyDesignId !== undefined && legacyGeneratedTemplateId !== undefined)
    || (catalogTemplateId !== undefined && legacyDesignId !== undefined && catalogTemplateId !== legacyDesignId)
    || (catalogTemplateId !== undefined && legacyGeneratedTemplateId !== undefined && catalogTemplateId !== legacyGeneratedTemplateId);
  if (hasConflictingTemplateSelection) {
    throw new ApiError(422, "TEMPLATE_SELECTION_CONFLICT", "The supplied template selections do not identify the same template.");
  }
  const selectedCatalogId = input.catalogTemplateId ?? input.generatedTemplateId ?? input.templateId ?? "modern-editorial";
  const parsedCatalogId = CatalogTemplateIdSchema.safeParse(selectedCatalogId);
  const cafeSelection = CafeTemplateDesignIdSchema.safeParse(selectedCatalogId);
  const generatedSelection = GeneratedTemplateIdSchema.safeParse(selectedCatalogId);
  if (!parsedCatalogId.success || (!generatedSelection.success && !isSelectableBuiltInTemplateId(selectedCatalogId))) {
    throw new ApiError(422, "TEMPLATE_NOT_READY", "This catalog template is not available for website editing yet.");
  }
  const designId = cafeSelection.success ? cafeSelection.data : "modern-editorial";
  // Built-in defaults are read only for non-generated selections, which the allowlist check above has already
  // restricted to platform built-ins; generated selections use their own content configuration instead.
  const platformBuiltInSelection = PlatformBuiltInTemplateIdSchema.safeParse(selectedCatalogId);
  const builtInDefaultsTemplateId: PlatformBuiltInTemplateId = platformBuiltInSelection.success ? platformBuiltInSelection.data : "modern-editorial";
  const ecommerceTemplateId = selectedCatalogId === "ecommerce-brutalist" ? "ecommerce-brutalist" : undefined;
  const restaurantTemplateId = selectedCatalogId === "restaurant-heritage" || selectedCatalogId === "restaurant-modern" ? selectedCatalogId : undefined;
  const personalTemplateId = PersonalBuiltInTemplateIdSchema.safeParse(selectedCatalogId).success ? selectedCatalogId as PersonalBuiltInTemplateId : undefined;
  const generatedTemplateId = generatedSelection.success ? generatedSelection.data : undefined;
  const stagedStorageKeys: string[] = [];
  try {
    const create = async (transaction: DatabaseQueryExecutor) => {
      const websiteExpiry: string | Date | null = input.expiresAt ?? null;
      if (ownerUserId) {
        const owner = await transaction.query<{ id: string }>(
          `SELECT id FROM public.users WHERE id = $1 AND platform_role = 'client' AND is_active = true FOR UPDATE`,
          [ownerUserId],
        );
        if (!owner.rows[0]) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer account was not found.");
        const existingWebsiteId = await entitlementCheck!(transaction, ownerUserId);
        if (existingWebsiteId) {
          const existingResult = await transaction.query<WebsiteDetailRow>(
             `SELECT site.id, site.slug, site.status, site.expires_at, site.created_at, site.updated_at,
               draft.revision, draft.content AS draft_content,
               draft.catalog_template_id,
               draft.content->>'businessName' AS business_name,
               CASE WHEN site.status = 'suspended' THEN 'suspended'
                 WHEN site.expires_at IS NOT NULL AND site.expires_at <= transaction_timestamp() THEN 'expired'
                 ELSE 'active' END AS lifecycle_state
             FROM public.websites AS site
             JOIN public.website_memberships AS membership ON membership.website_id = site.id AND membership.user_id = $2 AND membership.role = 'owner'
             JOIN public.website_drafts AS draft ON draft.website_id = site.id
             WHERE site.id = $1`,
            [existingWebsiteId, ownerUserId],
          );
          if (!existingResult.rows[0]) throw new ApiError(409, "ONBOARDING_WEBSITE_MISSING", "The completed onboarding website could not be found.");
          return toWebsiteDetail(existingResult.rows[0]);
        }
      }
      let generatedDesignConfig: ReturnType<typeof GeneratedTemplateDesignConfigSchema.parse> | null = null;
      let generatedContentConfig: unknown | null = null;
      let generatedCategory: string | null = null;
      if (generatedTemplateId) {
        const generated = await transaction.query<{ category: string; design_config: unknown; content_config: unknown; status: string; is_visible: boolean }>(
          `SELECT template.category,template.design_config,template.content_config,template.status,COALESCE(visibility.is_visible,true) AS is_visible
           FROM public.generated_cafe_templates AS template
           LEFT JOIN public.platform_template_visibility AS visibility ON visibility.template_id=template.template_id
           WHERE template.template_id=$1`, [generatedTemplateId],
        );
        const row = generated.rows[0];
        if (!row) throw new ApiError(404, "GENERATED_TEMPLATE_NOT_FOUND", "The selected generated template is unavailable.");
        if ((row.category ?? "cafe-bakery") !== "cafe-bakery") throw new ApiError(422, "TEMPLATE_NOT_READY", "Generated templates outside Cafe & Bakery are not supported yet.");
        generatedCategory = row.category ?? "cafe-bakery";
        if (!row.is_visible || row.status === "archived") throw new ApiError(409, "TEMPLATE_HIDDEN", "Choose a visible template before creating a website.");
        try {
          generatedDesignConfig = normalizeGeneratedTemplateDesignConfig(row.design_config);
          if (row.content_config != null) generatedContentConfig = CafeWebsiteContentV3Schema.parse(row.content_config);
        }
        catch (error) { throw new ApiError(409, "GENERATED_TEMPLATE_INVALID", "The selected generated template is invalid.", { cause: error }); }
      }
      const templateVisibility = generatedTemplateId ? { rows: [] as Array<{ is_visible: boolean }> } : await transaction.query<{ is_visible: boolean }>(
        "SELECT is_visible FROM public.platform_template_visibility WHERE template_id=$1",
        [personalTemplateId ?? restaurantTemplateId ?? ecommerceTemplateId ?? designId],
      );
      if (templateVisibility.rows[0]?.is_visible === false) throw new ApiError(409, "TEMPLATE_HIDDEN", "Choose a visible template before creating a website.");
      // One category per account: the template must match it, and the first website sets it.
      if (ownerUserId) {
        await assertTemplateCategoryForNewWebsite(transaction, {
          customerId: ownerUserId,
          templateCategory: accountCategoryOfTemplate(selectedCatalogId, generatedCategory),
          confirmedCategory: input.accountCategory,
          source: actorId === ownerUserId ? "customer_confirmed" : "admin",
        });
      }
      const inserted = await transaction.query<WebsiteRow>(
        `INSERT INTO public.websites (id, slug, status, expires_at, created_by_user_id)
         VALUES ($1, $2, 'active', $3::timestamptz, $4)
         RETURNING id, slug, status, expires_at, created_at, updated_at,
           CASE WHEN status = 'suspended' THEN 'suspended'
             WHEN expires_at IS NOT NULL AND expires_at <= transaction_timestamp() THEN 'expired'
             ELSE 'active' END AS lifecycle_state`,
        [websiteId, input.slug, websiteExpiry, actorId],
      );
      const website = inserted.rows[0];
      if (!website) throw new Error("Website insert did not return the created website.");
      const master = generatedDesignConfig ? generatedContentConfig : await readTemplateDefaultsSnapshot(transaction, builtInDefaultsTemplateId);
      const initialContent = personalTemplateId
        ? master ?? createInitialPersonalWebsiteContent(personalTemplateId)
        : restaurantTemplateId
        ? master ?? createRestaurantCatalogDefaults(restaurantTemplateId === "restaurant-heritage" ? "Sable & Stone" : "Good Company", restaurantTemplateId === "restaurant-heritage" ? "luxury" : "modern")
        // The template-studio designs start from their sample content even before an admin has saved defaults,
        // so a new website looks like the template preview. This reads code defaults only; nothing is written.
        : master ?? (STUDIO_SAMPLE_DESIGNS.has(designId) ? createInitialCafeTemplateDefaults(designId) : undefined) ?? (() => {
          const { content } = createInitialWebsiteTemplateContent(DEFAULT_WEBSITE_TEMPLATE.id, DEFAULT_WEBSITE_TEMPLATE.version, input);
          return { ...content, presentation: createInitialCafeTemplateDefaults(designId).presentation };
        })();
      if (personalTemplateId) {
        const personalContent = structuredClone(PersonalWebsiteContentV1Schema.parse(initialContent));
        personalContent.identity.name = input.businessName;
        personalContent.seo.title = input.businessName;
        personalContent.seo.description = input.description.slice(0, 500);
        const mediaIds = collectTemplateMediaIds(personalContent);
        if (mediaIds.length && !templateMedia) throw new ApiError(503, "TEMPLATE_MEDIA_COPY_UNAVAILABLE", "Template images cannot be copied into this website right now.");
        for (const sourceId of mediaIds) {
          const source = await readTemplateDefaultMediaForCopy(transaction, personalTemplateId, sourceId, templateMedia!.templateStorage);
          const image = inspectImage(source.bytes);
          if (image.mediaType !== source.mediaType) throw new ApiError(500, "TEMPLATE_DEFAULT_MEDIA_INVALID", "A saved template image is invalid.");
          const copyId = randomUUID(); const storageKey = `${copyId}.${image.extension}`;
          await templateMedia!.websiteStorage.write(storageKey, source.bytes); stagedStorageKeys.push(storageKey);
          registerTransactionRollbackCleanup(transaction, async () => templateMedia!.websiteStorage.remove(storageKey).catch(() => undefined));
          await transaction.query(`INSERT INTO public.media_assets(id,website_id,provider,storage_key,media_type,width,height,size_bytes,created_by_user_id,original_filename) VALUES($1,$2,'local',$3,$4,$5,$6,$7,$8,'Template default image')`, [copyId, websiteId, storageKey, image.mediaType, image.width, image.height, source.bytes.length, actorId]);
          replaceTemplateMediaReference(personalContent, sourceId, copyId);
        }
        const finalContent = PersonalWebsiteContentV1Schema.parse(personalContent);
        const draft = await transaction.query<{ revision: number; updated_at: Date | string }>(
          `INSERT INTO public.website_drafts
           (website_id, template_key, template_revision, content, revision, updated_by_user_id, generated_design_config, catalog_template_id)
           VALUES ($1, 'personal', '1', $2::jsonb, 1, $3, NULL, $4)
           RETURNING revision, updated_at`,
          [websiteId, JSON.stringify(finalContent), actorId, selectedCatalogId],
        );
        if (!draft.rows[0]) throw new Error("Website draft insert did not return the created draft.");
        if (ownerUserId) await transaction.query(`INSERT INTO public.website_memberships (id, website_id, user_id, role) VALUES ($1, $2, $3, 'owner')`, [randomUUID(), websiteId, ownerUserId]);
        await createEvent(transaction, websiteId, actorId, "website.created");
        if (ownerUserId && finalizeCustomerCreation) await finalizeCustomerCreation(transaction, ownerUserId, websiteId);
        return toWebsiteDetail({ ...website, business_name: finalContent.identity.name, draft_content: finalContent, revision: draft.rows[0].revision, catalog_template_id: selectedCatalogId });
      }
      if (restaurantTemplateId) {
        const sharedContent = structuredClone(SharedWebsiteContentV1Schema.parse(initialContent));
        sharedContent.identity.name = input.businessName;
        sharedContent.seo.title = input.businessName;
        sharedContent.seo.description = input.description.slice(0, 500);
        if (sharedContent.hero) sharedContent.hero.text = input.description;
        const mediaIds = collectTemplateMediaIds(sharedContent);
        if (mediaIds.length && !templateMedia) throw new ApiError(503, "TEMPLATE_MEDIA_COPY_UNAVAILABLE", "Template images cannot be copied into this website right now.");
        for (const sourceId of mediaIds) {
          const source = await readTemplateDefaultMediaForCopy(transaction, restaurantTemplateId, sourceId, templateMedia!.templateStorage);
          const image = inspectImage(source.bytes);
          if (image.mediaType !== source.mediaType) throw new ApiError(500, "TEMPLATE_DEFAULT_MEDIA_INVALID", "A saved template image is invalid.");
          const copyId = randomUUID(); const storageKey = `${copyId}.${image.extension}`;
          await templateMedia!.websiteStorage.write(storageKey, source.bytes); stagedStorageKeys.push(storageKey);
          registerTransactionRollbackCleanup(transaction, async () => templateMedia!.websiteStorage.remove(storageKey).catch(() => undefined));
          await transaction.query(`INSERT INTO public.media_assets(id,website_id,provider,storage_key,media_type,width,height,size_bytes,created_by_user_id,original_filename) VALUES($1,$2,'local',$3,$4,$5,$6,$7,$8,'Template default image')`, [copyId, websiteId, storageKey, image.mediaType, image.width, image.height, source.bytes.length, actorId]);
          replaceTemplateMediaReference(sharedContent, sourceId, copyId);
        }
        const finalContent = transformInitialContent
          ? SharedWebsiteContentV1Schema.parse(transformInitialContent(sharedContent))
          : sharedContent;
        const draft = await transaction.query<{ revision: number; updated_at: Date | string }>(
          `INSERT INTO public.website_drafts
           (website_id, template_key, template_revision, content, revision, updated_by_user_id, generated_design_config, catalog_template_id)
           VALUES ($1, 'shared', '1', $2::jsonb, 1, $3, NULL, $4)
           RETURNING revision, updated_at`,
          [websiteId, JSON.stringify(finalContent), actorId, selectedCatalogId],
        );
        if (!draft.rows[0]) throw new Error("Website draft insert did not return the created draft.");
        if (ownerUserId) await transaction.query(`INSERT INTO public.website_memberships (id, website_id, user_id, role) VALUES ($1, $2, $3, 'owner')`, [randomUUID(), websiteId, ownerUserId]);
        await createEvent(transaction, websiteId, actorId, "website.created");
        if (ownerUserId && finalizeCustomerCreation) await finalizeCustomerCreation(transaction, ownerUserId, websiteId);
        return toWebsiteDetail({ ...website, business_name: finalContent.identity.name, draft_content: finalContent, revision: draft.rows[0].revision, catalog_template_id: selectedCatalogId });
      }
      const copiedContent = structuredClone(CafeWebsiteContentV3Schema.parse(initialContent));
      const oldBusinessName = copiedContent.businessName;
      const seoSuffix = copiedContent.seo.title.startsWith(oldBusinessName) ? copiedContent.seo.title.slice(oldBusinessName.length) : "";
      copiedContent.slug = input.slug;
      copiedContent.businessName = input.businessName;
      copiedContent.description = input.description;
      copiedContent.seo.title = `${input.businessName}${seoSuffix}`;
      copiedContent.seo.description = input.description.slice(0, 1000);
      const mediaIds = collectTemplateMediaIds(copiedContent);
      if (mediaIds.length && !templateMedia) throw new ApiError(503, "TEMPLATE_MEDIA_COPY_UNAVAILABLE", "Template images cannot be copied into this website right now.");
      /** Template image id → the website's own copy, used to seed the store's products below. */
      const copiedMediaIds = new Map<string, string>();
      for (const sourceId of mediaIds) {
        const source = await readTemplateDefaultMediaForCopy(transaction, generatedTemplateId ?? ecommerceTemplateId ?? designId, sourceId, templateMedia!.templateStorage);
        let image: ReturnType<typeof inspectImage>;
        try { image = inspectImage(source.bytes); }
        catch (error) { throw new ApiError(500, "TEMPLATE_DEFAULT_MEDIA_INVALID", "A saved template image is invalid.", { cause: error }); }
        if (image.mediaType !== source.mediaType) throw new ApiError(500, "TEMPLATE_DEFAULT_MEDIA_INVALID", "A saved template image is invalid.");
        const copyId = randomUUID();
        const storageKey = `${copyId}.${image.extension}`;
        await templateMedia!.websiteStorage.write(storageKey, source.bytes);
        stagedStorageKeys.push(storageKey);
        registerTransactionRollbackCleanup(transaction, async () => templateMedia!.websiteStorage.remove(storageKey).catch(() => undefined));
        await transaction.query(
          `INSERT INTO public.media_assets(id,website_id,provider,storage_key,media_type,width,height,size_bytes,created_by_user_id,original_filename)
           VALUES($1,$2,'local',$3,$4,$5,$6,$7,$8,'Template default image')`,
          [copyId, websiteId, storageKey, image.mediaType, image.width, image.height, source.bytes.length, actorId],
        );
        replaceTemplateMediaReference(copiedContent, sourceId, copyId);
        copiedMediaIds.set(sourceId, copyId);
      }
      // A store's products live in its own product records, not in the draft content: move the template's
      // default catalog into fresh records for this website (new ids, its own image copies).
      const seededCatalog = ecommerceTemplateId ? takeDefaultProductCatalog(copiedContent, copiedMediaIds) : undefined;
      const finalContent = CafeWebsiteContentV3Schema.parse(transformInitialContent ? transformInitialContent(copiedContent) : copiedContent);
      const draft = await transaction.query<{ revision: number; updated_at: Date | string }>(
        `INSERT INTO public.website_drafts
         (website_id, template_key, template_revision, content, revision, updated_by_user_id, generated_design_config, catalog_template_id)
         VALUES ($1, $4, $5, $2::jsonb, 1, $3, $6::jsonb, $7)
         RETURNING revision, updated_at`,
        [websiteId, JSON.stringify(finalContent), actorId, DEFAULT_WEBSITE_TEMPLATE.id, DEFAULT_WEBSITE_TEMPLATE.version, generatedDesignConfig ? JSON.stringify(generatedDesignConfig) : null, selectedCatalogId],
      );
      if (!draft.rows[0]) throw new Error("Website draft insert did not return the created draft.");
      if (seededCatalog) await insertSeededProductCatalog(transaction, websiteId, seededCatalog);
      if (ownerUserId) {
        await transaction.query(
          `INSERT INTO public.website_memberships (id, website_id, user_id, role)
           VALUES ($1, $2, $3, 'owner')`,
          [randomUUID(), websiteId, ownerUserId],
        );
      }
      await createEvent(transaction, websiteId, actorId, "website.created");
      if (ownerUserId && finalizeCustomerCreation) await finalizeCustomerCreation(transaction, ownerUserId, websiteId);
      return toWebsiteDetail({
        ...website,
        business_name: finalContent.businessName,
        draft_content: finalContent,
        revision: draft.rows[0].revision,
        catalog_template_id: selectedCatalogId,
      });
    };
    return await (transactionOverride ? create(transactionOverride) : withTransaction(create, getPool));
  } catch (error) {
    if (templateMedia) await Promise.all(stagedStorageKeys.map((key) => templateMedia.websiteStorage.remove(key).catch(() => undefined)));
    throwIfSlugConflict(error);
  }
}

type SeededCatalog = { categories: CafeWebsiteContentV3["productCatalog"]["categories"]; products: CafeWebsiteContentV3["productCatalog"]["products"] };

/**
 * Takes the default products and categories out of copied template content and gives them new ids for
 * the new website. Product images must be the website's own uploads, so images that were not copied
 * are dropped, and a product left without images is not seeded.
 */
function takeDefaultProductCatalog(content: CafeWebsiteContentV3, copiedMediaIds: ReadonlyMap<string, string>): SeededCatalog {
  const catalog = content.productCatalog;
  const categoryIds = new Map(catalog.categories.map((category) => [category.id, randomUUID()]));
  const categories = catalog.categories.map((category) => ({ ...category, id: categoryIds.get(category.id)! }));
  const products = catalog.products.flatMap((product) => {
    const images = product.images.flatMap((image) => {
      const copyId = copiedMediaIds.get(image.id);
      return copyId ? [{ ...image, id: copyId, imageUrl: `/media/${copyId}` }] : [];
    });
    if (!images.length) return [];
    return [{ ...product, id: randomUUID(), categoryId: product.categoryId ? categoryIds.get(product.categoryId) ?? null : null, images }];
  });
  catalog.categories = [];
  catalog.products = [];
  return { categories, products };
}

async function insertSeededProductCatalog(executor: { query: (sql: string, values?: unknown[]) => Promise<unknown> }, websiteId: string, catalog: SeededCatalog): Promise<void> {
  for (const category of catalog.categories) {
    await executor.query("INSERT INTO public.website_product_categories (id, website_id, name, slug, sort_order) VALUES ($1,$2,$3,$4,$5)", [category.id, websiteId, category.name, category.slug, category.order]);
  }
  for (const product of catalog.products) {
    await executor.query(`INSERT INTO public.website_products (id, website_id, category_id, slug, name, short_description, description, price, sale_price, images, colors, variants, specifications, availability, featured, publication_status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14,$15,$16)`,
    [product.id, websiteId, product.categoryId, product.slug, product.name, product.shortDescription, product.description, product.price, product.salePrice ?? null, JSON.stringify(product.images), JSON.stringify(product.colors), JSON.stringify(product.variants), JSON.stringify(product.specifications), product.availability, product.featured, product.publicationStatus]);
  }
}

function collectTemplateMediaIds(content: unknown): string[] {
  const ids = new Set<string>();
  const visit = (value: unknown, key?: string) => {
    if (typeof value === "string" && (key === "imageUrl" || key === "openGraphImageUrl" || key === "url")) {
      const match = /^\/media\/([0-9a-f-]{36})$/u.exec(value);
      if (match) ids.add(match[1]!);
    } else if (Array.isArray(value)) value.forEach((entry) => visit(entry));
    else if (value && typeof value === "object") for (const [childKey, child] of Object.entries(value)) visit(child, childKey);
  };
  visit(content);
  return [...ids];
}

function replaceTemplateMediaReference(content: unknown, oldId: string, newId: string): void {
  if (Array.isArray(content)) { content.forEach((entry) => replaceTemplateMediaReference(entry, oldId, newId)); return; }
  if (!content || typeof content !== "object") return;
  for (const [key, value] of Object.entries(content)) {
    if ((key === "imageUrl" || key === "openGraphImageUrl" || key === "url") && value === `/media/${oldId}`) (content as Record<string, unknown>)[key] = `/media/${newId}`;
    else replaceTemplateMediaReference(value, oldId, newId);
  }
}

export async function updateWebsiteSettings(
  websiteId: string,
  input: UpdateWebsiteSettingsInput,
  actorId: string,
  getPool: GetPool,
  allowExpirationChange = true,
): Promise<WebsiteDetail> {
  return withTransaction(async (transaction) => {
    const currentResult = await transaction.query<WebsiteDetailRow>(
      `SELECT site.id, site.slug, site.status, site.expires_at, site.created_at, site.updated_at,
         draft.revision, draft.content AS draft_content,
         draft.catalog_template_id,
         draft.content->>'businessName' AS business_name,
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
      if (exists.rows[0]?.exists) throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft. Its settings cannot be changed.");
      throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    }
    if (Number(current.revision) !== input.expectedRevision) {
      throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload and try again.");
    }

    const seo = {
      title: input.seoTitle,
      description: input.seoDescription,
      canonicalUrl: input.canonicalUrl || undefined,
      openGraphImageUrl: input.openGraphImageUrl || undefined,
    };
    const personalCurrent = PersonalWebsiteContentV1Schema.safeParse(current.draft_content);
    if (personalCurrent.success) {
      const content = PersonalWebsiteContentV1Schema.parse({
        ...personalCurrent.data,
        identity: { ...personalCurrent.data.identity, name: input.businessName },
        hero: personalCurrent.data.hero ? { ...personalCurrent.data.hero, title: input.businessName, text: input.description } : personalCurrent.data.hero,
        seo,
      });
      const updatedWebsite = await transaction.query<Pick<WebsiteDetailRow, "status" | "expires_at" | "updated_at">>(`UPDATE public.websites SET expires_at=$2::timestamptz,updated_at=clock_timestamp() WHERE id=$1 RETURNING status,expires_at,updated_at,CASE WHEN status='suspended' THEN 'suspended' WHEN expires_at IS NOT NULL AND expires_at<=transaction_timestamp() THEN 'expired' ELSE 'active' END AS lifecycle_state`, [websiteId, allowExpirationChange ? input.expiresAt : current.expires_at]);
      const updatedDraft = await transaction.query<{ revision: string | number; updated_at: Date | string }>(`UPDATE public.website_drafts SET content=$3::jsonb,revision=revision+1,updated_by_user_id=$4,updated_at=clock_timestamp() WHERE website_id=$1 AND revision=$2 RETURNING revision,updated_at`, [websiteId, input.expectedRevision, JSON.stringify(content), actorId]);
      if (!updatedWebsite.rows[0] || !updatedDraft.rows[0]) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload and try again.");
      await createEvent(transaction, websiteId, actorId, "website.settings.updated");
      return toWebsiteDetail({ ...current, ...updatedWebsite.rows[0], content, draft_content: content, business_name: content.identity.name, revision: updatedDraft.rows[0].revision, updated_at: updatedWebsite.rows[0].updated_at });
    }
    const sharedCurrent = SharedWebsiteContentV1Schema.safeParse(current.draft_content);
    if (sharedCurrent.success) {
      const content = SharedWebsiteContentV1Schema.parse({
        ...sharedCurrent.data,
        identity: { ...sharedCurrent.data.identity, name: input.businessName },
        hero: sharedCurrent.data.hero ? { ...sharedCurrent.data.hero, title: input.businessName, text: input.description } : sharedCurrent.data.hero,
        seo,
      });
      const updatedWebsite = await transaction.query<Pick<WebsiteDetailRow, "status" | "expires_at" | "updated_at">>(`UPDATE public.websites SET expires_at=$2::timestamptz,updated_at=clock_timestamp() WHERE id=$1 RETURNING status,expires_at,updated_at,CASE WHEN status='suspended' THEN 'suspended' WHEN expires_at IS NOT NULL AND expires_at<=transaction_timestamp() THEN 'expired' ELSE 'active' END AS lifecycle_state`, [websiteId, allowExpirationChange ? input.expiresAt : current.expires_at]);
      const updatedDraft = await transaction.query<{ revision: string | number; updated_at: Date | string }>(`UPDATE public.website_drafts SET content=$3::jsonb,revision=revision+1,updated_by_user_id=$4,updated_at=clock_timestamp() WHERE website_id=$1 AND revision=$2 RETURNING revision,updated_at`, [websiteId, input.expectedRevision, JSON.stringify(content), actorId]);
      if (!updatedWebsite.rows[0] || !updatedDraft.rows[0]) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload and try again.");
      await createEvent(transaction, websiteId, actorId, "website.settings.updated");
      return toWebsiteDetail({ ...current, ...updatedWebsite.rows[0], content, draft_content: content, business_name: content.identity.name, revision: updatedDraft.rows[0].revision, updated_at: updatedWebsite.rows[0].updated_at });
    }
    const existingTemplateContent = parseWebsiteTemplateContent(current.draft_content);
    const content = existingTemplateContent
      ? existingTemplateContent.template.schema.parse({
          ...existingTemplateContent.content,
          businessName: input.businessName,
          description: input.description,
          seo,
          ...("hero" in existingTemplateContent.content && existingTemplateContent.content.hero && typeof existingTemplateContent.content.hero === "object"
            ? { hero: { ...existingTemplateContent.content.hero, title: input.businessName, description: input.description } }
            : {}),
        })
      : WebsiteDraftContentSchema.parse({ slug: current.slug, businessName: input.businessName, description: input.description, seo });
    const updatedWebsite = await transaction.query<Pick<WebsiteDetailRow, "status" | "expires_at" | "updated_at">>(
      `UPDATE public.websites
       SET expires_at = $2::timestamptz, updated_at = clock_timestamp()
       WHERE id = $1
      RETURNING status, expires_at, updated_at,
        CASE WHEN status = 'suspended' THEN 'suspended'
          WHEN expires_at IS NOT NULL AND expires_at <= transaction_timestamp() THEN 'expired'
          ELSE 'active' END AS lifecycle_state`,
      [websiteId, allowExpirationChange ? input.expiresAt : current.expires_at],
    );
    const updatedDraft = await transaction.query<{ revision: string | number; updated_at: Date | string }>(
      `UPDATE public.website_drafts
       SET content = $3::jsonb, revision = revision + 1,
           updated_by_user_id = $4, updated_at = clock_timestamp()
       WHERE website_id = $1 AND revision = $2
       RETURNING revision, updated_at`,
      [websiteId, input.expectedRevision, JSON.stringify(content), actorId],
    );
    const website = updatedWebsite.rows[0];
    const draft = updatedDraft.rows[0];
    if (!website || !draft) throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were editing. Reload and try again.");
    await createEvent(transaction, websiteId, actorId, "website.settings.updated");
    return toWebsiteDetail({
      ...current,
      ...website,
      content,
      draft_content: content,
      business_name: content.businessName,
      revision: draft.revision,
      updated_at: website.updated_at,
    });
  }, getPool);
}

export async function updateWebsiteStatus(
  websiteId: string,
  status: "active" | "suspended",
  actorId: string,
  getPool: GetPool,
  reason?: string,
): Promise<WebsiteRecord> {
  if (status === "suspended" && (!reason?.trim() || reason.trim().length > 500)) {
    throw new ApiError(422, "WEBSITE_SUSPENSION_REASON_REQUIRED", "A suspension reason between 1 and 500 characters is required.");
  }
  return withTransaction(async (transaction) => {
    const currentResult = await transaction.query<WebsiteRow>(
      `SELECT id, slug, status, expires_at, created_at, updated_at,
         CASE WHEN status = 'suspended' THEN 'suspended'
           WHEN expires_at IS NOT NULL AND expires_at <= transaction_timestamp() THEN 'expired'
           ELSE 'active' END AS lifecycle_state
       FROM public.websites WHERE id = $1 FOR UPDATE`,
      [websiteId],
    );
    const current = currentResult.rows[0];
    if (!current) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");

    let updated = current;
    if (current.status !== status) {
      const result = await transaction.query<WebsiteRow>(
        `UPDATE public.websites SET status = $2, lifecycle_suspended = false, updated_at = clock_timestamp()
         WHERE id = $1 RETURNING id, slug, status, expires_at, created_at, updated_at,
           CASE WHEN status = 'suspended' THEN 'suspended'
             WHEN expires_at IS NOT NULL AND expires_at <= transaction_timestamp() THEN 'expired'
             ELSE 'active' END AS lifecycle_state`,
        [websiteId, status],
      );
      const website = result.rows[0];
      if (!website) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
      await transaction.query(
        `INSERT INTO public.activity_events (id,website_id,actor_user_id,action_type,target_type,target_id,metadata) VALUES($1,$2,$3,$4,'website',$2,$5::jsonb)`,
        [randomUUID(),websiteId,actorId,status === "suspended" ? "website.suspended" : "website.reactivated",JSON.stringify({ reason: reason?.trim() || null })],
      );
      updated = website;
    }
    const draftResult = await transaction.query<{ revision: number | string; content: unknown; catalog_template_id: string | null }>(
      "SELECT revision, content, catalog_template_id FROM public.website_drafts WHERE website_id = $1",
      [websiteId],
    );
    const draft = draftResult.rows[0];
    return toWebsiteRecord({
      ...updated,
      content: draft?.content ?? null,
      business_name: draft?.content && typeof draft.content === "object"
        ? (draft.content as { businessName?: string }).businessName ?? null
        : null,
      revision: draft?.revision ?? null,
      catalog_template_id: draft?.catalog_template_id ?? null,
    });
  }, getPool);
}
