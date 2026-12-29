import assert from "node:assert/strict";
import { test } from "node:test";
import { CafeWebsiteContentSchema, GeneratedTemplateDesignConfigSchema, PLAN_ENTITLEMENT_FEATURES, createInitialCafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { createDatabasePublicWebsiteService, listPublishedWebsitePaths } from "./databasePublicWebsiteService.js";

const snapshot = {
  templateId: "cafe", templateVersion: "1", slug: "luna-cafe", businessName: "Luna Cafe",
  description: "Coffee and injera.", seo: { title: "Luna Cafe", description: "Coffee and injera." },
  hero: { title: "Luna Cafe", description: "Coffee and injera." },
  menu: { title: "Menu", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "espresso", name: "Espresso", price: { amount: 120, currency: "ETB" }, featured: true }] }] },
  presentation: { visibleSections: { hero: true, menu: true, about: false, gallery: false, contact: false }, theme: "forest-cream" },
};

const publicWebsiteId = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d";

function serviceFor(row?: Record<string, unknown>, options: { customerReviews?: boolean; removeBranding?: boolean } = {}) {
  const queries: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string, values?: unknown[]) {
      queries.push(statement);
      let rows: Record<string, unknown>[] = [];
      if (statement.startsWith("SELECT site.id AS website_id,site.status")) rows = row ? [{ website_id: publicWebsiteId, ...row }] : [];
      else if (statement.startsWith("SELECT chosen.plan_key")) {
        // Entitlements resolve per website: only the resolved website and its owner match.
        rows = values?.[0] === publicWebsiteId && values?.[1] === row?.owner_id ? [{ plan_key: "free", display_name: "Essential", customer_id: row?.owner_id, feature_snapshot: Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => [key, key === "customer_reviews" ? options.customerReviews ?? true : key === "remove_branding" ? options.removeBranding ?? false : valueType === "boolean" ? false : null])) }] : [];
      } else if (statement.includes("FROM public.customer_plan_entitlement_overrides")) rows = [];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { service: createDatabasePublicWebsiteService(() => pool), getSql: () => queries[0] ?? "", getQueries: () => queries };
}

