import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import { createInitialCafeWebsiteContent, FREE_DRAFT_MEDIA_LIMITS, GeneratedTemplateDesignConfigSchema, PLAN_ENTITLEMENT_FEATURES, type CafeWebsiteContent, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import type { MediaStorage } from "./mediaStorage.js";
import { deleteWebsiteMedia, readPublishedWebsiteMedia, updateWebsiteEditorContent, uploadWebsiteMedia } from "./mediaService.js";

const assetId = "1740b4d1-05c6-4bfc-9a17-d856f9ac59f2";
const pngPath = `/media/${assetId}`;

function setup(snapshot: unknown) {
  const sql: string[] = [];
  let released = false;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string) {
      sql.push(statement);
      return { rows: snapshot === null ? [] : [{ id: assetId, storage_key: `${assetId}.png`, media_type: "image/png", content_snapshot: snapshot }], rowCount: snapshot === null ? 0 : 1 } as unknown as QueryResult<Row>;
    },
    release() { released = true; },
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const stored: string[] = [];
  const storage: MediaStorage = {
    async write() {},
    async read(key) { stored.push(key); return Buffer.from("image bytes"); },
    async remove() {},
  };
  return { sql, stored, getPool: () => pool, wasReleased: () => released, storage };
}

test("public media is returned only when the active published snapshot references its ID", async () => {
  const fixture = setup({ hero: { imageUrl: pngPath } });
  const result = await readPublishedWebsiteMedia(assetId, fixture.storage, fixture.getPool);
  assert.deepEqual(result, { kind: "bytes", bytes: Buffer.from("image bytes"), mediaType: "image/png" });
  assert.deepEqual(fixture.stored, [`${assetId}.png`]);
  assert.equal(fixture.wasReleased(), true);
  assert.match(fixture.sql[0]!, /site\.status\s*=\s*'active'/u);
  assert.match(fixture.sql[0]!, /site\.id = asset\.website_id/u);
  assert.match(fixture.sql[0]!, /site\.expires_at>transaction_timestamp\(\)/u);
  assert.match(fixture.sql[0]!, /JOIN public\.customer_lifecycles AS lifecycle/u);
  assert.match(fixture.sql[0]!, /lifecycle\.subscription_state='active'/u);
  assert.match(fixture.sql[0]!, /lifecycle\.trial_state='active'/u);
});

test("unpublished or unreferenced media is hidden without reading its storage file", async () => {
  for (const snapshot of [null, { hero: { imageUrl: "/assets/default.jpg" } }]) {
    const fixture = setup(snapshot);
    await assert.rejects(readPublishedWebsiteMedia(assetId, fixture.storage, fixture.getPool), (error) => error instanceof ApiError && error.statusCode === 404);
    assert.deepEqual(fixture.stored, []);
    assert.equal(fixture.wasReleased(), true);
  }
});

function validPng(): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunk = (type: string, payload: Buffer) => { const part = Buffer.alloc(payload.length + 12); part.writeUInt32BE(payload.length); part.write(type, 4, "ascii"); payload.copy(part, 8); return part; };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", Buffer.from([0])), chunk("IEND", Buffer.alloc(0))]);
}

test("invalid upload bytes are rejected before storage or database access", async () => {
  let connections = 0;
  const storageCalls: string[] = [];
  const storage: MediaStorage = { async write(key) { storageCalls.push(key); }, async read() { return Buffer.alloc(0); }, async remove(key) { storageCalls.push(key); } };
  const getPool = () => { connections++; throw new Error("Pool must not be used for invalid bytes."); };
  await assert.rejects(uploadWebsiteMedia("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", Buffer.from("not an image"), storage, getPool), ApiError);
  assert.equal(connections, 0);
  assert.deepEqual(storageCalls, []);
});

