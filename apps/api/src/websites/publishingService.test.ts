import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import { CafeWebsiteEditorContentSchema, createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2, type CafeWebsiteContent } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import type { MediaStorage } from "../media/mediaStorage.js";
import { getWebsitePublication, publishWebsite } from "./publishingService.js";

const websiteId = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d";
const actorId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const versionId = "f389cc64-fab3-4fb2-9774-cd34e3cb9554";
const publishedAt = new Date("2026-11-08T08:00:00.000Z");

const content: CafeWebsiteContent = CafeWebsiteEditorContentSchema.parse({
  templateId: "cafe", templateVersion: "1", slug: "luna-cafe", businessName: "Luna Cafe",
  description: "Coffee and injera.", seo: { title: "Luna Cafe", description: "Coffee and injera." },
  hero: { title: "Luna Cafe", description: "Coffee and injera." },
  menu: { title: "Menu", categories: [{ id: "drinks", name: "Drinks", items: [] }] },
  about: { title: "About", story: "A neighborhood cafe." },
  gallery: { title: "Gallery", images: [{ id: "front", imageUrl: "https://example.test/cafe.jpg", alt: "Cafe front" }] },
  contact: { phone: "+251911000000" },
  presentation: { visibleSections: { hero: true, menu: true, about: true, gallery: true, contact: true }, theme: "forest-cream" },
});