test("public resolver returns only the current published immutable snapshot and never queries draft content", async () => {
  const fixture = serviceFor({ status: "active", is_expired: false, lifecycle_accessible: true, owner_id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", version_id: "f389cc64-fab3-4fb2-9774-cd34e3cb9554", content_snapshot: snapshot });
  const result = await fixture.service.resolveBySlug("luna-cafe");
  assert.deepEqual(result, { state: "published", data: { ...CafeWebsiteContentSchema.parse(snapshot), catalogTemplateId: null, platformBrandingEnabled: true } });
  assert.deepEqual(result.state === "published" && result.data.featuredMenu, {
    enabled: true,
    title: "Featured menu items",
  });
  assert.equal(result.state === "published" && result.data.menu?.categories[0]?.items[0]?.featured, true);
  assert.match(fixture.getSql(), /version\.id = site\.published_version_id/u);
  assert.match(fixture.getSql(), /JOIN public\.website_memberships owner ON owner\.website_id=site\.id AND owner\.role='owner'/u);
  assert.match(fixture.getSql(), /JOIN public\.customer_lifecycles lifecycle ON lifecycle\.customer_id=owner\.user_id/u);
  assert.match(fixture.getSql(), /version\.content_snapshot/u);
  assert.doesNotMatch(fixture.getSql(), /website_drafts|draft\.content/u);
});

test("public resolver keeps unpublished, suspended, expired, and unknown websites unavailable", async () => {
  assert.deepEqual(await serviceFor().service.resolveBySlug("missing"), { state: "not-found" });
  assert.deepEqual(await serviceFor({ status: "active", is_expired: false, version_id: null, content_snapshot: null }).service.resolveBySlug("luna-cafe"), { state: "unpublished" });
  assert.deepEqual(await serviceFor({ status: "suspended", is_expired: false, lifecycle_accessible: true, version_id: "v", content_snapshot: snapshot }).service.resolveBySlug("luna-cafe"), { state: "suspended" });
  assert.deepEqual(await serviceFor({ status: "active", is_expired: true, version_id: "v", content_snapshot: snapshot }).service.resolveBySlug("luna-cafe"), { state: "expired" });
  assert.deepEqual(await serviceFor({ status: "active", is_expired: false, lifecycle_accessible:false,version_id:"v",content_snapshot:snapshot }).service.resolveBySlug("luna-cafe"),{state:"suspended"});
});

test("invalid or mismatched published snapshots fail closed", async () => {
  const fixture = serviceFor({ status: "active", is_expired: false, lifecycle_accessible: true, owner_id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", version_id: "v", content_snapshot: { ...snapshot, slug: "other-cafe" } });
  await assert.rejects(fixture.service.resolveBySlug("luna-cafe"), /slug/u);
});

test("public resolver removes unpublished products before they reach the SSR payload", async () => {
  const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." })));
  content.productCatalog.products = [
    { id: "4eb21738-0de5-4982-93a0-76db3134f2a1", slug: "public-coffee", name: "Public Coffee", shortDescription: "Published item", description: "Published description", price: "12.00", categoryId: null, images: [{ id: "6a286ad1-71a6-41ec-b29c-18b264570bdd", imageUrl: "/media/6a286ad1-71a6-41ec-b29c-18b264570bdd", alt: "Public image" }], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "published", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    { id: "c13e6bcc-3edb-42aa-b9ae-e7c27c4fdfb7", slug: "private-draft", name: "Private Draft Product", shortDescription: "Private wording", description: "Private draft description", price: "99.00", categoryId: null, images: [{ id: "d2d17f13-0f89-45ea-9273-6c837a47e9ae", imageUrl: "/media/d2d17f13-0f89-45ea-9273-6c837a47e9ae", alt: "Private image" }], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "draft", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
  ];
  const fixture = serviceFor({ status: "active", is_expired: false, lifecycle_accessible: true, owner_id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", version_id: "published-version", content_snapshot: content });
  const resolved = await fixture.service.resolveBySlug("luna-cafe");
  assert.equal(resolved.state, "published");
  if (resolved.state !== "published" || resolved.data.templateVersion !== "3") return;
  assert.deepEqual(resolved.data.productCatalog.products.map((product) => product.slug), ["public-coffee"]);
  assert.equal(JSON.stringify(resolved.data).includes("Private Draft Product"), false);
  assert.equal(content.productCatalog.products.length, 2, "the immutable snapshot object is not mutated");
});

test("public rendering resolves branding and hides saved customer testimonials when the effective entitlement is disabled", async () => {
  const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." })));
  content.customerReviews.items = [{ id: "f389cc64-fab3-4fb2-9774-cd34e3cb9554", customerName: "Mekdes", rating: 5, photoUrl: null, createdAt: "2026-11-12T00:00:00.000Z", updatedAt: "2026-11-12T00:00:00.000Z" }];
  const fixture = serviceFor({ status: "active", is_expired: false, lifecycle_accessible: true, owner_id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", version_id: "f389cc64-fab3-4fb2-9774-cd34e3cb9554", content_snapshot: content }, { customerReviews: false, removeBranding: true });
  const resolved = await fixture.service.resolveBySlug("luna-cafe");
  assert.equal(resolved.state, "published");
  if (resolved.state !== "published") return;
  assert.equal(resolved.data.platformBrandingEnabled, false);
  assert.deepEqual((resolved.data as typeof content).customerReviews.items, []);
  assert.deepEqual((resolved.data as typeof content).customerReviews.selectedReviewIds, []);
  assert.ok(fixture.getQueries().every((statement) => /^SELECT|^BEGIN|^COMMIT/iu.test(statement.trim())));
});

test("public resolver carries the immutable generated design snapshot to the renderer response", async () => {
  const generatedDesignConfig = GeneratedTemplateDesignConfigSchema.parse({ palette:{primary:"#1e3a2f",secondary:"#9a6b3b",background:"#faf9f6",surface:"#ffffff",text:"#1c1b18",mutedText:"#66665c",accent:"#b8834a",border:"#ded8ce"},typography:{preset:"editorial-serif",scale:"balanced",headingWeight:"medium"},globalStyle:{mode:"light",tone:"editorial",density:"balanced",sectionSpacing:"comfortable",contentWidth:"standard"},header:{alignment:"left",surface:"solid",navigationStyle:"underline"},hero:{layout:"split",imagePosition:"right",textAlignment:"left",overlay:"soft"},menu:{presentation:"editorial",columns:2,priceAlignment:"trailing",imagePlacement:"top",categoryNavigation:"tabs"},about:{layout:"split",imagePosition:"left",textAlignment:"left"},gallery:{presentation:"grid",columns:3,imageShape:"landscape"},contact:{layout:"split",alignment:"left",mapAction:"button"},footer:{presentation:"minimal",divider:"solid"},cards:{style:"soft",radius:"rounded"},responsive:{breakpoint:"standard",mobileNavigation:"drawer",mobileHeroOrder:"content-first",mobileMenuColumns:1}});
  const fixture = serviceFor({ status:"active",is_expired:false,lifecycle_accessible:true,owner_id:"b7d9e515-e03e-4eaf-a273-e29590a6fa91",version_id:"published-version",content_snapshot:snapshot,generated_design_config:generatedDesignConfig });
  const result = await fixture.service.resolveBySlug("luna-cafe");
  assert.equal(result.state,"published");
  if (result.state === "published") assert.deepEqual(result.data.generatedDesignConfig,generatedDesignConfig);
  assert.match(fixture.getSql(),/version\.generated_design_config/u);
});

test("sitemap path listing selects published active sites and includes public menu paths", async () => {
  let sql = "";
  const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string) { sql = statement; return { rows: [{ slug: "luna-cafe", content_snapshot: snapshot }], rowCount: 1 } as unknown as QueryResult<Row>; }, release() {} };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  const paths = await listPublishedWebsitePaths(() => pool);
  assert.deepEqual(paths, ["/site/luna-cafe", "/site/luna-cafe/menu", "/site/luna-cafe/menu/coffee/espresso"]);
  assert.match(sql, /site\.status='active'/u);
  assert.match(sql, /site\.published_version_id/u);
  assert.match(sql, /JOIN public\.website_memberships owner ON owner\.website_id=site\.id AND owner\.role='owner'/u);
  assert.match(sql, /JOIN public\.customer_lifecycles lifecycle ON lifecycle\.customer_id=owner\.user_id/u);
  assert.match(sql, /site\.expires_at>transaction_timestamp\(\)/u);
  assert.doesNotMatch(sql, /website_drafts/u);
});
