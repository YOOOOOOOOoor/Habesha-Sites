import { randomUUID } from "node:crypto";
import { CafeWebsiteContentV3Schema, CafeWebsiteEditorAnyContentSchema, WebsiteContentAnySchema, PersonalBuiltInTemplateIdSchema, PersonalWebsiteContentV1Schema, SharedWebsiteContentV1Schema, GeneratedTemplateDesignConfigSchema, type WebsiteContentAny, type WebsitePublication, WebsitePublicationSchema, type PublishWebsiteInput } from "@habesha/contracts";
import type { ManagedDatabasePool } from "../database/pool.js";
import { withTransaction } from "../database/transaction.js";
import { ApiError } from "../errors/apiError.js";
import { inspectWebsiteImage } from "../media/imageValidation.js";
import { getPublishedProductCatalog } from "../products/productService.js";
import type { MediaStorage } from "../media/mediaStorage.js";
import { enforceCustomerLifecycle } from "../customers/customerLifecycleService.js";
import { customerCanWriteWebsite } from "../customers/customerAccessPolicy.js";
import { getWebsiteSubscriptionAccess } from "../entitlements/entitlementService.js";

type GetPool = () => Pick<ManagedDatabasePool, "connect">;
const MEDIA_URL_PATTERN = /^\/media\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/u;

function referencedMediaIds(value: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (current: unknown): void => {
    if (!current || typeof current !== "object") return;
    if (Array.isArray(current)) { current.forEach(visit); return; }
    for (const [key, child] of Object.entries(current)) {
      if (key === "imageUrl" && typeof child === "string") {
        const match = MEDIA_URL_PATTERN.exec(child);
        if (match) ids.add(match[1]!);
      } else visit(child);
    }
  };
  visit(value);
  return ids;
}

interface LockedWebsite {
  id: string;
  slug: string;
  published_version_id: string | null;
}

interface DraftRow {
  revision: string | number;
  template_key: string;
  template_revision: string;
  content: unknown;
  generated_design_config?: unknown | null;
  catalog_template_id?: string | null;
}

interface MediaRow { id: string; provider: string; storage_key: string; media_type: "image/jpeg" | "image/png" | "image/webp"; cloudinary_public_id: string | null }