test("database failure after a validated image write rolls back and removes the orphaned file", async () => {
  const statements: string[] = [];
  const keyWrites: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string) {
      statements.push(statement);
      if (statement === "SELECT id FROM public.websites WHERE id = $1 FOR UPDATE") return { rows: [{ id: "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.startsWith("SELECT COALESCE(sum(size_bytes)")) return { rows: [{ bytes: 0, count: 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.startsWith("INSERT INTO public.media_assets")) throw new Error("metadata insert failed");
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const storage: MediaStorage = { async write(key) { keyWrites.push(`write:${key}`); }, async read() { return Buffer.alloc(0); }, async remove(key) { keyWrites.push(`remove:${key}`); } };
  await assert.rejects(uploadWebsiteMedia("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", validPng(), storage, () => pool), /metadata insert failed/u);
  assert.equal(statements[0], "BEGIN");
  assert.equal(statements.at(-1), "ROLLBACK");
  assert.equal(keyWrites.length, 2);
  assert.match(keyWrites[0]!, /^write:[0-9a-f-]+\.png$/u);
  assert.equal(keyWrites[1], keyWrites[0]!.replace("write:", "remove:"));
});

test("validated upload records generated metadata and actor activity transactionally", async () => {
  const statements: string[] = [];
  const written: Array<{ key: string; bytes: Buffer }> = [];
  const actors: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string, values?: unknown[]) {
      statements.push(statement);
      if (statement === "SELECT id FROM public.websites WHERE id = $1 FOR UPDATE") return { rows: [{ id: "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.startsWith("SELECT COALESCE(sum(size_bytes)")) return { rows: [{ bytes: 0, count: 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.startsWith("INSERT INTO public.media_assets")) {
        assert.equal(values?.[2], `${values?.[0]}.png`);
        assert.equal(values?.[3], "image/png");
        assert.equal(values?.[4], 1);
        assert.equal(values?.[5], 1);
        assert.equal(values?.[7], "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df");
        return { rows: [{ created_at: new Date("2026-01-01T00:00:00.000Z") }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (statement.startsWith("INSERT INTO public.activity_events")) { actors.push(String(values?.[2])); return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
      if (statement === "BEGIN" || statement === "COMMIT" || statement === "ROLLBACK") return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected upload SQL: ${statement}`);
    }, release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const storage: MediaStorage = { async write(key, bytes) { written.push({ key, bytes }); }, async read() { return Buffer.alloc(0); }, async remove() {} };
  const result = await uploadWebsiteMedia("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", validPng(), storage, () => pool);
  assert.equal(result.mediaType, "image/png");
  assert.equal(result.width, 1);
  assert.match(result.imageUrl, /^\/media\/[0-9a-f-]+$/u);
  assert.equal(written.length, 1);
  assert.deepEqual(written[0]?.bytes, validPng());
  assert.equal(statements.at(-1), "COMMIT");
  assert.deepEqual(actors, ["2f0ddf12-79e1-4b79-b18e-f4bcd937b8df"]);
});

test("media deletion blocks current draft/publication references and removes only unused asset files", async () => {
  const removed: string[] = [];
  const storage: MediaStorage = { async write() {}, async read() { return Buffer.alloc(0); }, async remove(key) { removed.push(key); } };
  for (const mode of ["draft", "unused"] as const) {
    const statements: string[] = [];
    const actors: string[] = [];
    const client: DatabaseClient = {
      async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string, values?: unknown[]) {
        statements.push(statement);
        if (statement === "BEGIN" || statement === "COMMIT" || statement === "ROLLBACK") return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        if (statement.includes("FOR UPDATE OF site, asset")) return { rows: [{ id: assetId, storage_key: `${assetId}.png`, media_type: "image/png", draft_content: mode === "draft" ? { hero: { imageUrl: pngPath } } : {}, content_snapshot: {} }], rowCount: 1 } as unknown as QueryResult<Row>;
        if (statement.startsWith("DELETE FROM public.media_assets")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
        if (statement.startsWith("INSERT INTO public.activity_events")) { actors.push(String(values?.[2])); return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
        throw new Error(`Unexpected delete SQL: ${statement}`);
      }, release() {},
    };
    const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
    if (mode === "draft") {
      await assert.rejects(deleteWebsiteMedia("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", assetId, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", storage, () => pool), (error) => error instanceof ApiError && error.code === "MEDIA_ASSET_IN_USE");
      assert.equal(statements.at(-1), "ROLLBACK");
      assert.deepEqual(removed, []);
    } else {
      await deleteWebsiteMedia("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", assetId, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", storage, () => pool);
      assert.equal(statements.at(-1), "COMMIT");
      assert.deepEqual(actors, ["2f0ddf12-79e1-4b79-b18e-f4bcd937b8df"]);
      assert.deepEqual(removed, [`${assetId}.png`]);
    }
  }
});

function editorFixture(revision = 1, generatedDesignConfig?: unknown) {
  const content = createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and lunch." });
  content.menu!.categories.push({ id: "coffee", name: "Coffee", items: [] });
  content.presentation.visibleSections.about = false;
  content.presentation.visibleSections.gallery = false;
  content.presentation.visibleSections.contact = false;
  const statements: string[] = [];
  const updateArgs: unknown[][] = [];
  const actors: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string, values?: unknown[]) {
      statements.push(statement);
      if (statement === "BEGIN" || statement === "COMMIT" || statement === "ROLLBACK") return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (statement.includes("FROM public.websites AS site") && statement.includes("FOR UPDATE OF site, draft")) return { rows: [{ id: "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", slug: "luna-cafe", status: "active", expires_at: null, updated_at: new Date("2026-01-01T00:00:00.000Z"), revision, draft_content: content, generated_design_config: generatedDesignConfig ?? null, lifecycle_state: "active" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.includes("SELECT plan.plan_key, plan.display_name")) return { rows: [{ plan_key: "legacy_free", display_name: "Unpaid draft" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.includes("SELECT CASE WHEN subscription.status='grace'")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (statement.includes("SELECT lifecycle.trial_plan_key AS plan_key")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (statement === "SELECT feature_key, value FROM public.customer_plan_entitlements WHERE plan_key = $1 ORDER BY feature_key") return { rows: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? 1 : valueType === "boolean" ? false : null })), rowCount: PLAN_ENTITLEMENT_FEATURES.length } as unknown as QueryResult<Row>;
      if (statement.includes("FROM public.customer_plan_entitlement_overrides")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (statement.includes("count(*)::int AS count FROM public.website_products") || statement.includes("count(*)::int AS count FROM public.website_product_categories")) return { rows: [{ count: 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.startsWith("SELECT id FROM public.media_assets")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (statement.startsWith("UPDATE public.websites")) return { rows: [{ id: "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", slug: "luna-cafe", status: "active", expires_at: null, updated_at: new Date(), revision: null, draft_content: null, lifecycle_state: "active" }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (statement.startsWith("UPDATE public.website_drafts")) { updateArgs.push(values ?? []); return { rows: [{ revision: revision + 1 }], rowCount: 1 } as unknown as QueryResult<Row>; }
      if (statement.startsWith("INSERT INTO public.activity_events")) { actors.push(String(values?.[2])); return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
      if (statement.startsWith("SELECT is_visible FROM public.platform_template_visibility WHERE template_id=$1")) return { rows: [{ is_visible: true }], rowCount: 1 } as unknown as QueryResult<Row>;
      // Template selection stays scoped to the website's saved content and design identity.
      if (statement.startsWith("SELECT user_id FROM public.website_memberships") || statement.includes("FROM public.customer_account_categories")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      throw new Error(`Unexpected editor SQL: ${statement}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { statements, updateArgs, actors, content, getPool: () => pool };
}

test("content update commits the validated full draft, advances revision, records the actor, and keeps expiry website-scoped", async () => {
  const fixture = editorFixture();
  const changed: CafeWebsiteContent = structuredClone(fixture.content);
  changed.businessName = "Luna Coffee House";
  changed.seo.title = changed.businessName;
  const saved = await updateWebsiteEditorContent("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", { expectedRevision: 1, expiresAt: "2027-01-01T00:00:00.000Z", content: changed }, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", fixture.getPool);
  assert.equal(saved.content.businessName, "Luna Coffee House");
  assert.equal(saved.slug, "luna-cafe");
  assert.equal(saved.revision, 2);
  assert.equal(fixture.statements[0], "BEGIN");
  assert.equal(fixture.statements.at(-1), "COMMIT");
  assert.deepEqual(fixture.actors, ["2f0ddf12-79e1-4b79-b18e-f4bcd937b8df"]);
  const websiteExpirySql = fixture.statements.find((sql) => sql.startsWith("UPDATE public.websites SET expires_at"));
  assert.ok(websiteExpirySql);
  assert.doesNotMatch(websiteExpirySql, /customer_lifecycles|customer_subscriptions|subscription_expires_at/u);
  const activitySql = fixture.statements.find((sql) => sql.startsWith("INSERT INTO public.activity_events"));
  assert.match(activitySql!, /website\.content\.updated/u);
  assert.doesNotMatch(activitySql!, /content_snapshot|JSON.stringify/u);
});

test("unpaid customers can save their existing draft without publishing or gaining plan features", async () => {
  const fixture = editorFixture();
  const changed: CafeWebsiteContent = structuredClone(fixture.content);
  changed.businessName = "Saved Unpaid Draft";
  changed.seo.title = changed.businessName;
  const ownerId = "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df";
  const saved = await updateWebsiteEditorContent(
    "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b",
    { expectedRevision: 1, expiresAt: null, content: changed },
    ownerId, fixture.getPool, ownerId, false, false,
  );
  assert.equal(saved.content.businessName, "Saved Unpaid Draft");
  assert.equal(saved.revision, 2);
  assert.ok(fixture.statements.some(sql => sql.startsWith("UPDATE public.website_drafts")));
  assert.equal(fixture.statements.some(sql => sql.startsWith("INSERT INTO public.website_drafts")), false, "editing updates the site's one existing draft");
  assert.equal(fixture.statements.some(sql => sql.startsWith("INSERT INTO public.website_versions")), false);
  assert.equal(fixture.statements.some(sql => sql.includes("SET published_version_id")), false);
  assert.equal(fixture.statements.some(sql => sql.startsWith("UPDATE public.websites SET expires_at")), true,
    "the existing website expiry is persisted unchanged as part of the draft update transaction");
  assert.equal(fixture.statements.at(-1), "COMMIT");
});

test("content save response retains the generated design snapshot without writing over it", async () => {
  const designConfig = GeneratedTemplateDesignConfigSchema.parse({
    palette: { primary: "#1e3a2f", secondary: "#9a6b3b", background: "#faf9f6", surface: "#ffffff", text: "#1c1b18", mutedText: "#66665c", accent: "#b8834a", border: "#ded8ce" },
    typography: { preset: "editorial-serif", scale: "balanced", headingWeight: "medium" },
    globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
    header: { alignment: "left", surface: "solid", navigationStyle: "links" },
    hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "none" },
    menu: { presentation: "editorial", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" },
    about: { layout: "split", imagePosition: "left", textAlignment: "left" },
    gallery: { presentation: "grid", columns: 3, imageShape: "landscape" },
    contact: { layout: "card", alignment: "left", mapAction: "button" },
    footer: { presentation: "centered", divider: "solid" },
    cards: { style: "soft", radius: "rounded" },
    responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "image-first", mobileMenuColumns: 1 },
  });
  const fixture = editorFixture(1, designConfig);
  const changed: CafeWebsiteContent = structuredClone(fixture.content);
  changed.businessName = "Luna Coffee House";
  changed.seo.title = changed.businessName;
  const saved = await updateWebsiteEditorContent("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", { expectedRevision: 1, expiresAt: null, content: changed }, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", fixture.getPool);
  assert.deepEqual(saved.generatedDesignConfig, designConfig);
  const draftUpdate = fixture.statements.find((sql) => sql.startsWith("UPDATE public.website_drafts"))!;
  assert.match(draftUpdate, /SET content = \$3::jsonb/u);
  assert.match(draftUpdate, /generated_design_config = \$7::jsonb/u);
});

test("explicit v2 save upgrades the draft template identity in the same transaction", async () => {
  const fixture = editorFixture();
  const upgraded = upgradeCafeWebsiteContent(fixture.content);
  upgraded.presentation.design = "cafe-urban";
  const saved = await updateWebsiteEditorContent("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", { expectedRevision: 1, expiresAt: null, content: upgraded }, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", fixture.getPool);
  assert.equal(saved.content.templateVersion, "2");
  // Since 0070 the draft also records the selected catalog template identity.
  assert.deepEqual(fixture.updateArgs[0]?.slice(4), ["cafe", "2", null, "cafe-urban"]);
  assert.match(fixture.statements.find((statement) => statement.startsWith("UPDATE public.website_drafts"))!, /template_key = \$5, template_revision = \$6/u);
  assert.equal(fixture.statements.at(-1), "COMMIT");
});

test("template editing stays website-scoped and does not consult the legacy account pricing category", async () => {
  const fixture = editorFixture();
  const updated = upgradeCafeWebsiteContent(fixture.content);
  updated.presentation.design = "cafe-urban";
  const saved = await updateWebsiteEditorContent("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", { expectedRevision: 1, expiresAt: null, content: updated, catalogTemplateId: "cafe-urban" }, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", fixture.getPool);
  assert.equal(saved.content.presentation.design, "cafe-urban");
  assert.equal(fixture.statements.some((sql) => sql.includes("customer_account_categories")), false);
  assert.equal(fixture.statements.at(-1), "COMMIT");
});

test("retired Café & Bakery designs cannot be newly selected", async () => {
  const fixture = editorFixture();
  const upgraded = upgradeCafeWebsiteContent(fixture.content);
  upgraded.presentation.design = "ethiopian-heritage";
  await assert.rejects(
    updateWebsiteEditorContent("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", { expectedRevision: 1, expiresAt: null, content: upgraded }, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", fixture.getPool),
    (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_NOT_SELECTABLE",
  );
  assert.equal(fixture.updateArgs.length, 0);
});

test("stale editor revisions and cross-site media references roll back without updating or recording activity", async () => {
  for (const mode of ["stale", "foreign-media"] as const) {
    const fixture = editorFixture(mode === "stale" ? 2 : 1);
    const content = structuredClone(fixture.content);
    if (mode === "foreign-media") content.hero.imageUrl = pngPath;
    await assert.rejects(updateWebsiteEditorContent("d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b", { expectedRevision: 1, expiresAt: null, content }, "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df", fixture.getPool), (error) => error instanceof ApiError && error.statusCode === 409 || error instanceof ApiError && error.code === "INVALID_MEDIA_REFERENCE");
    assert.equal(fixture.statements.at(-1), "ROLLBACK");
    assert.equal(fixture.statements.some((sql) => sql.startsWith("UPDATE public.websites")), false);
    assert.deepEqual(fixture.actors, []);
  }
});

test("customer editor saves enforce custom-page and gallery entitlements without blocking existing content saves", async () => {
  const v2 = upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and lunch." }));
  const base = upgradeCafeWebsiteContentV2(v2);
  const customerId = "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df";
  const websiteId = "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b";

  async function save(content: unknown, galleryLimit: number | null, advancedDesign = true) {
    const statements: string[] = [];
    const client: DatabaseClient = {
      async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
        statements.push(sql);
        let rows: Record<string, unknown>[] = [];
        if (sql.includes("FROM public.websites AS site") && sql.includes("FOR UPDATE OF site, draft")) rows = [{ id: websiteId, slug: "luna-cafe", status: "active", expires_at: null, updated_at: new Date(), revision: 1, draft_content: base, lifecycle_state: "active" }];
        else if (sql.startsWith("SELECT chosen.plan_key")) rows = values?.[0] === websiteId && values?.[1] === customerId ? [{ plan_key: "free", display_name: "Free", customer_id: customerId, feature_snapshot: Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => [key, key === "custom_pages" ? false : key === "advanced_design" ? advancedDesign : key === "gallery_image_limit" ? galleryLimit : valueType === "boolean" ? true : null])) }] : [];
        else if (sql.includes("customer_plan_entitlement_overrides")) rows = [];
        else if (sql.includes("count(*)::int AS count FROM public.website_products")) rows = [{ count: 0 }];
        else if (sql.includes("count(*)::int AS count FROM public.website_product_categories")) rows = [{ count: 0 }];
        else if (sql.startsWith("UPDATE public.websites")) rows = [{ id: websiteId, slug: "luna-cafe", status: "active", expires_at: null, updated_at: new Date(), revision: null, draft_content: null, lifecycle_state: "active" }];
        else if (sql.startsWith("UPDATE public.website_drafts")) rows = [{ revision: 2 }];
        return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
      }, release() {},
    };
    const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
    return { statements, result: await updateWebsiteEditorContent(websiteId, { expectedRevision: 1, expiresAt: null, content }, customerId, () => pool, customerId) };
  }

  const unchanged = await save(base, 0);
  assert.equal(unchanged.result.revision, 2);

  const withPage = structuredClone(base);
  withPage.pages.push({ id: "story", slug: "story", title: "Story", navLabel: "Story", visibleInNavigation: true, publiclyAccessible: true, sections: [{ id: "story-copy", title: "Our story", body: "A little about us.", visible: true }] });
  await assert.rejects(save(withPage, null).then(({ result }) => result), (error) => error instanceof ApiError && error.code === "PLAN_FEATURE_DISABLED");

  const withDesignChange = structuredClone(base);
  withDesignChange.presentation.design = "cafe-urban";
  await assert.rejects(save(withDesignChange, null, false).then(({ result }) => result), (error) => error instanceof ApiError && error.code === "PLAN_FEATURE_DISABLED");

  const withGalleryImage = structuredClone(base);
  withGalleryImage.gallery = { title: "Gallery", images: [{ id: "gallery-one", imageUrl: "/assets/cafe.jpg", alt: "Cafe interior" }] };
  await assert.rejects(save(withGalleryImage, 0).then(({ result }) => result), (error) => error instanceof ApiError && error.code === "PLAN_LIMIT_REACHED");
});

function customerReviewEditorFixture(options:{ownerMembership?:boolean;selectedReviewIds?:string[]}={}) {
  const ownerId="2f0ddf12-79e1-4b79-b18e-f4bcd937b8df",websiteId="d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b";
  const base=upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({slug:"luna-cafe",businessName:"Luna Cafe",description:"Coffee and lunch."})));
  base.customerReviews.selectedReviewIds=options.selectedReviewIds??[];
  const statements:string[]=[];const params:unknown[][]=[];
  const client:DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string,values?:unknown[]){statements.push(sql);params.push(values??[]);let rows:Record<string,unknown>[]=[];
    if(sql.includes("FOR UPDATE OF site, draft"))rows=[{id:websiteId,slug:"luna-cafe",status:"active",expires_at:null,updated_at:new Date(),revision:1,draft_content:base,lifecycle_state:"active"}];
    else if(sql.includes("FROM public.website_memberships WHERE website_id=$1 AND user_id=$2 AND role='owner'"))rows=options.ownerMembership===false?[]:[{user_id:ownerId}];
    else if(sql.startsWith("SELECT chosen.plan_key"))rows=values?.[0]===websiteId&&values?.[1]===ownerId?[{plan_key:"free",display_name:"Free",customer_id:ownerId,feature_snapshot:Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({key,valueType})=>[key,valueType==="boolean"?true:null]))}]:[];
    else if(sql.includes("customer_plan_entitlement_overrides"))rows=[];
    else if(sql.includes("count(*)::int AS count FROM public.website_products"))rows=[{count:0}];
    else if(sql.includes("count(*)::int AS count FROM public.website_product_categories"))rows=[{count:0}];
    else if(sql.startsWith("SELECT id FROM public.customer_review_library"))rows=(values?.[1] as string[]??[]).map(id=>({id}));
    else if(sql.startsWith("UPDATE public.websites"))rows=[{id:websiteId,slug:"luna-cafe",status:"active",expires_at:null,updated_at:new Date(),revision:null,draft_content:null,lifecycle_state:"active"}];
    else if(sql.startsWith("UPDATE public.website_drafts"))rows=[{revision:2}];
    return {rows,rowCount:rows.length||(!sql.startsWith("SELECT")?1:0)} as unknown as QueryResult<Row>;
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  return {ownerId,websiteId,base,statements,params,getPool:()=>pool};
}

test("website owner can select, update, reorder, and clear reviews without rewriting published snapshots",async()=>{
  const a="ae54c4e5-344a-4e6c-90d3-53e07c5d2901",b="be54c4e5-344a-4e6c-90d3-53e07c5d2902";
  for(const [previousIds,selectedReviewIds] of [[[ ],[a,b]],[[a,b],[b]],[[a,b],[]]] as const){
    const fixture=customerReviewEditorFixture({selectedReviewIds:[...previousIds]});
    const content=structuredClone(fixture.base);content.customerReviews.selectedReviewIds=selectedReviewIds;
    await updateWebsiteEditorContent(fixture.websiteId,{expectedRevision:1,expiresAt:null,content},fixture.ownerId,fixture.getPool,fixture.ownerId,true,true);
    assert.ok(fixture.statements.some(sql=>sql.startsWith("DELETE FROM public.website_customer_review_selections")));
    assert.equal(fixture.statements.filter(sql=>sql.startsWith("INSERT INTO public.website_customer_review_selections")).length,selectedReviewIds.length);
    assert.equal(fixture.statements.some(sql=>sql.includes("website_versions")),false,"draft selection changes leave published snapshots untouched");
    assert.equal(fixture.statements.at(-1),"COMMIT");
  }
});

test("Editor cannot change selections, including by submitting review IDs from their personal library",async()=>{
  for(const reviewIds of [["ae54c4e5-344a-4e6c-90d3-53e07c5d2901"],["be54c4e5-344a-4e6c-90d3-53e07c5d2902"]]){
    const fixture=customerReviewEditorFixture();const content=structuredClone(fixture.base);content.customerReviews.selectedReviewIds=reviewIds;
    await assert.rejects(updateWebsiteEditorContent(fixture.websiteId,{expectedRevision:1,expiresAt:null,content},"8ad88e79-89bc-4a01-a9e5-41ca22eb6df1",fixture.getPool,fixture.ownerId,false,false),(error)=>error instanceof ApiError&&error.statusCode===403&&error.code==="WEBSITE_OWNER_REQUIRED");
    assert.equal(fixture.statements.some(sql=>sql.startsWith("INSERT INTO public.website_customer_review_selections")),false);
    assert.equal(fixture.statements.at(-1),"ROLLBACK");
  }
});

test("Editor can save unrelated content and existing review selections remain unchanged",async()=>{
  const selected="ae54c4e5-344a-4e6c-90d3-53e07c5d2901";const fixture=customerReviewEditorFixture({selectedReviewIds:[selected]});const content=structuredClone(fixture.base);content.businessName="Luna Coffee House";
  const result=await updateWebsiteEditorContent(fixture.websiteId,{expectedRevision:1,expiresAt:null,content},"8ad88e79-89bc-4a01-a9e5-41ca22eb6df1",fixture.getPool,fixture.ownerId,false,false);
  assert.equal(result.content.businessName,"Luna Coffee House");assert.deepEqual(result.content.customerReviews.selectedReviewIds,[selected]);
  assert.equal(fixture.statements.some(sql=>sql.includes("website_customer_review_selections")),false);assert.equal(fixture.statements.at(-1),"COMMIT");
});

test("unassigned websites cannot acquire customer review selections",async()=>{
  const fixture=customerReviewEditorFixture({ownerMembership:false});const content=structuredClone(fixture.base);content.customerReviews.selectedReviewIds=["ae54c4e5-344a-4e6c-90d3-53e07c5d2901"];
  await assert.rejects(updateWebsiteEditorContent(fixture.websiteId,{expectedRevision:1,expiresAt:null,content},fixture.ownerId,fixture.getPool,fixture.ownerId,true,true),(error)=>error instanceof ApiError&&error.statusCode===403&&error.code==="WEBSITE_OWNER_REQUIRED");
  assert.equal(fixture.statements.some(sql=>sql.startsWith("INSERT INTO public.website_customer_review_selections")),false);assert.equal(fixture.statements.at(-1),"ROLLBACK");
});

test("a free draft account uploads within its own image limits, counted across all its websites", async () => {
  const owner = "7c4f0d3e-2b1a-4c5d-8e9f-0a1b2c3d4e5f";
  const website = "d5f16f7b-5cae-41ba-9e8e-cdcf0a41128b";
  const actor = "2f0ddf12-79e1-4b79-b18e-f4bcd937b8df";
  function fakePool(owned: { count: number; bytes: number }) {
    const statements: string[] = [];
    const removed: string[] = [];
    const client: DatabaseClient = {
      async query<Row extends Record<string, unknown> = Record<string, unknown>>(statement: string, values?: unknown[]) {
        statements.push(statement);
        const reply = (rows: unknown[]) => ({ rows, rowCount: rows.length }) as unknown as QueryResult<Row>;
        if (statement === "SELECT id FROM public.websites WHERE id = $1 FOR UPDATE") return reply([{ id: website }]);
        if (statement.startsWith("SELECT COALESCE(sum(size_bytes)")) return reply([{ bytes: 0, count: 0 }]);
        if (statement === "SELECT id FROM public.users WHERE id = $1 FOR UPDATE") { assert.deepEqual(values, [owner]); return reply([{ id: owner }]); }
        if (statement.includes("JOIN public.website_memberships owner")) { assert.deepEqual(values, [owner]); return reply([owned]); }
        if (statement.startsWith("INSERT INTO public.media_assets")) return reply([{ created_at: new Date("2026-01-01T00:00:00.000Z") }]);
        if (statement.startsWith("INSERT INTO public.activity_events") || ["BEGIN", "COMMIT", "ROLLBACK"].includes(statement)) return reply([]);
        throw new Error(`Unexpected upload SQL: ${statement}`);
      }, release() {},
    };
    const storage: MediaStorage = { async write() {}, async read() { return Buffer.alloc(0); }, async remove(key) { removed.push(key); } };
    return { statements, removed, storage, getPool: () => ({ async connect() { return client; }, async end() {} }) as ManagedDatabasePool };
  }
  const MiB = 1024 * 1024;
  const code = (expected: string) => (error: unknown) => error instanceof ApiError && error.statusCode === 413 && error.code === expected;

  const within = fakePool({ count: FREE_DRAFT_MEDIA_LIMITS.maxImages - 1, bytes: 1 * MiB });
  assert.equal((await uploadWebsiteMedia(website, actor, validPng(), within.storage, within.getPool, "photo.png", { freeDraftOwnerId: owner })).mediaType, "image/png");
  assert.equal(within.statements.at(-1), "COMMIT");

  const full = fakePool({ count: FREE_DRAFT_MEDIA_LIMITS.maxImages, bytes: 1 * MiB });
  await assert.rejects(uploadWebsiteMedia(website, actor, validPng(), full.storage, full.getPool, "photo.png", { freeDraftOwnerId: owner }), code("FREE_IMAGE_LIMIT_REACHED"));
  assert.equal(full.removed.length, 1, "the stored file is discarded when the limit refuses it");

  const noRoom = fakePool({ count: 3, bytes: FREE_DRAFT_MEDIA_LIMITS.maxTotalBytes });
  await assert.rejects(uploadWebsiteMedia(website, actor, validPng(), noRoom.storage, noRoom.getPool, "photo.png", { freeDraftOwnerId: owner }), code("FREE_STORAGE_LIMIT_REACHED"));

  const big = Buffer.concat([validPng(), Buffer.alloc(FREE_DRAFT_MEDIA_LIMITS.maxFileBytes)]);
  const unused = fakePool({ count: 0, bytes: 0 });
  await assert.rejects(uploadWebsiteMedia(website, actor, big, unused.storage, unused.getPool, "big.png", { freeDraftOwnerId: owner }), code("FREE_IMAGE_TOO_LARGE"));
  assert.deepEqual(unused.statements, [], "an image that is too large is refused before anything is stored");

  const paid = fakePool({ count: 500, bytes: 500 * MiB });
  await uploadWebsiteMedia(website, actor, validPng(), paid.storage, paid.getPool);
  assert.ok(!paid.statements.some((statement) => statement.includes("JOIN public.website_memberships owner")), "paid plans and trials keep the per-website limits only");
});
