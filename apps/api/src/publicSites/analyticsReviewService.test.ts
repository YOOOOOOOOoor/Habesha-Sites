import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { getAnalytics, listOwnerReviews, listPublicRatingSummaries, listPublicReviews, moderateReview, submitReview } from "./analyticsReviewService.js";

const websiteId = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d";
const ownerId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const reviewId = "f389cc64-fab3-4fb2-9774-cd34e3cb9554";

function fixture(options: { enabled?: boolean; owner?: boolean; ownerAccountActive?:boolean; lifecycleActive?: boolean; productIds?: string[]; menuItems?: Array<{ categoryId: string; itemId: string; name: string }>; publicRows?: Record<string, unknown>[]; ownerRows?: Record<string, unknown>[]; ratingRows?: Record<string, unknown>[] } = {}) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const generalRow = { id: reviewId, product_id: null, rating: 5, display_name: "Visitor", body: "A wonderful experience.", status: "approved", visible: true, created_at: new Date("2026-11-12T00:00:00Z"), moderated_at: new Date("2026-11-12T01:00:00Z") };
  const publicRows = options.publicRows ?? [generalRow];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      calls.push({ sql: sql.trim(), values });
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("INSERT INTO public.engagement_operation_limits")) rows = [{ attempt_count: 1 }];
      else if (sql.includes("SELECT site.id,owner.user_id owner_id")) rows = options.ownerAccountActive===false?[]:[{ id: websiteId, owner_id: ownerId }];
      else if (sql.startsWith("SELECT member.role,owner.user_id AS owner_id")) rows = options.ownerAccountActive===false?[]:[{role:"owner",owner_id:ownerId}];
      else if (sql.startsWith("SELECT chosen.plan_key")) {
        // Entitlements resolve per website: only this website and its owner match.
        rows = values?.[0] === websiteId && values?.[1] === ownerId ? [{ plan_key: "premium", display_name: "Premium", customer_id: ownerId, feature_snapshot: Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map((feature) => [feature.key, feature.key === "customer_reviews" ? options.enabled ?? true : feature.valueType === "boolean" ? false : null])) }] : [];
      } else if (sql.includes("FROM public.customer_plan_entitlement_overrides")) rows = [];
      else if (sql.includes("WITH published_menu AS")) rows = options.ratingRows ?? [];
      else if (sql.startsWith("SELECT id FROM public.website_products WHERE website_id=$1 AND id=$2")) rows = (options.productIds ?? []).includes(String(values?.[1])) ? [{ id: String(values?.[1]) }] : [];
      else if (sql.startsWith("SELECT menu_item->>'name' AS name")) rows = (options.menuItems ?? []).filter((item) => item.categoryId === values?.[1] && item.itemId === values?.[2]).map((item) => ({ name: item.name }));
      else if (sql.startsWith("INSERT INTO public.website_reviews")) rows = [{ id: reviewId }];
      else if (sql.includes("FROM public.website_reviews review JOIN public.website_memberships")) rows = options.ownerAccountActive===false?[]:options.ownerRows ?? [generalRow];
      else if (sql.startsWith("SELECT id,rating,display_name,body,status,visible,created_at,moderated_at FROM public.website_reviews")) {
        const scoped = publicRows.filter((row) => row.status === "approved" && row.visible === true && (sql.includes("product_id=$2") ? row.product_id === values?.[1] : sql.includes("menu_category_id=$2") ? row.menu_category_id === values?.[1] && row.menu_item_id === values?.[2] : row.product_id == null && row.menu_item_id == null));
        rows = scoped;
      }
      else if (sql.includes("count(*)::int total")) {
        const scoped = publicRows.filter((row) => row.status === "approved" && row.visible === true && (sql.includes("product_id=$2") ? row.product_id === values?.[1] : sql.includes("menu_category_id=$2") ? row.menu_category_id === values?.[1] && row.menu_item_id === values?.[2] : row.product_id == null && row.menu_item_id == null));
        rows = [{ total: scoped.length }];
      }
      else if (sql.includes("avg(rating)")) {
        const scoped = publicRows.filter((row) => row.status === "approved" && row.visible === true && (sql.includes("product_id=$2") ? row.product_id === values?.[1] : sql.includes("menu_category_id=$2") ? row.menu_category_id === values?.[1] && row.menu_item_id === values?.[2] : row.product_id == null && row.menu_item_id == null));
        rows = [{ avg: scoped.length ? (scoped.reduce((sum, row) => sum + Number(row.rating), 0) / scoped.length).toFixed(2) : null }];
      }
      else if (sql.includes("FROM public.website_memberships membership JOIN public.users owner_account")) rows = options.owner===false||options.ownerAccountActive===false?[]:[{one:1}];
      else if (sql.includes("FROM public.customer_lifecycles lifecycle JOIN public.users customer")) rows = [{acquisition_type:options.lifecycleActive===false?"admin_created":"self_service",subscription_state:options.lifecycleActive===false?"awaiting_payment":"active",subscription_started_at:options.lifecycleActive===false?null:new Date(),subscription_expires_at:null,trial_state:options.lifecycleActive===false?"active":"none",trial_started_at:options.lifecycleActive===false?new Date():null,trial_expires_at:options.lifecycleActive===false?new Date(Date.now()+86400000):null,trial_duration_seconds:options.lifecycleActive===false?86400:null,trial_plan_key:null,trial_configuration_version_id:null,trial_ended_at:null,trial_expired:false,subscription_expired:false,subscription_grace_ended:false,editing_access_enabled:false,account_active:true}];
      else if (sql.startsWith("UPDATE public.website_reviews")) rows = [{ id: reviewId }];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { getPool: () => pool, calls };
}