export async function getWebsitePublication(websiteId: string, getPool: GetPool): Promise<WebsitePublication> {
  const client = await getPool().connect();
  let discard: Error | undefined;
  try {
    const result = await client.query(`
      SELECT site.id AS website_id, site.slug, site.published_version_id,
        version.version_number, version.published_at, version.content_snapshot AS published_content_snapshot, version.generated_design_config AS published_generated_design_config,
        version.catalog_template_id AS published_catalog_template_id, draft.revision, draft.catalog_template_id,
        approval.id AS approval_id, approval.status AS approval_status, approval.submitted_at AS approval_submitted_at, approval.rejection_reason AS approval_rejection_reason, approval.catalog_template_id AS approval_catalog_template_id,
        (version.id IS NULL OR draft.catalog_template_id IS DISTINCT FROM version.catalog_template_id OR CASE
          WHEN draft.content->>'templateVersion' = '3' AND version.content_snapshot->>'templateVersion' = '3' THEN
            (draft.content - 'productCatalog') IS DISTINCT FROM (version.content_snapshot - 'productCatalog')
            OR ((draft.content->'productCatalog') - 'categories' - 'products') IS DISTINCT FROM ((version.content_snapshot->'productCatalog') - 'categories' - 'products')
            OR draft.generated_design_config IS DISTINCT FROM version.generated_design_config
          ELSE draft.content IS DISTINCT FROM version.content_snapshot
        END) AS has_unpublished_changes
      FROM public.websites AS site
      LEFT JOIN public.website_versions AS version
        ON version.website_id = site.id AND version.id = site.published_version_id
      LEFT JOIN public.website_drafts AS draft ON draft.website_id = site.id
      LEFT JOIN LATERAL (SELECT id,status,submitted_at,rejection_reason,catalog_template_id FROM public.website_publication_approval_requests WHERE website_id=site.id ORDER BY submitted_at DESC LIMIT 1) approval ON true
      WHERE site.id = $1`, [websiteId]);
    const row = result.rows[0] as { website_id: string; slug: string; published_version_id: string | null; version_number: number | null; published_at: Date | string | null; published_content_snapshot: unknown | null; published_generated_design_config?: unknown | null; published_catalog_template_id?: string | null; catalog_template_id?: string | null; revision: number | string | null; has_unpublished_changes: boolean; approval_id?: string | null; approval_status?: "pending"|"approved"|"rejected"|null; approval_submitted_at?: Date|string|null; approval_rejection_reason?: string|null; approval_catalog_template_id?: string | null } | undefined;
    if (!row) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    if (row.revision === null) throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft to publish.");
    return WebsitePublicationSchema.parse({
      websiteId: row.website_id,
      slug: row.slug,
      publishedVersionId: row.published_version_id,
      versionNumber: row.version_number,
      publishedAt: row.published_at === null ? null : new Date(row.published_at).toISOString(),
      publishedContent: row.published_content_snapshot === null ? null : WebsiteContentAnySchema.parse(row.published_content_snapshot),
      catalogTemplateId: row.catalog_template_id ?? null,
      publishedCatalogTemplateId: row.published_catalog_template_id ?? null,
      publishedGeneratedDesignConfig: row.published_generated_design_config == null ? null : GeneratedTemplateDesignConfigSchema.parse(row.published_generated_design_config),
      draftRevision: Number(row.revision),
      hasUnpublishedChanges: row.has_unpublished_changes,
      approvalRequest: row.approval_id ? { id: row.approval_id, status: row.approval_status, submittedAt: new Date(row.approval_submitted_at!).toISOString(), rejectionReason: row.approval_rejection_reason, catalogTemplateId: row.approval_catalog_template_id ?? null } : null,
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    discard = error instanceof Error ? error : new Error("Website publication status lookup failed.", { cause: error });
    throw error;
  } finally { client.release(discard); }
}

export async function publishWebsite(
  websiteId: string,
  input: PublishWebsiteInput,
  actorId: string,
  getPool: GetPool,
  storage: MediaStorage,
): Promise<WebsitePublication | { approvalRequired: true; requestId: string; status: "pending" }> {
  return withTransaction(async (transaction) => {
    const approvalSetting = await transaction.query<{ setting_value: boolean }>("SELECT setting_value FROM public.platform_settings WHERE setting_key='publication_approval_required' FOR SHARE");
    const websiteResult = await transaction.query<LockedWebsite>(
      "SELECT id, slug, published_version_id FROM public.websites WHERE id = $1 FOR UPDATE",
      [websiteId],
    );
    const website = websiteResult.rows[0];
    if (!website) throw new ApiError(404, "WEBSITE_NOT_FOUND", "The requested website was not found.");
    const ownerMembership = await transaction.query<{user_id:string}>("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner' FOR SHARE",[websiteId]);
    if (!ownerMembership.rows[0]) throw new ApiError(409,"WEBSITE_OWNER_REQUIRED","The website owner could not be verified.");
    const lifecycle=await enforceCustomerLifecycle(ownerMembership.rows[0].user_id,transaction);
    const siteSubscription=await getWebsiteSubscriptionAccess(ownerMembership.rows[0].user_id,websiteId,transaction);
    if(lifecycle.accountActive===false || (!siteSubscription.active && !customerCanWriteWebsite(lifecycle,"publish")))
      throw new ApiError(403,"PUBLICATION_SUBSCRIPTION_REQUIRED","An active subscription or administrator-granted trial is required to publish this website.");

    const draftResult = await transaction.query<DraftRow>(
      "SELECT revision, template_key, template_revision, content, generated_design_config, catalog_template_id FROM public.website_drafts WHERE website_id = $1 FOR UPDATE",
      [websiteId],
    );
    const draft = draftResult.rows[0];
    if (!draft) throw new ApiError(409, "WEBSITE_DRAFT_MISSING", "This website has no editable draft to publish.");
    if (Number(draft.revision) !== input.expectedRevision) {
      throw new ApiError(409, "WEBSITE_REVISION_CONFLICT", "This website changed while you were preparing publication. Reload and try again.");
    }
    const shared = SharedWebsiteContentV1Schema.safeParse(draft.content);
    const personal = PersonalWebsiteContentV1Schema.safeParse(draft.content);
    const cafe = CafeWebsiteEditorAnyContentSchema.safeParse(draft.content);
    let publishedContent: WebsiteContentAny;
    if (shared.success && draft.template_key === "shared" && draft.template_revision === "1" && (draft.catalog_template_id === "restaurant-heritage" || draft.catalog_template_id === "restaurant-modern") && draft.generated_design_config == null) {
      publishedContent = shared.data;
    } else if (personal.success && draft.template_key === "personal" && draft.template_revision === "1" && PersonalBuiltInTemplateIdSchema.safeParse(draft.catalog_template_id).success && draft.generated_design_config == null) {
      publishedContent = personal.data;
    } else if (cafe.success && cafe.data.slug === website.slug && cafe.data.templateId === draft.template_key && cafe.data.templateVersion === draft.template_revision && draft.catalog_template_id !== "restaurant-heritage" && draft.catalog_template_id !== "restaurant-modern" && !PersonalBuiltInTemplateIdSchema.safeParse(draft.catalog_template_id).success) {
      publishedContent = cafe.data;
    } else throw new ApiError(422, "WEBSITE_CONTENT_INVALID", "The saved website content is not valid for its configured template.");

    if (cafe.success && cafe.data.templateVersion === "3") {
      const selectedIds=cafe.data.customerReviews.selectedReviewIds;
      const reviewItems=selectedIds.length ? await transaction.query<any>(`SELECT r.id,r.customer_name,r.rating,r.created_at,r.updated_at,r.photo_asset_id
        FROM public.website_customer_review_selections s JOIN public.customer_review_library r ON r.id=s.review_id AND r.owner_user_id=s.owner_user_id
        WHERE s.website_id=$1 AND s.review_id=ANY($2::uuid[]) ORDER BY s.display_order`,[websiteId,selectedIds]) : {rows:[]};
      if(reviewItems.rows.length!==selectedIds.length) throw new ApiError(422,"WEBSITE_REVIEWS_INVALID","One or more selected reviews are no longer available.");
      const snapshots=reviewItems.rows.map((r:any)=>({id:r.id,customerName:r.customer_name,rating:Number(r.rating),photoUrl:r.photo_asset_id?`/media/${r.photo_asset_id}`:null,createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()}));
      publishedContent = CafeWebsiteContentV3Schema.parse({
        ...cafe.data,
        productCatalog: await getPublishedProductCatalog(transaction, websiteId, cafe.data.productCatalog),
        customerReviews: { selectedReviewIds:selectedIds, items:snapshots },
      });
    }

    const mediaIds = [...referencedMediaIds(publishedContent)];
    if (mediaIds.length > 0) {
      const mediaResult = await transaction.query<MediaRow>(
        `SELECT id, provider, storage_key, media_type, cloudinary_public_id FROM public.media_assets asset
         WHERE asset.id = ANY($3::uuid[]) AND (asset.website_id=$1 OR (asset.owner_user_id=$2 AND EXISTS (
           SELECT 1 FROM public.website_customer_review_selections selection
           JOIN public.customer_review_library review ON review.id=selection.review_id AND review.owner_user_id=selection.owner_user_id
           WHERE selection.website_id=$1 AND review.photo_asset_id=asset.id
         ))) ORDER BY id`,
        [websiteId, ownerMembership.rows[0].user_id, mediaIds],
      );
      if (mediaResult.rows.length !== mediaIds.length) {
        throw new ApiError(422, "WEBSITE_MEDIA_INVALID", "One or more selected images are unavailable for this website.");
      }
      for (const media of mediaResult.rows) {
        try {
          // A Cloudinary image was checked byte by byte and its upload verified before its record was saved.
          if (media.provider === "cloudinary" && media.cloudinary_public_id) continue;
          if (media.provider !== "local") throw new Error("Unsupported media provider.");
          const inspected = inspectWebsiteImage(await storage.read(media.storage_key));
          if (inspected.mediaType !== media.media_type) throw new Error("Stored media metadata did not match its bytes.");
        } catch {
          throw new ApiError(422, "WEBSITE_MEDIA_INVALID", "One or more selected images are unavailable for this website.");
        }
      }
    }

    const pendingRequest = await transaction.query<{ id: string }>("SELECT id FROM public.website_publication_approval_requests WHERE website_id=$1 AND status='pending' FOR UPDATE", [websiteId]);
    if (pendingRequest.rows[0] && approvalSetting.rows[0]?.setting_value !== true) throw new ApiError(409, "PUBLICATION_APPROVAL_ALREADY_PENDING", "A publication for this website is already awaiting review.");
    if (approvalSetting.rows[0]?.setting_value === true) {
      const ownerCheck = await transaction.query<{ user_id: string }>("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner' FOR SHARE", [websiteId]);
      if (!ownerCheck.rows[0] || ownerCheck.rows[0].user_id !== actorId) throw new ApiError(403, "WEBSITE_OWNER_REQUIRED", "Only the website owner can submit a publication for approval.");
      if (pendingRequest.rows[0]) throw new ApiError(409, "PUBLICATION_APPROVAL_ALREADY_PENDING", "A publication for this website is already awaiting review.");
      const requestId = randomUUID();
      await transaction.query(
        `INSERT INTO public.website_publication_approval_requests(id,website_id,submitted_by_user_id,draft_revision,base_published_version_id,template_key,template_revision,content_snapshot,generated_design_config,catalog_template_id)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)`,
        [requestId,websiteId,actorId,Number(draft.revision),website.published_version_id,draft.template_key,draft.template_revision,JSON.stringify(publishedContent),draft.generated_design_config == null ? null : JSON.stringify(GeneratedTemplateDesignConfigSchema.parse(draft.generated_design_config)),draft.catalog_template_id ?? null],
      );
      await transaction.query("INSERT INTO public.website_publication_approval_audit_events(request_id,actor_user_id,action) VALUES($1,$2,'submitted')", [requestId,actorId]);
      await transaction.query("INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id) VALUES($1,$2,$3,'publication.approval.submitted','publication_approval_request',$4)", [randomUUID(),websiteId,actorId,requestId]);
      return { approvalRequired: true as const, requestId, status: "pending" as const };
    }

    const versionNumberResult = await transaction.query<{ version_number: number }>(
      "SELECT COALESCE(MAX(version_number), 0) + 1 AS version_number FROM public.website_versions WHERE website_id = $1",
      [websiteId],
    );
    const versionNumber = Number(versionNumberResult.rows[0]?.version_number);
    if (!Number.isSafeInteger(versionNumber) || versionNumber < 1) throw new Error("Could not allocate a website version number.");
    const versionId = randomUUID();
    const inserted = await transaction.query<{ id: string; version_number: number; published_at: Date | string }>(
      `INSERT INTO public.website_versions
         (id, website_id, version_number, template_key, template_revision, content_snapshot, published_by_user_id, source_version_id, generated_design_config, catalog_template_id)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9::jsonb, $10)
       RETURNING id, version_number, published_at`,
      [versionId, websiteId, versionNumber, draft.template_key, draft.template_revision, JSON.stringify(publishedContent), actorId, website.published_version_id, draft.generated_design_config == null ? null : JSON.stringify(GeneratedTemplateDesignConfigSchema.parse(draft.generated_design_config)), draft.catalog_template_id ?? null],
    );
    const version = inserted.rows[0];
    if (!version) throw new Error("Website version insert did not return the published version.");
    await transaction.query(
      "UPDATE public.websites SET published_version_id = $2, updated_at = clock_timestamp() WHERE id = $1",
      [websiteId, version.id],
    );
    await transaction.query(
      `INSERT INTO public.activity_events (id, website_id, actor_user_id, action_type, target_type, target_id)
       VALUES ($1, $2, $3, 'website.published', 'website_version', $4)`,
      [randomUUID(), websiteId, actorId, version.id],
    );
    const owner = await transaction.query<{user_id:string}>("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner'",[websiteId]);
    if (owner.rows[0]) await transaction.query(`INSERT INTO public.customer_notifications(user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
      VALUES($1,'website_published','Website published','Your latest website version is now live.',$2,'website.published',$3)
      ON CONFLICT(user_id,source_event_type,source_event_id) WHERE source_event_id IS NOT NULL DO NOTHING`,[owner.rows[0].user_id,`/customer/websites/${websiteId}/settings`,version.id]);
    return WebsitePublicationSchema.parse({
      websiteId,
      slug: website.slug,
      publishedVersionId: version.id,
      versionNumber: version.version_number,
      publishedAt: new Date(version.published_at).toISOString(),
      publishedContent,
      catalogTemplateId: draft.catalog_template_id ?? null,
      publishedCatalogTemplateId: draft.catalog_template_id ?? null,
      publishedGeneratedDesignConfig: draft.generated_design_config == null ? null : GeneratedTemplateDesignConfigSchema.parse(draft.generated_design_config),
      draftRevision: Number(draft.revision),
      hasUnpublishedChanges: false,
    });
  }, getPool);
}

export async function listPublicationApprovalRequests(filters: { status?: string; limit: number; offset: number }, getPool: GetPool) {
  const client = await getPool().connect();
  try {
    const values = [filters.status ?? null, filters.limit, filters.offset];
    const result = await client.query<Record<string, unknown>>(
      `SELECT request.id,request.website_id,site.slug,COALESCE(request.content_snapshot->>'businessName',request.content_snapshot->'identity'->>'name') AS business_name,
        owner.user_id AS owner_id,users.display_name AS owner_name,users.email AS owner_email,request.submitted_at,request.draft_revision,
        request.base_published_version_id,request.template_key,request.template_revision,request.content_snapshot,request.generated_design_config,request.catalog_template_id,request.status,request.rejection_reason
       FROM public.website_publication_approval_requests request
       JOIN public.websites site ON site.id=request.website_id
       JOIN public.website_memberships owner ON owner.website_id=site.id AND owner.role='owner'
       JOIN public.users users ON users.id=owner.user_id
       LEFT JOIN public.website_drafts draft ON draft.website_id=site.id
       WHERE ($1::text IS NULL OR request.status=$1)
       ORDER BY request.submitted_at DESC,request.id DESC LIMIT $2 OFFSET $3`, values);
    const total = await client.query<{ total: string }>("SELECT count(*)::text AS total FROM public.website_publication_approval_requests WHERE ($1::text IS NULL OR status=$1)", [values[0]]);
    return { requests: result.rows.map((row) => ({ id:String(row.id),websiteId:String(row.website_id),slug:String(row.slug),businessName:String(row.business_name),ownerId:String(row.owner_id),ownerName:String(row.owner_name),ownerEmail:String(row.owner_email),submittedAt:new Date(row.submitted_at as Date|string).toISOString(),draftRevision:Number(row.draft_revision),basePublishedVersionId:row.base_published_version_id===null?null:String(row.base_published_version_id),templateKey:String(row.template_key),templateRevision:String(row.template_revision),contentSnapshot:WebsiteContentAnySchema.parse(row.content_snapshot),catalogTemplateId:row.catalog_template_id==null?null:String(row.catalog_template_id),generatedDesignConfig:row.generated_design_config==null?null:GeneratedTemplateDesignConfigSchema.parse(row.generated_design_config),status:row.status,rejectionReason:row.rejection_reason===null?null:String(row.rejection_reason) })),total:Number(total.rows[0]?.total??0),limit:filters.limit,offset:filters.offset };
  } finally { client.release(); }
}

export async function reviewPublicationApproval(requestId: string, adminId: string, decision: "approve"|"reject", reason: string|undefined, getPool: GetPool) {
  if (decision === "reject" && !reason?.trim()) throw new ApiError(422,"PUBLICATION_REJECTION_REASON_REQUIRED","A rejection reason is required.");
  return withTransaction(async (tx) => {
    const reference = await tx.query<{ website_id:string }>("SELECT website_id FROM public.website_publication_approval_requests WHERE id=$1",[requestId]);
    if (!reference.rows[0]) throw new ApiError(404,"PUBLICATION_APPROVAL_NOT_FOUND","The publication request was not found.");
    const siteResult=await tx.query<{slug:string;published_version_id:string|null}>("SELECT slug,published_version_id FROM public.websites WHERE id=$1 FOR UPDATE",[reference.rows[0].website_id]);
    const site=siteResult.rows[0];
    if (!site) throw new ApiError(404,"WEBSITE_NOT_FOUND","The website was not found.");
    if(decision==="approve"){
      const owner=await tx.query<{user_id:string}>("SELECT user_id FROM public.website_memberships WHERE website_id=$1 AND role='owner' FOR SHARE",[reference.rows[0].website_id]);
      if(!owner.rows[0])throw new ApiError(409,"WEBSITE_OWNER_REQUIRED","The website owner could not be verified.");
      const lifecycle=await enforceCustomerLifecycle(owner.rows[0].user_id,tx);
      const siteSubscription=await getWebsiteSubscriptionAccess(owner.rows[0].user_id,reference.rows[0].website_id,tx);
      if(lifecycle.accountActive===false || (!siteSubscription.active && !customerCanWriteWebsite(lifecycle,"publish")))
        throw new ApiError(403,"PUBLICATION_SUBSCRIPTION_REQUIRED","An active subscription or administrator-granted trial is required to approve publication.");
    }
    const result = await tx.query<Record<string, unknown>>("SELECT * FROM public.website_publication_approval_requests WHERE id=$1 AND website_id=$2 FOR UPDATE",[requestId,reference.rows[0].website_id]);
    const request=result.rows[0];
    if (!request) throw new ApiError(404,"PUBLICATION_APPROVAL_NOT_FOUND","The publication request was not found.");
    if (request.status !== "pending") throw new ApiError(409,"PUBLICATION_APPROVAL_ALREADY_REVIEWED","This publication request has already been reviewed.");
    if (decision === "approve" && site.published_version_id !== request.base_published_version_id) throw new ApiError(409,"PUBLICATION_APPROVAL_STALE","The live website changed after this version was submitted. This request cannot be approved.");
    if (decision === "reject") {
      await tx.query("UPDATE public.website_publication_approval_requests SET status='rejected',reviewed_by_user_id=$2,reviewed_at=clock_timestamp(),rejection_reason=$3 WHERE id=$1",[requestId,adminId,reason!.trim()]);
      await tx.query("INSERT INTO public.website_publication_approval_audit_events(request_id,actor_user_id,action,reason) VALUES($1,$2,'rejected',$3)",[requestId,adminId,reason!.trim()]);
      await tx.query("INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id) VALUES($1,$2,$3,'publication.approval.rejected','publication_approval_request',$4)",[randomUUID(),request.website_id,adminId,requestId]);
      await tx.query(`INSERT INTO public.customer_notifications(user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
        SELECT user_id,'publication_rejected','Publication needs changes','Your publication request was not approved. Review the website and submit it again.',$2,'publication.rejected',$3
        FROM public.website_memberships WHERE website_id=$1 AND role='owner'
        ON CONFLICT(user_id,source_event_type,source_event_id) WHERE source_event_id IS NOT NULL DO NOTHING`,[request.website_id,`/customer/websites/${request.website_id}/settings`,requestId]);
      return { id:requestId,status:"rejected" as const,rejectionReason:reason!.trim(),publishedVersionId:null };
    }
    const sharedSnapshot=SharedWebsiteContentV1Schema.safeParse(request.content_snapshot);
    const personalSnapshot=PersonalWebsiteContentV1Schema.safeParse(request.content_snapshot);
    const snapshot=WebsiteContentAnySchema.parse(request.content_snapshot);
    const snapshotMatches=sharedSnapshot.success
      ? request.template_key==="shared"&&request.template_revision==="1"&&(request.catalog_template_id==="restaurant-heritage"||request.catalog_template_id==="restaurant-modern")
      : personalSnapshot.success
        ? request.template_key==="personal"&&request.template_revision==="1"&&PersonalBuiltInTemplateIdSchema.safeParse(request.catalog_template_id).success
        : "slug" in snapshot&&snapshot.slug===site.slug&&"templateId" in snapshot&&snapshot.templateId===request.template_key&&"templateVersion" in snapshot&&request.template_revision===snapshot.templateVersion&&request.catalog_template_id !== "restaurant-heritage"&&request.catalog_template_id !== "restaurant-modern"&&!PersonalBuiltInTemplateIdSchema.safeParse(request.catalog_template_id).success;
    if (!snapshotMatches) throw new ApiError(409,"PUBLICATION_SNAPSHOT_INVALID","The submitted immutable website version could not be validated.");
    const numberResult=await tx.query<{version_number:number}>("SELECT COALESCE(MAX(version_number),0)+1 AS version_number FROM public.website_versions WHERE website_id=$1",[request.website_id]);
    const versionNumber=Number(numberResult.rows[0]?.version_number); const versionId=randomUUID();
    const generatedDesignConfig=request.generated_design_config==null?null:GeneratedTemplateDesignConfigSchema.parse(request.generated_design_config);
    await tx.query(`INSERT INTO public.website_versions(id,website_id,version_number,template_key,template_revision,content_snapshot,published_by_user_id,source_version_id,generated_design_config,catalog_template_id) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10)`,[versionId,request.website_id,versionNumber,request.template_key,request.template_revision,JSON.stringify(snapshot),adminId,request.base_published_version_id,generatedDesignConfig?JSON.stringify(generatedDesignConfig):null,request.catalog_template_id ?? null]);
    const updated=await tx.query("UPDATE public.websites SET published_version_id=$2,updated_at=clock_timestamp() WHERE id=$1 AND published_version_id IS NOT DISTINCT FROM $3 RETURNING id",[request.website_id,versionId,request.base_published_version_id]);
    if (!updated.rows[0]) throw new ApiError(409,"PUBLICATION_APPROVAL_STALE","The live website changed while this request was being reviewed.");
    await tx.query("UPDATE public.website_publication_approval_requests SET status='approved',reviewed_by_user_id=$2,reviewed_at=clock_timestamp(),published_version_id=$3 WHERE id=$1",[requestId,adminId,versionId]);
    await tx.query("INSERT INTO public.website_publication_approval_audit_events(request_id,actor_user_id,action,reason) VALUES($1,$2,'approved',$3)",[requestId,adminId,reason?.trim()||null]);
    await tx.query("INSERT INTO public.activity_events(id,website_id,actor_user_id,action_type,target_type,target_id) VALUES($1,$2,$3,'publication.approval.approved','website_version',$4)",[randomUUID(),request.website_id,adminId,versionId]);
    await tx.query(`INSERT INTO public.customer_notifications(user_id,notification_type,title,message,target_path,source_event_type,source_event_id)
      SELECT user_id,'publication_approved','Publication approved','Your website publication was approved and is now live.',$2,'publication.approved',$3
      FROM public.website_memberships WHERE website_id=$1 AND role='owner'
      ON CONFLICT(user_id,source_event_type,source_event_id) WHERE source_event_id IS NOT NULL DO NOTHING`,[request.website_id,`/customer/websites/${request.website_id}/settings`,requestId]);
    return { id:requestId,status:"approved" as const,rejectionReason:null,publishedVersionId:versionId };
  },getPool);
}