function fakeDatabase(options: { content?: unknown; reviewItems?: unknown[]; expectedSnapshot?: unknown; existingWebsite?: boolean; unassigned?: boolean; publishedVersionId?: string | null; previousVersionCount?: number; approvalRequired?: boolean; lifecycle?: {acquisition_type:string;subscription_state:string;trial_state:string}; websiteSubscription?: {status:string;in_period:boolean} } = {}) {
  const events: string[] = [];
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const state = { publishedVersionId: options.publishedVersionId ?? null, content: options.content ?? content, revision: 7, versionCount: options.previousVersionCount ?? 0, versionInserted: false, activity: false };
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql, values });
      events.push(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.platform_settings")) return { rows: [{ setting_value: options.approvalRequired ?? false }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.website_memberships WHERE website_id")) return options.unassigned ? { rows: [], rowCount: 0 } as unknown as QueryResult<Row> : { rows: [{ user_id: actorId }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT subscription.status,period.ends_at")) {
        assert.deepEqual(values, [actorId, websiteId], "website subscription access is scoped to this owner and website");
        const rows = options.websiteSubscription ? [{ ...options.websiteSubscription, ends_at: null }] : [];
        return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
      }
      if (sql.includes("FROM public.customer_lifecycles")) { const trial=options.lifecycle?.trial_state==="active"; const started=trial?new Date(Date.now()-60_000):null; return { rows: [{ acquisition_type: options.lifecycle?.acquisition_type ?? "self_service", subscription_state: options.lifecycle?.subscription_state ?? "active", trial_state: options.lifecycle?.trial_state ?? "none", trial_started_at: started, trial_expires_at: started?new Date(started.getTime()+24*60*60*1000):null }], rowCount: 1 } as unknown as QueryResult<Row>; }
      if (sql.includes("FROM public.website_publication_approval_requests WHERE website_id=$1 AND status='pending' FOR UPDATE")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.website_customer_review_selections")) return { rows: options.reviewItems ?? [], rowCount: (options.reviewItems ?? []).length } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.website_publication_approval_requests")) { assert.deepEqual(JSON.parse(String(values?.[7])), content); return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
      if (sql.startsWith("INSERT INTO public.website_publication_approval_audit_events")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.websites WHERE id = $1 FOR UPDATE")) {
        return options.existingWebsite === false ? { rows: [], rowCount: 0 } as unknown as QueryResult<Row>
          : { rows: [{ id: websiteId, slug: "luna-cafe", published_version_id: state.publishedVersionId }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("FROM public.website_drafts WHERE website_id = $1 FOR UPDATE")) {
        return options.content === null ? { rows: [], rowCount: 0 } as unknown as QueryResult<Row>
          : { rows: [{ revision: state.revision, template_key: (state.content as {templateId?:string})?.templateId ?? "cafe", template_revision: (state.content as {templateVersion?:string})?.templateVersion ?? "1", content: state.content }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("FROM public.media_assets")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.website_product_categories")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.website_products")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.customer_notifications")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.includes("COALESCE(MAX(version_number)")) return { rows: [{ version_number: ++state.versionCount }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.website_versions")) {
        state.versionInserted = true;
        assert.deepEqual(JSON.parse(String(values?.[5])), options.expectedSnapshot ?? content);
        return { rows: [{ id: versionId, version_number: state.versionCount, published_at: publishedAt }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.websites SET published_version_id")) {
        state.publishedVersionId = String(values?.[1]);
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("INSERT INTO public.activity_events")) {
        state.activity = true;
        assert.equal(values?.[2], actorId);
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("has_unpublished_changes")) return { rows: [{ website_id: websiteId, slug: "luna-cafe", published_version_id: state.publishedVersionId, version_number: state.versionInserted ? 1 : null, published_at: state.versionInserted ? publishedAt : null, published_content_snapshot: state.publishedVersionId ? content : null, revision: state.revision, has_unpublished_changes: !state.publishedVersionId }], rowCount: 1 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected test SQL: ${sql}`);
    },
    release(error?: Error | boolean) { events.push(error ? "RELEASE_ERROR" : "RELEASE"); },
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { pool, state, calls, events };
}

const unusedStorage: MediaStorage = {
  async write() {}, async remove() {}, async read() { throw new Error("No media should be read in this fixture."); },
};

test("publishing creates an immutable snapshot, advances the live pointer, and records the admin actor atomically", async () => {
  const fake = fakeDatabase();
  const publication = await publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => fake.pool, unusedStorage);
  assert.deepEqual(fake.events.filter((event) => ["BEGIN", "COMMIT", "ROLLBACK"].includes(event)), ["BEGIN", "COMMIT"]);
  assert.equal(publication.publishedVersionId, versionId);
  assert.equal(publication.versionNumber, 1);
  assert.equal(publication.draftRevision, 7);
  assert.equal(publication.hasUnpublishedChanges, false);
  assert.deepEqual(publication.publishedContent, content);
  assert.equal(fake.state.publishedVersionId, versionId);
  assert.equal(fake.state.versionInserted, true);
  assert.equal(fake.state.activity, true);
  assert.equal(fake.calls.some(({ sql }) => /UPDATE public\.website_drafts|INSERT INTO public\.website_drafts/u.test(sql)), false);
  assert.equal(fake.calls.some(({ sql }) => /UPDATE public\.website_versions|DELETE FROM public\.website_versions/u.test(sql)), false);
});

test("publishing resolves selected account reviews into the immutable public snapshot",async()=>{
 const reviewId="ca54c4e5-344a-4e6c-90d3-53e07c5d2901";const created=upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({slug:"luna-cafe",businessName:"Luna Cafe",description:"Coffee and injera."})));created.customerReviews.selectedReviewIds=[reviewId];
 const reviewRow={id:reviewId,customer_name:"Mekdes",rating:5,photo_asset_id:null,created_at:publishedAt,updated_at:publishedAt};const snapshot=JSON.parse(JSON.stringify({...created,productCatalog:{...created.productCatalog,categories:[],products:[]},customerReviews:{selectedReviewIds:[reviewId],items:[{id:reviewId,customerName:"Mekdes",rating:5,photoUrl:null,createdAt:publishedAt.toISOString(),updatedAt:publishedAt.toISOString()}]}}));
 const fake=fakeDatabase({content:created,reviewItems:[reviewRow],expectedSnapshot:snapshot});const result=await publishWebsite(websiteId,{expectedRevision:7},actorId,()=>fake.pool,unusedStorage);assert.deepEqual(JSON.parse(JSON.stringify(result.publishedContent)),snapshot);assert.ok(fake.calls.some(({sql})=>sql.includes("FROM public.website_customer_review_selections")));
});

test("all three customer subscription plans can publish directly when approval is not required", async () => {
  // Publication is available to every paid plan; the service deliberately uses
  // lifecycle eligibility rather than a plan feature entitlement.
  for (const [planKey, displayName] of [["free", "Essential"], ["basic", "Professional"], ["premium", "Business Plus"]] as const) {
    const fake = fakeDatabase();
    const publication = await publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => fake.pool, unusedStorage);
    assert.equal(publication.publishedVersionId, versionId, `${displayName} (${planKey}) should publish directly`);
    assert.equal(fake.state.versionInserted, true, `${displayName} should create a live version`);
    assert.equal(fake.calls.some(({ sql }) => /customer_plan_assignments|customer_plans|customer_plan_entitlements/u.test(sql)), false,
      "publishing must not be gated by subscription plan entitlements");
  }
});

test("unpaid self-service customers cannot publish through the service API",async()=>{
  const fake=fakeDatabase({lifecycle:{acquisition_type:"self_service",subscription_state:"awaiting_payment",trial_state:"none"}});
  await assert.rejects(publishWebsite(websiteId,{expectedRevision:7},actorId,()=>fake.pool,unusedStorage),(error:unknown)=>error instanceof ApiError&&error.code==="PUBLICATION_SUBSCRIPTION_REQUIRED");
  assert.equal(fake.state.versionInserted,false);
});

test("an active website subscription publishes that website without an active account subscription",async()=>{
  const fake=fakeDatabase({lifecycle:{acquisition_type:"self_service",subscription_state:"awaiting_payment",trial_state:"none"},websiteSubscription:{status:"active",in_period:true}});
  const result=await publishWebsite(websiteId,{expectedRevision:7},actorId,()=>fake.pool,unusedStorage);
  assert.equal(result.publishedVersionId,versionId);
});

test("an ended or grace website subscription does not unlock publication",async()=>{
  for(const websiteSubscription of [{status:"active",in_period:false},{status:"grace",in_period:true}]){
    const fake=fakeDatabase({lifecycle:{acquisition_type:"self_service",subscription_state:"awaiting_payment",trial_state:"none"},websiteSubscription});
    await assert.rejects(publishWebsite(websiteId,{expectedRevision:7},actorId,()=>fake.pool,unusedStorage),(error:unknown)=>error instanceof ApiError&&error.code==="PUBLICATION_SUBSCRIPTION_REQUIRED");
    assert.equal(fake.state.versionInserted,false);
  }
});

test("paid subscription grace blocks publication even when a trial or editing override is present",async()=>{
  const fake=fakeDatabase({lifecycle:{acquisition_type:"admin_created",subscription_state:"grace",trial_state:"active"}});
  await assert.rejects(publishWebsite(websiteId,{expectedRevision:7},actorId,()=>fake.pool,unusedStorage),(error:unknown)=>error instanceof ApiError&&error.code==="PUBLICATION_SUBSCRIPTION_REQUIRED");
  assert.equal(fake.state.versionInserted,false);
  assert.equal(fake.calls.some(({sql})=>sql.startsWith("INSERT INTO public.website_versions")),false);
});

test("unassigned websites cannot be published", async () => {
  const fake = fakeDatabase({ unassigned: true });
  await assert.rejects(publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => fake.pool, unusedStorage), (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_OWNER_REQUIRED");
  assert.equal(fake.state.versionInserted, false);
  assert.equal(fake.state.publishedVersionId, null);
  assert.equal(fake.calls.some(({ sql }) => sql.startsWith("INSERT INTO public.website_publication_approval_requests")), false);
  assert.ok(fake.events.includes("ROLLBACK"));
});

test("administrator-created customers may publish during an active trial without gaining a paid assignment",async()=>{
  const fake=fakeDatabase({lifecycle:{acquisition_type:"admin_created",subscription_state:"awaiting_payment",trial_state:"active"}});
  const result=await publishWebsite(websiteId,{expectedRevision:7},actorId,()=>fake.pool,unusedStorage);
  assert.equal(result.publishedVersionId,versionId);
  assert.ok(fake.calls.some(call=>call.sql.startsWith("SELECT acquisition_type,subscription_state,subscription.plan_key AS subscription_plan_key,subscription_started_at")));
  assert.equal(fake.calls.some(call=>call.sql.includes("UPDATE public.customer_plan_assignments")),false);
});

test("publishing rejects stale revisions before creating a version", async () => {
  const fake = fakeDatabase();
  await assert.rejects(publishWebsite(websiteId, { expectedRevision: 6 }, actorId, () => fake.pool, unusedStorage), (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_REVISION_CONFLICT");
  assert.equal(fake.state.versionInserted, false);
  assert.equal(fake.state.publishedVersionId, null);
  assert.ok(fake.events.includes("ROLLBACK"));
});

test("publishing rejects invalid saved content and keeps the current version", async () => {
  const fake = fakeDatabase({ content: { ...content, unknown: true }, publishedVersionId: versionId });
  await assert.rejects(publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => fake.pool, unusedStorage), (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_CONTENT_INVALID");
  assert.equal(fake.state.versionInserted, false);
  assert.equal(fake.state.publishedVersionId, versionId);
});

test("republishing creates a new version linked to the previous live version", async () => {
  const previousVersionId = "e0aa0868-ad53-4ced-9eac-e63c93f13228";
  const fake = fakeDatabase({ publishedVersionId: previousVersionId, previousVersionCount: 3 });
  const publication = await publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => fake.pool, unusedStorage);
  const insert = fake.calls.find(({ sql }) => sql.startsWith("INSERT INTO public.website_versions"));
  assert.equal(publication.versionNumber, 4);
  assert.equal(insert?.values?.[7], previousVersionId);
  assert.equal(fake.state.publishedVersionId, versionId);
});

test("a draft referencing an asset not owned by the website cannot be published", async () => {
  const assetId = "682da83c-95d8-421d-9e9a-d148fab72efc";
  const draftWithForeignMedia = CafeWebsiteEditorContentSchema.parse({
    ...content,
    hero: { ...content.hero, imageUrl: `/media/${assetId}`, imageAlt: "Cafe interior" },
  });
  const fake = fakeDatabase({ content: draftWithForeignMedia, publishedVersionId: versionId });
  await assert.rejects(publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => fake.pool, unusedStorage), (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_MEDIA_INVALID");
  assert.equal(fake.state.versionInserted, false);
  assert.equal(fake.state.publishedVersionId, versionId);
});

test("publication setting queues first publication and updates without changing the live version", async () => {
  const initial = fakeDatabase({ approvalRequired: true });
  const first = await publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => initial.pool, unusedStorage);
  assert.equal("approvalRequired" in first && first.status === "pending", true);
  assert.equal(initial.state.versionInserted, false);
  assert.equal(initial.state.publishedVersionId, null);
  assert.ok(initial.events.includes("COMMIT"));
  const update = fakeDatabase({ approvalRequired: true, publishedVersionId: versionId, previousVersionCount: 1 });
  const queuedUpdate = await publishWebsite(websiteId, { expectedRevision: 7 }, actorId, () => update.pool, unusedStorage);
  assert.equal("approvalRequired" in queuedUpdate && queuedUpdate.status === "pending", true);
  assert.equal(update.state.versionInserted, false);
  assert.equal(update.state.publishedVersionId, versionId);
});

test("publication status reports the current version and saved-draft comparison", async () => {
  const fake = fakeDatabase({ publishedVersionId: versionId });
  const result = await getWebsitePublication(websiteId, () => fake.pool);
  assert.equal(result.publishedVersionId, versionId);
  assert.equal(result.versionNumber, null); // Fake query has no inserted history metadata.
  assert.equal(result.hasUnpublishedChanges, false);
  assert.deepEqual(result.publishedContent, content);
  assert.ok(fake.calls[0]?.sql.includes("draft.content IS DISTINCT FROM version.content_snapshot"));
});

test("publication status has no published snapshot before the first publish", async () => {
  const result = await getWebsitePublication(websiteId, () => fakeDatabase().pool);
  assert.equal(result.publishedVersionId, null);
  assert.equal(result.publishedContent, null);
  assert.equal(result.hasUnpublishedChanges, true);
});