test("public review submission requires a target before database work", async () => {
  const fake = fixture();
  await assert.rejects(submitReview("luna-cafe", { rating: 1, body: "A disappointing experience." }, "127.0.0.1", fake.getPool), (error: unknown) => error instanceof ApiError && error.code === "INVALID_REVIEW_TARGET");
  assert.equal(fake.calls.length, 0, "an unassociated review must not reserve a rate-limit slot or reach persistence");
});

test("suspended website owners are blocked from public engagement and separately mounted analytics and review services",async()=>{
  const fake=fixture({ownerAccountActive:false});
  await assert.rejects(getAnalytics(ownerId,websiteId,"30d",fake.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  await assert.rejects(listOwnerReviews(ownerId,websiteId,undefined,fake.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  await assert.rejects(moderateReview(ownerId,websiteId,reviewId,"hidden",fake.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  await assert.rejects(listPublicReviews("luna-cafe",fake.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  const productId="e563789b-c96e-4fad-b834-b277c18400e4";
  const publicFake=fixture({ownerAccountActive:false,productIds:[productId]});
  await assert.rejects(submitReview("luna-cafe",{productId,rating:5,body:"Review"},"127.0.0.1",publicFake.getPool),(error:unknown)=>error instanceof ApiError&&error.statusCode===404);
  assert.equal(publicFake.calls.some(call=>call.sql.startsWith("UPDATE public.website_reviews")),false);
  assert.equal(publicFake.calls.some(call=>call.sql.startsWith("INSERT INTO public.website_reviews")),false);
});

test("product review submission is entitlement-gated and immediately publishes every rating", async () => {
  const productId = "e563789b-c96e-4fad-b834-b277c18400e4";
  const enabled = fixture({ productIds: [productId], publicRows:[{id:reviewId,product_id:productId,rating:1,display_name:"Visitor",body:"A disappointing experience.",status:"approved",visible:true,created_at:new Date("2026-11-12T00:00:00Z"),moderated_at:null}]});
  assert.deepEqual(await submitReview("luna-cafe", { productId, rating: 1, body: "A disappointing experience." }, "127.0.0.1", enabled.getPool), { id: reviewId, status: "approved", visible: true });
  assert.ok(enabled.calls.some(({ sql }) => sql.startsWith("INSERT INTO public.website_reviews")));
  const insert=enabled.calls.find(({sql})=>sql.startsWith("INSERT INTO public.website_reviews"));
  assert.match(insert?.sql??"",/status,visible\)[\s\S]*'approved',true/u);
  assert.equal(insert?.values?.[5],1);
  const publicReport=await listPublicReviews("luna-cafe",enabled.getPool,{productId});
  assert.equal(publicReport.reviews[0]?.rating,1);
  assert.equal(publicReport.averageRating,1);
  const disabled = fixture({ enabled: false, productIds: [productId] });
  await assert.rejects(submitReview("luna-cafe", { productId, rating: 5, body: "A wonderful experience." }, "127.0.0.1", disabled.getPool), (error: unknown) => error instanceof ApiError && error.code === "ENTITLEMENT_REQUIRED");
  assert.equal(disabled.calls.some(({ sql }) => sql.startsWith("INSERT INTO public.website_reviews")), false);
});

test("visitor product-review submissions bind the published product and publish immediately", async () => {
  const productId = "e563789b-c96e-4fad-b834-b277c18400e4";
  const fake = fixture({ productIds: [productId] });
  assert.deepEqual(await submitReview("luna-cafe", { productId, rating: 4, body: "A wonderful coffee experience." }, "127.0.0.1", fake.getPool), { id: reviewId, status: "approved", visible: true });
  const insert = fake.calls.find(({ sql }) => sql.startsWith("INSERT INTO public.website_reviews"));
  assert.match(insert?.sql ?? "", /website_id,product_id,menu_category_id,menu_item_id,item_name,rating,display_name,body/u);
  assert.equal(insert?.values?.[1], productId);

  const wrongSiteProduct = fixture();
  await assert.rejects(submitReview("luna-cafe", { productId, rating: 4, body: "A wonderful coffee experience." }, "127.0.0.1", wrongSiteProduct.getPool), (error: unknown) => error instanceof ApiError && error.code === "PRODUCT_NOT_FOUND");
  assert.equal(wrongSiteProduct.calls.some(({ sql }) => sql.startsWith("INSERT INTO public.website_reviews")), false);
  const scopedProductLookup = wrongSiteProduct.calls.find(({ sql }) => sql.startsWith("SELECT id FROM public.website_products"));
  assert.match(scopedProductLookup?.sql ?? "", /WHERE website_id=\$1 AND id=\$2 AND publication_status='published'/u);
  assert.deepEqual(scopedProductLookup?.values, [websiteId, productId], "a product from another website cannot match this website's review target");
});

test("visitor menu-item reviews publish immediately and remain isolated from general reviews", async () => {
  const menuCategoryId = "signature-coffee-ceremony";
  const menuItemId = "traditional-jebena-buna";
  const menuReview = { id: "menu-review", product_id: null, menu_category_id: menuCategoryId, menu_item_id: menuItemId, item_name: "Traditional Jebena Buna", rating: 4, display_name: "Guest", body: "A lovely cup of coffee.", status: "approved", visible: true, created_at: new Date("2026-11-12T00:00:00Z"), moderated_at: new Date("2026-11-12T01:00:00Z") };
  const fake = fixture({ menuItems: [{ categoryId: menuCategoryId, itemId: menuItemId, name: "Traditional Jebena Buna" }], publicRows: [menuReview, { ...menuReview, id: "another-menu-review", menu_item_id: "other-item" }, { ...menuReview, id: "general-review", menu_category_id: null, menu_item_id: null, item_name: null, rating: 5, body: "A general website review." }] });
  assert.deepEqual(await submitReview("luna-cafe", { menuCategoryId, menuItemId, rating: 4, body: "A wonderful cup of coffee." }, "127.0.0.1", fake.getPool), { id: reviewId, status: "approved", visible: true });
  const insert = fake.calls.find(({ sql }) => sql.startsWith("INSERT INTO public.website_reviews"));
  assert.equal(insert?.values?.[2], menuCategoryId);
  assert.equal(insert?.values?.[3], menuItemId);
  assert.equal(insert?.values?.[4], "Traditional Jebena Buna");
  const publishedMenuLookup = fake.calls.find(({ sql }) => sql.startsWith("SELECT menu_item->>'name' AS name"))?.sql ?? "";
  assert.match(publishedMenuLookup, /version\.content_snapshot #> '\{menu,categories\}'/u);
  assert.doesNotMatch(publishedMenuLookup, /version\.content\s/u);
  assert.equal(fake.calls.find(({ sql }) => sql.startsWith("SELECT menu_item->>'name' AS name"))?.values?.[0], websiteId, "menu target lookup is scoped to the website resolved from the submitted slug");
  const scoped = await listPublicReviews("luna-cafe", fake.getPool, { menuCategoryId, menuItemId });
  assert.deepEqual(scoped.reviews.map((review) => review.id), ["menu-review"]);
  assert.equal(scoped.averageRating, 4);
  const general = await listPublicReviews("luna-cafe", fake.getPool);
  assert.deepEqual(general.reviews.map((review) => review.id), ["general-review"]);
  const unavailable = fixture();
  await assert.rejects(submitReview("luna-cafe", { menuCategoryId, menuItemId, rating: 4, body: "A wonderful cup of coffee." }, "127.0.0.1", unavailable.getPool), (error: unknown) => error instanceof ApiError && error.code === "MENU_ITEM_NOT_FOUND");
});

test("invalid product and menu identifiers are rejected without inserting a review", async () => {
  const product = fixture();
  await assert.rejects(submitReview("luna-cafe", { productId: "829739cb-8a85-49d8-b96c-2a9b987cf7c7", rating: 4, body: "A wonderful coffee experience." }, "127.0.0.1", product.getPool), (error: unknown) => error instanceof ApiError && error.code === "PRODUCT_NOT_FOUND");
  assert.equal(product.calls.some(({ sql }) => sql.startsWith("INSERT INTO public.website_reviews")), false);

  const menu = fixture();
  await assert.rejects(submitReview("luna-cafe", { menuCategoryId: "coffee", menuItemId: "not-published", rating: 4, body: "A wonderful coffee experience." }, "127.0.0.1", menu.getPool), (error: unknown) => error instanceof ApiError && error.code === "MENU_ITEM_NOT_FOUND");
  assert.equal(menu.calls.some(({ sql }) => sql.startsWith("INSERT INTO public.website_reviews")), false);
});

test("public review reads filter approved visible rows without reading legacy snapshot fields", async () => {
  const fake = fixture();
  const result = await listPublicReviews("luna-cafe", fake.getPool);
  assert.equal(result.enabled, true);
  assert.equal(result.reviews.length, 1);
  assert.equal(result.reviews[0]?.status, "approved");
  const query = fake.calls.find(({ sql }) => sql.includes("FROM public.website_reviews WHERE website_id=$1"))?.sql ?? "";
  assert.match(query, /status='approved' AND visible=true/u);
  assert.match(query, /product_id IS NULL/u);
  assert.match(query, /ORDER BY created_at DESC/u);
  assert.doesNotMatch(query, /website_drafts|content_snapshot/u);
});

test("each product gets independent visible review results and ratings while website reviews stay separate", async () => {
  const productA = "e563789b-c96e-4fad-b834-b277c18400e4";
  const productB = "829739cb-8a85-49d8-b96c-2a9b987cf7c7";
  const fake = fixture({ productIds: [productA, productB], publicRows: [
    { id: "review-a1", product_id: productA, rating: 4, display_name: "A", body: "Product A was lovely.", status: "approved", visible: true, created_at: new Date("2026-11-12T00:00:00Z"), moderated_at: new Date("2026-11-12T01:00:00Z") },
    { id: "review-a-hidden", product_id: productA, rating: 1, display_name: "Hidden", body: "A hidden review is private.", status: "hidden", visible: false, created_at: new Date("2026-11-13T00:00:00Z"), moderated_at: new Date("2026-11-13T00:30:00Z") },
    { id: "review-a-rejected", product_id: productA, rating: 2, display_name: "Rejected", body: "A rejected review is private.", status: "rejected", visible: false, created_at: new Date("2026-11-13T01:00:00Z"), moderated_at: new Date("2026-11-13T02:00:00Z") },
    { id: "review-a-hidden-2", product_id: productA, rating: 3, display_name: "Hidden", body: "A hidden review is private.", status: "hidden", visible: false, created_at: new Date("2026-11-13T03:00:00Z"), moderated_at: new Date("2026-11-13T04:00:00Z") },
    { id: "review-b1", product_id: productB, rating: 2, display_name: "B", body: "Product B review.", status: "approved", visible: true, created_at: new Date("2026-11-14T00:00:00Z"), moderated_at: new Date("2026-11-14T01:00:00Z") },
    { id: "general-review", product_id: null, rating: 5, display_name: "General", body: "A general website review.", status: "approved", visible: true, created_at: new Date("2026-11-15T00:00:00Z"), moderated_at: new Date("2026-11-15T01:00:00Z") },
  ] });
  const a = await listPublicReviews("luna-cafe", fake.getPool, { productId: productA });
  const b = await listPublicReviews("luna-cafe", fake.getPool, { productId: productB });
  const general = await listPublicReviews("luna-cafe", fake.getPool);
  assert.deepEqual(a.reviews.map((review) => review.id), ["review-a1"]);
  assert.equal(a.averageRating, 4);
  assert.equal(a.total, 1);
  assert.deepEqual(b.reviews.map((review) => review.id), ["review-b1"]);
  assert.equal(b.averageRating, 2);
  assert.equal(b.total, 1);
  assert.deepEqual(general.reviews.map((review) => review.id), ["general-review"]);
  assert.equal(general.averageRating, 5);
});

test("public rating summaries aggregate only approved visible ratings for published same-site products and menu items", async () => {
  const productId = "e563789b-c96e-4fad-b834-b277c18400e4";
  const fake = fixture({ ratingRows: [
    { target_type: "product", product_id: productId, average_rating: "4.50", total: 2 },
    { target_type: "menu_item", menu_category_id: "coffee", menu_item_id: "buna", average_rating: "4.00", total: 1 },
  ] });
  assert.deepEqual(await listPublicRatingSummaries("luna-cafe", fake.getPool), {
    enabled: true,
    products: [{ productId, averageRating: 4.5, total: 2 }],
    menuItems: [{ menuCategoryId: "coffee", menuItemId: "buna", averageRating: 4, total: 1 }],
  });
  const query = fake.calls.find(({ sql }) => sql.includes("WITH published_menu AS"))?.sql ?? "";
  assert.match(query, /review\.status='approved' AND review\.visible=true/gu);
  assert.match(query, /product\.publication_status='published'/u);
  assert.match(query, /version\.content_snapshot #> '\{menu,categories\}'/u);
  const disabled = fixture({ enabled: false });
  assert.deepEqual(await listPublicRatingSummaries("luna-cafe", disabled.getPool), { enabled: false, products: [], menuItems: [] });
  assert.equal(disabled.calls.some(({ sql }) => sql.includes("WITH published_menu AS")), false);
});

test("moderation results identify the associated product while retaining general website reviews", async () => {
  const fake = fixture({ ownerRows: [
    { id: reviewId, product_id: "e563789b-c96e-4fad-b834-b277c18400e4", product_name: "Traditional Jebena Buna", product_slug: "traditional-jebena-buna", menu_item_id: null, rating: 4, display_name: "Visitor", body: "Wonderful.", status: "approved", visible: true, created_at: new Date("2026-11-12T00:00:00Z"), moderated_at: null },
    { id: "menu-review", product_id: null, product_name: null, product_slug: null, menu_category_id: "coffee", menu_item_id: "buna", item_name: "Jebena Buna", rating: 5, display_name: "Visitor", body: "Great coffee.", status: "approved", visible: true, created_at: new Date("2026-11-12T01:00:00Z"), moderated_at: null },
  ] });
  const reviews = await listOwnerReviews(ownerId, websiteId, undefined, fake.getPool);
  assert.equal(reviews[0]?.targetType, "product");
  assert.equal(reviews[0]?.targetName, "Traditional Jebena Buna");
  assert.equal(reviews[0]?.productSlug, "traditional-jebena-buna");
  assert.equal(reviews[1]?.targetType, "menu_item");
  assert.equal(reviews[1]?.targetName, "Jebena Buna");
  assert.equal(reviews[1]?.targetId, "coffee/buna");
  assert.match(fake.calls.find(({ sql }) => sql.includes("FROM public.website_reviews review JOIN"))?.sql ?? "", /LEFT JOIN public\.website_products/u);
});

test("only a website Owner can moderate reviews", async () => {
  const owner = fixture();
  assert.deepEqual(await moderateReview(ownerId, websiteId, reviewId, "approved", owner.getPool), { id: reviewId, status: "approved" });
  const editor = fixture({ owner: false });
  await assert.rejects(moderateReview(ownerId, websiteId, reviewId, "approved", editor.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 404);
  assert.equal(editor.calls.some(({ sql }) => sql.startsWith("UPDATE public.website_reviews")), false);
});

test("customer review management still hides and restores reviews without changing review targets", async () => {
  const owner=fixture();
  assert.deepEqual(await moderateReview(ownerId,websiteId,reviewId,"hidden",owner.getPool),{id:reviewId,status:"hidden"});
  assert.ok(owner.calls.some(({sql,values})=>sql.startsWith("UPDATE public.website_reviews")&&values?.[2]==="hidden"));
  assert.deepEqual(await moderateReview(ownerId,websiteId,reviewId,"approved",owner.getPool),{id:reviewId,status:"approved"});
});

test("owner review listing and moderation both enforce the customer_reviews entitlement", async () => {
  const allowed = fixture({ enabled: true });
  assert.equal((await listOwnerReviews(ownerId, websiteId, undefined, allowed.getPool)).length, 1);
  assert.deepEqual(await moderateReview(ownerId, websiteId, reviewId, "approved", allowed.getPool), { id: reviewId, status: "approved" });

  const disabledList = fixture({ enabled: false });
  await assert.rejects(listOwnerReviews(ownerId, websiteId, undefined, disabledList.getPool), (error: unknown) => error instanceof ApiError && error.code === "PLAN_FEATURE_DISABLED");
  const disabledModeration = fixture({ enabled: false });
  await assert.rejects(moderateReview(ownerId, websiteId, reviewId, "approved", disabledModeration.getPool), (error: unknown) => error instanceof ApiError && error.code === "PLAN_FEATURE_DISABLED");
  assert.equal(disabledModeration.calls.some(({ sql }) => sql.startsWith("UPDATE public.website_reviews")), false);
});

test("trial access does not grant owner-only review moderation",async()=>{
  const trial=fixture({lifecycleActive:false});
  await assert.rejects(moderateReview(ownerId,websiteId,reviewId,"approved",trial.getPool),(error:unknown)=>error instanceof ApiError&&error.code==="CUSTOMER_EDITING_UNAVAILABLE");
  assert.equal(trial.calls.some(({sql})=>sql.startsWith("UPDATE public.website_reviews")),false);
});
