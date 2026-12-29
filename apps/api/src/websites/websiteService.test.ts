import assert from "node:assert/strict";
import { test } from "node:test";
import type { QueryResult } from "pg";
import { createInitialCafeTemplateDefaults, createInitialCafeWebsiteContent, GeneratedTemplateDesignConfigSchema, normalizeGeneratedTemplateDesignConfig, UpdateWebsiteStatusInputSchema, type CafeTemplateDesignId } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { assertCustomerWebsiteEntitlement } from "../customers/customerService.js";
import {
  createWebsite,
  listWebsites,
  updateWebsiteSettings,
  updateWebsiteStatus,
} from "./websiteService.js";

const actorId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const websiteId = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d";
const now = new Date("2026-11-08T08:00:00.000Z");
function testPng(): Buffer {
  const chunk = (name: string, payload: Buffer) => { const part = Buffer.alloc(12 + payload.length); part.writeUInt32BE(payload.length, 0); part.write(name, 4, "ascii"); payload.copy(part, 8); return part; };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header), chunk("IDAT", Buffer.from([0])), chunk("IEND", Buffer.alloc(0))]);
}

function makePool(options: { existing?: boolean; missingDraft?: boolean; duplicate?: boolean; failOwnerMembership?: boolean; masterContent?: unknown; defaultMediaId?: string; defaultMediaBytes?: Buffer; hiddenTemplateId?: string; generatedDesignConfig?: unknown; generatedContentConfig?: unknown; generatedStatus?: string; generatedVisible?: boolean; lifecycleExpiry?: Date } = {}) {
  const events: string[] = [];
  const sqlCalls: Array<{ sql: string; values?: unknown[] }> = [];
  const state: {
    website?: { id: string; slug: string; status: "active" | "suspended"; expires_at: Date | null; created_at: Date; updated_at: Date };
    content?: Record<string, unknown>;
    revision: number;
    activity: string[];
    activityActors: string[];
    draftTemplate: { key: string; version: string } | undefined;
    generatedDesignConfig?: unknown;
  } = { revision: options.existing && !options.missingDraft ? 2 : 0, activity: [], activityActors: [], draftTemplate: undefined };
  if (options.existing || options.missingDraft) {
    state.website = { id: websiteId, slug: "luna-cafe", status: "active", expires_at: null, created_at: now, updated_at: now };
  }
  if (options.existing && !options.missingDraft) {
    state.content = { slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera.", seo: { title: "Luna Cafe", description: "Coffee and injera." } };
  }

  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      sqlCalls.push({ sql, values });
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql);
        return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("BEGIN ISOLATION LEVEL")) {
        events.push(sql);
        return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.websites")) {
        if (options.duplicate) {
          throw Object.assign(new Error("unique violation"), { code: "23505", constraint: "websites_slug_key" });
        }
        const [id, slug, expiresAt] = values as [string, string, string | null];
        state.website = { id, slug, status: "active", expires_at: expiresAt ? new Date(expiresAt) : null, created_at: now, updated_at: now };
        return { rows: [state.website], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.customer_account_categories")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT id FROM public.users WHERE id = $1 AND platform_role = 'client'")) {
        return { rows: [{ id: values?.[0] }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT subscription_expires_at")) return { rows: options.lifecycleExpiry ? [{ subscription_expires_at: options.lifecycleExpiry }] : [], rowCount: options.lifecycleExpiry ? 1 : 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT is_visible FROM public.platform_template_visibility")) return { rows: values?.[0] === options.hiddenTemplateId ? [{ is_visible: false }] : [{ is_visible: true }], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.includes("FROM public.generated_cafe_templates AS template")) return options.generatedDesignConfig ? { rows: [{ design_config: options.generatedDesignConfig, content_config: options.generatedContentConfig ?? null, status: options.generatedStatus ?? "draft", is_visible: options.generatedVisible ?? true }], rowCount: 1 } as unknown as QueryResult<Row> : { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT template_id,content,revision,updated_at FROM public.platform_template_defaults")) {
        return options.masterContent === undefined ? { rows: [], rowCount: 0 } as unknown as QueryResult<Row> : { rows: [{ template_id: values?.[0], content: options.masterContent, revision: 1, updated_at: now }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT storage_key,media_type,provider,cloudinary_public_id,cloudinary_version,cloudinary_format FROM public.platform_template_media")) {
        return options.defaultMediaId === values?.[1] ? { rows: [{ storage_key: `${options.defaultMediaId}.png`, media_type: "image/png" }], rowCount: 1 } as unknown as QueryResult<Row> : { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.media_assets")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      if (sql.startsWith("INSERT INTO public.website_drafts")) {
        state.content = JSON.parse(String(values?.[1])) as Record<string, unknown>;
        state.generatedDesignConfig = values?.[5] == null ? null : JSON.parse(String(values[5]));
        state.revision = 1;
        state.draftTemplate = { key: String(values?.[3]), version: String(values?.[4]) };
        return { rows: [{ revision: 1, updated_at: now }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.website_memberships")) {
        if (options.failOwnerMembership) throw new Error("membership insert failed");
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("INSERT INTO public.activity_events")) {
        state.activity.push(String(values?.[3]));
        state.activityActors.push(String(values?.[2]));
        return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT id, slug, status, expires_at, created_at, updated_at")) {
        if (!state.website || values?.[0] !== state.website.id) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        return { rows: [{ ...state.website, lifecycle_state: state.website.status === "suspended" ? "suspended" : state.website.expires_at && state.website.expires_at <= now ? "expired" : "active" }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT revision, content FROM public.website_drafts")) {
        return state.content ? { rows: [{ revision: state.revision, content: state.content }], rowCount: 1 } as unknown as QueryResult<Row> : { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT site.id, site.slug, site.status")) {
        if (!state.website || values?.[0] !== state.website.id) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        return {
          rows: [{
            ...state.website,
            business_name: state.content?.businessName,
            revision: state.revision,
            draft_content: state.content,
          }],
          rowCount: 1,
        } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.websites\n       SET expires_at")) {
        if (!state.website) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        state.website.expires_at = values?.[1] ? new Date(String(values[1])) : null;
        state.website.updated_at = now;
        return { rows: [{ status: state.website.status, expires_at: state.website.expires_at, updated_at: now }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.website_drafts")) {
        if (Number(values?.[1]) !== state.revision) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        state.content = JSON.parse(String(values?.[2])) as Record<string, unknown>;
        state.revision += 1;
        return { rows: [{ revision: state.revision, updated_at: now }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("UPDATE public.websites SET status")) {
        if (!state.website) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
        state.website.status = String(values?.[1]) as "active" | "suspended";
        state.website.updated_at = now;
        return { rows: [{ ...state.website, updated_at: now, lifecycle_state: state.website.status === "suspended" ? "suspended" : state.website.expires_at && state.website.expires_at <= now ? "expired" : "active" }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { pool, events, sqlCalls, state, getPool: () => pool };
}

test("admin website creation atomically creates an unassigned draft and activity event without a customer account", async () => {
  const fake = makePool();
  const result = await createWebsite({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." }, actorId, fake.getPool);
  assert.equal(result.slug, "luna-cafe");
  assert.equal(result.businessName, "Luna Cafe");
  assert.equal(result.revision, 1);
  assert.equal(result.seoTitle, "Luna Cafe | Specialty Ethiopian Coffee & Morning Plates");
  assert.equal(fake.state.draftTemplate?.key, "cafe");
  assert.equal(fake.state.draftTemplate?.version, "3");
  assert.equal(fake.state.content?.templateId, "cafe");
  assert.equal(fake.state.content?.templateVersion, "3");
  const createdContent = fake.state.content as { menu: { categories: { items: { featured: boolean }[] }[] }; gallery: { images: unknown[] }; contact: { phone: string } };
  assert.equal(createdContent.menu.categories.length, 3);
  assert.equal(createdContent.menu.categories.flatMap((category) => category.items).filter((item) => item.featured).length, 3);
  assert.equal(createdContent.gallery.images.length, 3);
  assert.equal(createdContent.contact.phone, "+1 202 555 0100");
  assert.deepEqual(fake.events, ["BEGIN", "COMMIT"]);
  assert.deepEqual(fake.state.activity, ["website.created"]);
  assert.deepEqual(fake.sqlCalls.filter(({ sql }) => sql.startsWith("INSERT INTO public.")).map(({ sql }) => sql.match(/INSERT INTO public\.(\w+)/u)?.[1]), ["websites", "website_drafts", "activity_events"]);
  assert.equal(fake.sqlCalls.some(({ sql }) => sql.startsWith("INSERT INTO public.users") || sql.startsWith("INSERT INTO public.website_memberships")), false);
});

test("all selectable built-in designs copy the matching latest template defaults into independent website content", async () => {
  const ids: CafeTemplateDesignId[] = ["modern-editorial", "cafe-urban", "cafe-heritage"];
  for (const templateId of ids) {
    const master = createInitialCafeTemplateDefaults(templateId);
    master.hero.title = `Latest ${templateId} master heading`;
    const fake = makePool({ masterContent: master });
    const result = await createWebsite({ slug: `site-${templateId}`, businessName: "A New Cafe", description: "New business description", templateId }, actorId, fake.getPool);
    assert.equal(result.templateId, templateId);
    assert.equal(fake.state.content?.presentation && (fake.state.content.presentation as { design: string }).design, templateId);
    assert.equal((fake.state.content?.hero as { title: string }).title, `Latest ${templateId} master heading`);
    assert.equal(fake.state.content?.slug, `site-${templateId}`);
    assert.equal(fake.state.content?.businessName, "A New Cafe");
  }
});

test("visible generated design is copied into a website-owned snapshot at creation", async () => {
  const config = GeneratedTemplateDesignConfigSchema.parse({ palette:{primary:"#1e3a2f",secondary:"#9a6b3b",background:"#faf9f6",surface:"#ffffff",text:"#1c1b18",mutedText:"#66665c",accent:"#b8834a",border:"#ded8ce"},typography:{preset:"editorial-serif",scale:"balanced",headingWeight:"medium"},globalStyle:{mode:"light",tone:"editorial",density:"balanced",sectionSpacing:"comfortable",contentWidth:"standard"},header:{alignment:"left",surface:"solid",navigationStyle:"underline"},hero:{layout:"split",imagePosition:"right",textAlignment:"left",overlay:"soft"},menu:{presentation:"editorial",columns:2,priceAlignment:"trailing",imagePlacement:"top",categoryNavigation:"tabs"},about:{layout:"split",imagePosition:"left",textAlignment:"left"},gallery:{presentation:"grid",columns:3,imageShape:"landscape"},contact:{layout:"split",alignment:"left",mapAction:"button"},footer:{presentation:"minimal",divider:"solid"},cards:{style:"soft",radius:"rounded"},responsive:{breakpoint:"standard",mobileNavigation:"drawer",mobileHeroOrder:"content-first",mobileMenuColumns:1}});
  const fake = makePool({ generatedDesignConfig: config });
  await createWebsite({ slug:"generated-cafe",businessName:"Generated Cafe",description:"Generated design",generatedTemplateId:"generated-test-design-1234" }, actorId, fake.getPool);
  assert.deepEqual(fake.state.generatedDesignConfig, config);
  assert.notEqual(fake.state.generatedDesignConfig, config);
  assert.match(fake.sqlCalls.find(({ sql }) => sql.startsWith("INSERT INTO public.website_drafts"))?.sql ?? "", /generated_design_config/u);
});

test("generated website creation copies saved v3 content and resolves legacy visual configuration", async () => {
  const raw = { palette:{primary:"#1e3a2f",secondary:"#9a6b3b",background:"#faf9f6",surface:"#ffffff",text:"#1c1b18",mutedText:"#66665c",accent:"#b8834a",border:"#ded8ce"},typography:{preset:"editorial-serif",scale:"balanced",headingWeight:"medium"},globalStyle:{mode:"light",tone:"editorial",density:"balanced",sectionSpacing:"comfortable",contentWidth:"standard"},header:{alignment:"left",surface:"solid",navigationStyle:"underline"},hero:{layout:"split",imagePosition:"right",textAlignment:"left",overlay:"soft"},menu:{presentation:"cards",columns:2,priceAlignment:"trailing"},about:{layout:"split",imagePosition:"left",textAlignment:"left"},gallery:{presentation:"grid",columns:3,imageShape:"landscape"},contact:{layout:"split",alignment:"left",mapAction:"button"},footer:{presentation:"minimal",divider:"solid"},cards:{style:"soft",radius:"rounded"},responsive:{breakpoint:"standard",mobileNavigation:"drawer",mobileHeroOrder:"content-first",mobileMenuColumns:1}};
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse(raw).success, false, "strict parsing rejects the supported legacy menu representation before normalization");
  assert.equal(normalizeGeneratedTemplateDesignConfig(raw).menu.presentation, "image-card");
  const content = createInitialCafeTemplateDefaults("modern-editorial");
  content.businessName = "Saved Generated Defaults";
  content.menu!.title = "Saved template menu heading";
  content.menu!.categories = [{ id: "saved-coffee", name: "Saved Coffee", type: "food", items: [{ id: "saved-latte", name: "Saved Latte", price: { amount: 180, currency: "ETB" }, description: "Saved menu item", featured: false }] }];
  const fake = makePool({ generatedDesignConfig: raw, generatedContentConfig: content });
  await createWebsite({ slug: "generated-content", businessName: "New Cafe", description: "New site", generatedTemplateId: "generated-test-design-1234" }, actorId, fake.getPool);
  assert.equal(fake.state.content?.businessName, "New Cafe");
  assert.equal((fake.state.content?.menu as { title: string }).title, "Saved template menu heading");
  assert.equal(((fake.state.content?.menu as { categories: Array<{ items: Array<{ name: string }> }> }).categories[0]?.items[0]?.name), "Saved Latte");
  assert.notEqual(fake.state.content, content, "the new website owns a copy of generated template content");
  (fake.state.content?.menu as { title: string }).title = "Website-only menu heading";
  assert.equal(content.menu?.title, "Saved template menu heading", "editing the website draft cannot mutate platform defaults");
  assert.equal((fake.state.generatedDesignConfig as { menu: { imagePlacement: string } }).menu.imagePlacement, "top");
});

test("hidden or archived generated designs cannot be selected for new websites", async () => {
  const config = GeneratedTemplateDesignConfigSchema.parse({ palette:{primary:"#1e3a2f",secondary:"#9a6b3b",background:"#faf9f6",surface:"#ffffff",text:"#1c1b18",mutedText:"#66665c",accent:"#b8834a",border:"#ded8ce"},typography:{preset:"editorial-serif",scale:"balanced",headingWeight:"medium"},globalStyle:{mode:"light",tone:"editorial",density:"balanced",sectionSpacing:"comfortable",contentWidth:"standard"},header:{alignment:"left",surface:"solid",navigationStyle:"underline"},hero:{layout:"split",imagePosition:"right",textAlignment:"left",overlay:"soft"},menu:{presentation:"editorial",columns:2,priceAlignment:"trailing",imagePlacement:"top",categoryNavigation:"tabs"},about:{layout:"split",imagePosition:"left",textAlignment:"left"},gallery:{presentation:"grid",columns:3,imageShape:"landscape"},contact:{layout:"split",alignment:"left",mapAction:"button"},footer:{presentation:"minimal",divider:"solid"},cards:{style:"soft",radius:"rounded"},responsive:{breakpoint:"standard",mobileNavigation:"drawer",mobileHeroOrder:"content-first",mobileMenuColumns:1}});
  for (const options of [{ generatedVisible: false }, { generatedStatus: "archived" }]) {
    const fake = makePool({ generatedDesignConfig: config, ...options });
    await assert.rejects(createWebsite({ slug:"blocked-generated",businessName:"Generated Cafe",description:"Design",generatedTemplateId:"generated-test-design-1234" }, actorId, fake.getPool), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_HIDDEN");
    assert.equal(fake.state.website, undefined);
    assert.ok(fake.events.includes("ROLLBACK"));
  }
});

test("hidden template selections are rejected for new websites without changing existing site data", async () => {
  const fake = makePool({ hiddenTemplateId: "modern-editorial" });
  await assert.rejects(createWebsite({ slug: "hidden-template", businessName: "Hidden Cafe", description: "A cafe", templateId: "modern-editorial" }, actorId, fake.getPool), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_HIDDEN");
  assert.equal(fake.state.website, undefined);
  assert.ok(fake.events.includes("ROLLBACK"));
  assert.ok(!fake.events.includes("COMMIT"));
});

test("new website content is a one-time snapshot of mutable master defaults", async () => {
  const master = createInitialCafeTemplateDefaults("modern-editorial");
  master.hero.title = "Original Noir heading";
  const fake = makePool({ masterContent: master });
  await createWebsite({ slug: "noir-a", businessName: "Cafe A", description: "Cafe A description", templateId: "modern-editorial" }, actorId, fake.getPool);
  const websiteA = structuredClone(fake.state.content);
  master.hero.title = "Updated Noir heading";
  await createWebsite({ slug: "noir-b", businessName: "Cafe B", description: "Cafe B description", templateId: "modern-editorial" }, actorId, fake.getPool);
  const websiteB = structuredClone(fake.state.content);
  assert.equal((websiteA?.hero as { title: string }).title, "Original Noir heading");
  assert.equal((websiteB?.hero as { title: string }).title, "Updated Noir heading");
  (websiteA as { hero: { title: string } }).hero.title = "Edited website A";
  assert.equal(master.hero.title, "Updated Noir heading");
  assert.equal((websiteB?.hero as { title: string }).title, "Updated Noir heading");
});

test("template-studio designs start from the template sample when no defaults were saved", async () => {
  const fake = makePool({});
  await createWebsite({ slug: "crumb-new", businessName: "Mimi Bakery", description: "Fresh bread daily", templateId: "butter-crumb" }, actorId, fake.getPool);
  const sample = createInitialCafeTemplateDefaults("butter-crumb");
  const created = fake.state.content as { businessName: string; slug: string; menu?: { categories: { items: unknown[] }[] }; presentation: { design: string } };
  assert.equal(created.businessName, "Mimi Bakery");
  assert.equal(created.slug, "crumb-new");
  assert.equal(created.presentation.design, "butter-crumb");
  assert.deepEqual(created.menu?.categories.map((category) => category.items.length), sample.menu?.categories.map((category) => category.items.length));
});

test("saving new template defaults never changes websites that already exist", async () => {
  const master = createInitialCafeTemplateDefaults("cafe-heritage");
  const fake = makePool({ masterContent: master });
  await createWebsite({ slug: "heritage-a", businessName: "Cafe A", description: "Cafe A description", templateId: "cafe-heritage" }, actorId, fake.getPool);
  const existing = fake.state.content as unknown as { menu: { categories: { name: string; items: { name: string }[] }[] } };
  const before = JSON.stringify(existing);
  master.menu!.categories[0]!.name = "Renamed by admin";
  master.menu!.categories[0]!.items.splice(0, 1);
  assert.equal(JSON.stringify(existing), before);
  assert.notEqual(existing.menu.categories[0]!.name, "Renamed by admin");
});

test("invalid persisted template defaults fail closed and roll back website creation", async () => {
  const invalid = { ...createInitialCafeTemplateDefaults("modern-editorial"), presentation: { ...createInitialCafeTemplateDefaults("modern-editorial").presentation, design: "cafe-urban" } };
  const fake = makePool({ masterContent: invalid });
  await assert.rejects(createWebsite({ slug: "invalid-template", businessName: "Invalid", description: "Invalid defaults", templateId: "modern-editorial" }, actorId, fake.getPool), (error: unknown) => error instanceof ApiError && error.code === "TEMPLATE_DEFAULTS_INVALID");
  assert.ok(fake.events.includes("ROLLBACK"));
  assert.ok(!fake.events.includes("COMMIT"));
});

test("template media is copied into website-owned storage and references", async () => {
  const sourceId = "2eb130e2-ff5f-46ac-951f-503643b54c8b";
  const defaults = createInitialCafeTemplateDefaults("modern-editorial");
  defaults.hero.imageUrl = `/media/${sourceId}`;
  const fake = makePool({ masterContent: defaults, defaultMediaId: sourceId });
  const pngBytes = testPng();
  const sourceObjects = new Map([[`${sourceId}.png`, pngBytes]]);
  const websiteObjects = new Map<string, Buffer>();
  const templateStorage = { async read(key: string) { const bytes = sourceObjects.get(key); if (!bytes) throw Object.assign(new Error("missing"), { code: "ENOENT" }); return bytes; }, async write(key: string, bytes: Buffer) { sourceObjects.set(key, bytes); }, async remove(key: string) { sourceObjects.delete(key); } };
  const websiteStorage = { async read(key: string) { return websiteObjects.get(key)!; }, async write(key: string, bytes: Buffer) { websiteObjects.set(key, bytes); }, async remove(key: string) { websiteObjects.delete(key); } };
  await createWebsite({ slug: "noir-with-image", businessName: "Noir Cafe", description: "A new cafe", templateId: "modern-editorial" }, actorId, fake.getPool, undefined, undefined, undefined, undefined, undefined, { templateStorage, websiteStorage });
  const copiedUrl = (fake.state.content?.hero as { imageUrl: string }).imageUrl;
  assert.match(copiedUrl, /^\/media\/(?!2eb130e2-ff5f-46ac-951f-503643b54c8b)[0-9a-f-]{36}$/u);
  assert.equal(websiteObjects.size, 1);
  sourceObjects.delete(`${sourceId}.png`);
  assert.equal(websiteObjects.size, 1);
});

test("generated-template media is copied into website-owned storage and remains independent", async () => {
  const generatedTemplateId = "generated-cafe-media-1234";
  const sourceId = "3eb130e2-ff5f-46ac-951f-503643b54c8b";
  const design = GeneratedTemplateDesignConfigSchema.parse({ palette:{primary:"#1e3a2f",secondary:"#9a6b3b",background:"#faf9f6",surface:"#ffffff",text:"#1c1b18",mutedText:"#66665c",accent:"#b8834a",border:"#ded8ce"},typography:{preset:"editorial-serif",scale:"balanced",headingWeight:"medium"},globalStyle:{mode:"light",tone:"editorial",density:"balanced",sectionSpacing:"comfortable",contentWidth:"standard"},header:{alignment:"left",surface:"solid",navigationStyle:"underline"},hero:{layout:"split",imagePosition:"right",textAlignment:"left",overlay:"soft"},menu:{presentation:"editorial",columns:2,priceAlignment:"trailing",imagePlacement:"top",categoryNavigation:"tabs"},about:{layout:"split",imagePosition:"left",textAlignment:"left"},gallery:{presentation:"grid",columns:3,imageShape:"landscape"},contact:{layout:"split",alignment:"left",mapAction:"button"},footer:{presentation:"minimal",divider:"solid"},cards:{style:"soft",radius:"rounded"},responsive:{breakpoint:"standard",mobileNavigation:"drawer",mobileHeroOrder:"content-first",mobileMenuColumns:1}});
  const defaults = createInitialCafeTemplateDefaults("modern-editorial");
  defaults.hero.imageUrl = `/media/${sourceId}`;
  const fake = makePool({ generatedDesignConfig: design, generatedContentConfig: defaults, defaultMediaId: sourceId });
  const sourceObjects = new Map([[`${sourceId}.png`, testPng()]]);
  const websiteObjects = new Map<string, Buffer>();
  const templateStorage = { async read(key: string) { const bytes = sourceObjects.get(key); if (!bytes) throw Object.assign(new Error("missing"), { code: "ENOENT" }); return bytes; }, async write(key: string, bytes: Buffer) { sourceObjects.set(key, bytes); }, async remove(key: string) { sourceObjects.delete(key); } };
  const websiteStorage = { async read(key: string) { return websiteObjects.get(key)!; }, async write(key: string, bytes: Buffer) { websiteObjects.set(key, bytes); }, async remove(key: string) { websiteObjects.delete(key); } };
  await createWebsite({ slug: "generated-with-image", businessName: "Generated Cafe", description: "A generated café", generatedTemplateId }, actorId, fake.getPool, undefined, undefined, undefined, undefined, undefined, { templateStorage, websiteStorage });
  const copiedUrl = (fake.state.content?.hero as { imageUrl: string }).imageUrl;
  assert.match(copiedUrl, /^\/media\/(?!3eb130e2-ff5f-46ac-951f-503643b54c8b)[0-9a-f-]{36}$/u);
  assert.equal(websiteObjects.size, 1);
  const sourceLookup = fake.sqlCalls.find(({ sql }) => sql.startsWith("SELECT storage_key,media_type,provider,cloudinary_public_id,cloudinary_version,cloudinary_format FROM public.platform_template_media"));
  assert.deepEqual(sourceLookup?.values, [generatedTemplateId, sourceId]);
  sourceObjects.delete(`${sourceId}.png`);
  assert.equal(websiteObjects.size, 1);
});

test("duplicate website slug returns a field-safe conflict and rolls back", async () => {
  const fake = makePool({ duplicate: true });
  await assert.rejects(
    createWebsite({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." }, actorId, fake.getPool),
    (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_SLUG_TAKEN" && error.statusCode === 409,
  );
  assert.deepEqual(fake.events, ["BEGIN", "ROLLBACK"]);
});

test("customer website ownership is created in the same transaction after the initial draft", async () => {
  const fake = makePool();
  let entitlementChecked = false;
  let entitlementCheckCallIndex = -1;
  await createWebsite({ slug: "owner-cafe", businessName: "Owner Cafe", description: "A customer website." }, actorId, fake.getPool, actorId, async (_transaction, customerId) => { entitlementCheckCallIndex = fake.sqlCalls.length; entitlementChecked = customerId === actorId; });
  assert.equal(entitlementChecked, true);
  assert.deepEqual(fake.sqlCalls.filter(({ sql }) => sql.startsWith("INSERT INTO public.")).map(({ sql }) => sql.match(/INSERT INTO public\.(\w+)/u)?.[1]), ["customer_account_categories", "websites", "website_drafts", "website_memberships", "activity_events"]);
  assert.match(fake.sqlCalls.find(({ sql }) => sql.startsWith("INSERT INTO public.customer_account_categories"))!.sql, /ON CONFLICT \(customer_id\) DO NOTHING/u, "legacy account pricing category is only initialized once");
  assert.deepEqual(fake.events, ["BEGIN", "COMMIT"]);
  const accountLock = fake.sqlCalls.findIndex(({ sql }) => sql.includes("FROM public.users WHERE id = $1 AND platform_role = 'client' AND is_active = true FOR UPDATE"));
  assert.ok(accountLock >= 0, "the customer account row is locked");
  assert.ok(accountLock < entitlementCheckCallIndex, "the same-customer lock serializes limit checks before the creation transaction can insert");
});

test("one customer can create all supported website types while the legacy billing category remains first-write only", async () => {
  const fake = makePool();
  const cases = [
    { slug: "account-cafe", businessName: "Account Cafe", description: "Coffee and pastry.", templateId: "modern-editorial" as const },
    { slug: "account-restaurant", businessName: "Account Restaurant", description: "A restaurant.", catalogTemplateId: "restaurant-heritage" },
    { slug: "account-personal", businessName: "Account Portfolio", description: "A personal site.", catalogTemplateId: "personal-portfolio" },
    { slug: "account-shop", businessName: "Account Shop", description: "Products online.", catalogTemplateId: "ecommerce-brutalist" },
  ];
  for (const input of cases) {
    const result = await createWebsite(input, actorId, fake.getPool, actorId, async () => {});
    assert.equal(result.slug, input.slug);
  }
  assert.equal(fake.sqlCalls.filter(({ sql }) => sql.startsWith("INSERT INTO public.websites")).length, 4);
  const pricingCategories = fake.sqlCalls.filter(({ sql }) => sql.startsWith("INSERT INTO public.customer_account_categories"));
  assert.equal(pricingCategories.length, 4, "initialization is attempted for each site but existing billing category wins via ON CONFLICT DO NOTHING");
  assert.deepEqual(pricingCategories.map(({ values }) => values?.[1]), ["cafe-bakery", "restaurant", "personal", "e-commerce"]);
  assert.equal(fake.sqlCalls.some(({ sql }) => sql.includes("FROM public.customer_account_categories")), false, "website creation never reads the billing category to gate website choices");
  assert.ok(pricingCategories.every(({ sql }) => /ON CONFLICT \(customer_id\) DO NOTHING/u.test(sql)));
});

test("additional customer websites keep website expiry independent of account subscription expiry", async () => {
  const expiry = new Date("2027-11-21T23:59:59.999Z");
  const fake = makePool({ lifecycleExpiry: expiry });
  const result = await createWebsite({ slug: "owner-second-site", businessName: "Second Site", description: "A second customer website." }, actorId, fake.getPool, actorId, async () => {});
  assert.equal(result.expiresAt, null);
  assert.equal(fake.state.website?.expires_at, null);
  assert.equal(fake.sqlCalls.some(({sql})=>sql.startsWith("SELECT subscription_expires_at")),false);
});

test("retrying a completed matching customer website request returns its original owned draft", async () => {
  const fake = makePool({ existing: true });
  let finalized = false;
  const result = await createWebsite(
    { slug: "different-retry-value", businessName: "Changed retry", description: "Must not replace the first site." },
    actorId,
    fake.getPool,
    actorId,
    async () => websiteId,
    async () => { finalized = true; },
  );
  assert.equal(result.id, websiteId);
  assert.equal(result.slug, "luna-cafe");
  assert.equal(finalized, false);
  assert.equal(fake.sqlCalls.some(({ sql }) => sql.startsWith("INSERT INTO public.websites")), false);
  assert.deepEqual(fake.events, ["BEGIN", "COMMIT"]);
});

test("customer creation transforms the cafe draft and finalizes onboarding within the ownership transaction", async () => {
  const fake = makePool();
  const calls: string[] = [];
  const result = await createWebsite(
    { slug: "welcome-cafe", businessName: "Welcome Cafe", description: "Coffee and injera." },
    actorId,
    fake.getPool,
    actorId,
    async () => { calls.push("entitlement"); },
    async (_transaction, customerId, createdWebsiteId) => {
      assert.equal(customerId, actorId);
      assert.equal(createdWebsiteId, fake.state.website?.id);
      calls.push("onboarding-complete");
    },
    (initialContent) => ({ ...initialContent, contact: { ...((initialContent as { contact?: object }).contact || {}), phone: "+251 911 222 333" } }),
  );
  assert.equal((fake.state.content?.contact as { phone: string }).phone, "+251 911 222 333");
  assert.deepEqual(calls, ["entitlement", "onboarding-complete"]);
  assert.deepEqual(fake.events, ["BEGIN", "COMMIT"]);
});

test("owner membership failure rolls back customer website creation", async () => {
  const fake = makePool({ failOwnerMembership: true });
  await assert.rejects(createWebsite({ slug: "owner-cafe", businessName: "Owner Cafe", description: "A customer website." }, actorId, fake.getPool, actorId, async () => {}), /membership insert failed/u);
  assert.deepEqual(fake.events, ["BEGIN", "ROLLBACK"]);
});

test("customer website creation fails closed without an entitlement policy", async () => {
  const fake = makePool();
  await assert.rejects(createWebsite({ slug: "owner-cafe", businessName: "Owner Cafe", description: "A customer website." }, actorId, fake.getPool, actorId), (error: unknown) => error instanceof ApiError && error.code === "ENTITLEMENT_POLICY_UNAVAILABLE");
  assert.deepEqual(fake.events, []);
});

test("a denied customer website limit rolls back before any website records are inserted", async () => {
  const fake = makePool();
  await assert.rejects(
    createWebsite({ slug: "at-limit", businessName: "At Limit Cafe", description: "A customer website." }, actorId, fake.getPool, actorId, async () => {
      throw new ApiError(403, "WEBSITE_LIMIT_REACHED", "This account has reached its current plan website limit.");
    }),
    (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_LIMIT_REACHED",
  );
  assert.deepEqual(fake.events, ["BEGIN", "ROLLBACK"]);
  assert.equal(fake.sqlCalls.some(({ sql }) => /^INSERT INTO public\.(websites|website_drafts|website_memberships|activity_events)/u.test(sql)), false);
});

test("concurrent customer website creations serialize on the customer row before counting", async () => {
  let committedOwnerWebsites = 0;
  let lockTail = Promise.resolve();
  let insertedWebsiteCount = 0;
  const countsSeen: number[] = [];
  const pool = {
    async connect() {
      let releaseLock: (() => void) | undefined;
      let createdOwnerWebsite = false;
      return {
        async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
          if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
            if (sql === "COMMIT" && createdOwnerWebsite) committedOwnerWebsites += 1;
            if (sql !== "BEGIN") { releaseLock?.(); releaseLock = undefined; }
            return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          }
          if (sql.includes("FROM public.users WHERE id = $1 AND platform_role = 'client' AND is_active = true FOR UPDATE")) {
            const prior = lockTail;
            let release!: () => void;
            lockTail = new Promise<void>((resolve) => { release = resolve; });
            await prior;
            releaseLock = release;
            return { rows: [{ id: values?.[0] }], rowCount: 1 } as unknown as QueryResult<Row>;
          }
          if (sql.includes("FROM public.customer_plan_assignments")) return { rows: [{ plan_key: "basic", display_name: "Basic" }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.includes("FROM public.customer_subscriptions subscription") || sql.includes("FROM public.customer_lifecycles lifecycle")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          if (sql.includes("FROM public.customer_plan_entitlements")) return { rows: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ feature_key: key, value: key === "website_limit" ? 1 : valueType === "boolean" ? false : null })), rowCount: PLAN_ENTITLEMENT_FEATURES.length } as unknown as QueryResult<Row>;
          if (sql.includes("FROM public.customer_plan_entitlement_overrides")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          if (sql.includes("SELECT count(*)::int AS owned_count")) countsSeen.push(committedOwnerWebsites);
          if (sql.includes("SELECT count(*)::int AS owned_count")) return { rows: [{ owned_count: committedOwnerWebsites }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("INSERT INTO public.websites")) {
            insertedWebsiteCount += 1;
            return { rows: [{ id: String(values?.[0]), slug: String(values?.[1]), status: "active", expires_at: null, created_at: now, updated_at: now }], rowCount: 1 } as unknown as QueryResult<Row>;
          }
          if (sql.startsWith("SELECT is_visible FROM public.platform_template_visibility")) return { rows: [{ is_visible: true }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.includes("FROM public.customer_account_categories")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          if (sql.startsWith("INSERT INTO public.customer_account_categories")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("SELECT template_id,content,revision,updated_at FROM public.platform_template_defaults")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
          if (sql.startsWith("INSERT INTO public.website_drafts")) return { rows: [{ revision: 1, updated_at: now }], rowCount: 1 } as unknown as QueryResult<Row>;
          if (sql.startsWith("INSERT INTO public.website_memberships")) { createdOwnerWebsite = true; return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>; }
          if (sql.startsWith("INSERT INTO public.activity_events")) return { rows: [], rowCount: 1 } as unknown as QueryResult<Row>;
          throw new Error(`Unexpected concurrency test SQL: ${sql}`);
        },
        release() { releaseLock?.(); },
      };
    },
  } as unknown as ManagedDatabasePool;
  const create = (slug: string) => createWebsite({ slug, businessName: "Cafe", description: "A customer website." }, actorId, () => pool, actorId, (tx, customerId) => assertCustomerWebsiteEntitlement(tx, customerId));
  const results = await Promise.allSettled([create("first-site"), create("second-site")]);
  // Website count is not an account entitlement: each website is billed separately, so both succeed.
  assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled"]);
  assert.deepEqual(countsSeen, [0, 1], "the second creation waits for the first to commit before counting");
  assert.equal(insertedWebsiteCount, 2);
  assert.equal(committedOwnerWebsites, 2);
});

test("long business descriptions remain valid while generated SEO text stays within its limit", async () => {
  const fake = makePool();
  const description = "A".repeat(1500);
  const result = await createWebsite({ slug: "long-description", businessName: "Long Description Cafe", description }, actorId, fake.getPool);
  assert.equal(result.description, description);
  assert.equal(result.seoDescription.length, 1000);
});

test("settings update uses optimistic revision and updates draft and expiry in one transaction", async () => {
  const fake = makePool({ existing: true });
  const result = await updateWebsiteSettings(websiteId, {
    expectedRevision: 2,
    businessName: "Luna Roastery",
    description: "Fresh coffee.",
    seoTitle: "Luna Roastery",
    seoDescription: "Fresh coffee in Addis.",
    canonicalUrl: "",
    openGraphImageUrl: "",
    expiresAt: "2027-01-01T00:00:00.000Z",
  }, actorId, fake.getPool);
  assert.equal(result.revision, 3);
  assert.equal(result.businessName, "Luna Roastery");
  assert.equal(result.canonicalUrl, null);
  assert.equal(result.expiresAt, "2027-01-01T00:00:00.000Z");
  assert.deepEqual(fake.events, ["BEGIN", "COMMIT"]);
  assert.deepEqual(fake.state.activity, ["website.settings.updated"]);
  assert.equal(fake.sqlCalls.some(({sql})=>sql.includes("customer_lifecycles")||sql.includes("customer_subscriptions")),false,"website expiry edits must not change account subscription state");
  assert.equal(fake.sqlCalls.some(({sql})=>/DELETE\s+FROM\s+public\.(websites|website_drafts|website_versions|media_assets|website_memberships|website_team_invitations|activity_events)/iu.test(sql)),false,
    "changing website expiry preserves the website and its existing content");
});

test("legacy settings remain editable and cafe-specific content survives settings updates", async () => {
  const fake = makePool({ existing: true });
  const cafeContent = createInitialCafeWebsiteContent({ slug: "luna-cafe", businessName: "Luna Cafe", description: "Coffee and injera." });
  cafeContent.menu!.categories.push({ id: "coffee", name: "Coffee", items: [{ id: "espresso", name: "Espresso", price: { amount: 120, currency: "ETB" }, featured: false }] });
  fake.state.content = cafeContent;
  const result = await updateWebsiteSettings(websiteId, {
    expectedRevision: 2, businessName: "Luna Roastery", description: "Fresh coffee.", seoTitle: "Luna Roastery",
    seoDescription: "Fresh coffee in Addis.", canonicalUrl: "", openGraphImageUrl: "", expiresAt: null,
  }, actorId, fake.getPool);
  assert.equal(result.businessName, "Luna Roastery");
  assert.equal((fake.state.content?.hero as { title: string }).title, "Luna Roastery");
  assert.deepEqual((fake.state.content?.menu as { categories: Array<{ id: string }> }).categories, [{ ...cafeContent.menu!.categories[0] }]);
  assert.equal(fake.state.content?.templateId, "cafe");
  assert.equal(fake.state.content?.templateVersion, "1");
});

test("stale settings revision rolls back without changing the draft", async () => {
  const fake = makePool({ existing: true });
  const originalContent = JSON.stringify(fake.state.content);
  await assert.rejects(
    updateWebsiteSettings(websiteId, {
      expectedRevision: 1,
      businessName: "Changed",
      description: "Changed.",
      seoTitle: "Changed",
      seoDescription: "Changed.",
      canonicalUrl: "",
      openGraphImageUrl: "",
      expiresAt: null,
    }, actorId, fake.getPool),
    (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_REVISION_CONFLICT",
  );
  assert.deepEqual(fake.events, ["BEGIN", "ROLLBACK"]);
  assert.equal(JSON.stringify(fake.state.content), originalContent);
  assert.deepEqual(fake.state.activity, []);
});

test("admin suspension and reactivation update administrative status without deleting content", async () => {
  const fake = makePool({ existing: true });
  const originalContent = JSON.stringify(fake.state.content);
  const suspended = await updateWebsiteStatus(websiteId, "suspended", actorId, fake.getPool, "Policy violation");
  assert.equal(suspended.status, "suspended");
  assert.equal(suspended.lifecycleState, "suspended");
  assert.equal(JSON.stringify(fake.state.content), originalContent);
  const reactivated = await updateWebsiteStatus(websiteId, "active", actorId, fake.getPool);
  assert.equal(reactivated.status, "active");
  assert.equal(JSON.stringify(fake.state.content), originalContent);
  assert.deepEqual(fake.state.activity, ["website.suspended", "website.reactivated"]);
  assert.deepEqual(fake.state.activityActors, [actorId, actorId]);
  assert.equal(fake.sqlCalls.some(({ sql }) => sql.startsWith("UPDATE public.website_drafts") || sql.startsWith("INSERT INTO public.website_drafts")), false);
  assert.equal(fake.sqlCalls.some(({sql})=>sql.includes("customer_lifecycles")||sql.includes("customer_subscriptions")),false,"website suspension must not change account subscription state");
  assert.equal(fake.sqlCalls.some(({sql})=>/DELETE\s+FROM\s+public\.(websites|website_drafts|website_versions|media_assets|website_memberships|website_team_invitations|activity_events)/iu.test(sql)),false,
    "website suspension and restoration preserve drafts and history");
  assert.equal(fake.events.filter((event) => event === "COMMIT").length, 2);
});

test("suspension requires a trimmed non-empty reason before opening a transaction", async () => {
  const fake = makePool({ existing: true });
  await assert.rejects(updateWebsiteStatus(websiteId, "suspended", actorId, fake.getPool), (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_SUSPENSION_REASON_REQUIRED");
  await assert.rejects(updateWebsiteStatus(websiteId, "suspended", actorId, fake.getPool, "   "), (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_SUSPENSION_REASON_REQUIRED");
  assert.equal(fake.sqlCalls.length, 0);
  const reactivated = await updateWebsiteStatus(websiteId, "active", actorId, fake.getPool);
  assert.equal(reactivated.status, "active");
});

test("shared status contract requires a non-empty reason for suspension and permits reactivation without one", () => {
  assert.equal(UpdateWebsiteStatusInputSchema.safeParse({ status: "suspended", reason: "   " }).success, false);
  assert.equal(UpdateWebsiteStatusInputSchema.safeParse({ status: "suspended", reason: "Policy violation" }).success, true);
  assert.equal(UpdateWebsiteStatusInputSchema.safeParse({ status: "active" }).success, true);
});

test("listing applies validated search/status paging inputs and reports all-site summary", async () => {
  const calls: string[] = [];
  const events: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      calls.push(sql);
      if (sql.startsWith("BEGIN") || ["COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql);
        return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      }
      if (sql.startsWith("SELECT site.id, site.slug, draft.content,")) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("count(*)::int AS total") && sql.includes("ILIKE '%' || $1")) {
        return { rows: [{ total: 12 }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      return { rows: [{ total: 20, active: 12, suspended: 5, expired: 3 }], rowCount: 1 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const result = await listWebsites({ search: "luna", status: "expired", page: 2, pageSize: 5 }, () => pool);
  assert.equal(result.pagination.page, 2);
  assert.equal(result.pagination.totalItems, 12);
  assert.equal(result.pagination.totalPages, 3);
  assert.deepEqual(result.summary, { total: 20, active: 12, suspended: 5, expired: 3 });
  const listSql = calls.find((sql) => sql.startsWith("SELECT site.id, site.slug, draft.content,"))!;
  const totalSql = calls.find((sql) => sql.includes("count(*)::int AS total") && sql.includes("ILIKE '%' || $1"))!;
  const summarySql = calls.find((sql) => sql.includes("FILTER (WHERE"))!;
  assert.match(listSql, /ILIKE/u);
  assert.match(listSql, /LEFT JOIN public\.website_drafts/u);
  assert.match(listSql, /site\.expires_at <= transaction_timestamp\(\)/u);
  assert.match(totalSql, /LEFT JOIN public\.website_drafts/u);
  assert.match(summarySql, /transaction_timestamp\(\)/u);
  assert.deepEqual(events, ["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", "COMMIT"]);
});

test("customer website lists apply membership scope to rows, counts, and summaries", async () => {
  const fake = makePool();
  await listWebsites({ status: "all", page: 1, pageSize: 20 }, fake.getPool, actorId);
  const queries = fake.sqlCalls.filter(({ sql }) => sql.startsWith("SELECT site.id, site.slug, draft.content,") || sql.includes("count(*)::int AS total") || sql.includes("FILTER (WHERE"));
  assert.equal(queries.length, 3);
  for (const query of queries) {
    assert.match(query.sql, /EXISTS \(\s*SELECT 1 FROM public\.website_memberships/u);
    assert.match(query.sql, /JOIN public\.website_memberships AS owner ON owner\.website_id=membership\.website_id AND owner\.role='owner'[\s\S]*JOIN public\.users AS owner_account ON owner_account\.id=owner\.user_id AND owner_account\.is_active=true/u);
    assert.ok(query.values?.includes(actorId), "the authenticated customer ID is parameterized into each scope query");
  }
});

test("team website lists include active owners across memberships and exclude suspended owners", async () => {
  const teamUserId = "10000000-0000-4000-8000-000000000001";
  const calls: Array<{sql:string;values?:unknown[]}> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql:string, values?:unknown[]) {
      calls.push({sql,values});
      if (sql.startsWith("BEGIN") || ["COMMIT","ROLLBACK"].includes(sql)) return {rows:[],rowCount:0} as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT site.id, site.slug, draft.content,")) return {rows:[{id:websiteId,slug:"active-owner-site",content:{businessName:"Active Owner Cafe"},business_name:"Active Owner Cafe",status:"active",expires_at:null,created_at:now,updated_at:now,revision:1,lifecycle_state:"active"}],rowCount:1} as unknown as QueryResult<Row>;
      if (sql.includes("count(*)::int AS total")) return {rows:[{total:1}],rowCount:1} as unknown as QueryResult<Row>;
      return {rows:[{total:1,active:1,suspended:0,expired:0}],rowCount:1} as unknown as QueryResult<Row>;
    }, release() {},
  };
  const pool:ManagedDatabasePool={async connect(){return client;},async end(){}};
  const result=await listWebsites({status:"all",page:1,pageSize:20},()=>pool,teamUserId);
  assert.deepEqual(result.items.map(site=>site.slug),["active-owner-site"]);
  assert.equal(result.pagination.totalItems,1);
  assert.equal(result.summary.total,1);
  for(const call of calls.filter(call=>call.sql.includes("website_memberships"))){
    assert.match(call.sql,/membership\.user_id=\$\d/u);
    assert.match(call.sql,/owner_account\.is_active=true/u);
    assert.ok(call.values?.includes(teamUserId));
  }
});

test("expiration boundary labels, filters, and summaries use one database transaction timestamp", async () => {
  const calls: string[] = [];
  const boundary = "2026-11-08T08:00:00.000Z";
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      calls.push(sql);
      if (sql.startsWith("BEGIN") || ["COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT site.id, site.slug, draft.content,")) {
        return { rows: [{
          id: websiteId,
          slug: "boundary-cafe",
          content: { slug: "boundary-cafe", businessName: "Boundary Cafe", description: "Cafe.", seo: { title: "Boundary Cafe", description: "Cafe." } },
          business_name: "Boundary Cafe",
          status: "active",
          expires_at: new Date(boundary),
          created_at: now,
          updated_at: now,
          revision: 1,
          lifecycle_state: "expired",
        }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("WHERE ($1::text")) return { rows: [{ total: 1 }], rowCount: 1 } as unknown as QueryResult<Row>;
      return { rows: [{ total: 1, active: 0, suspended: 0, expired: 1 }], rowCount: 1 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const result = await listWebsites({ status: "expired", page: 1, pageSize: 10 }, () => pool);
  assert.equal(result.items[0]?.expiresAt, boundary);
  assert.equal(result.items[0]?.lifecycleState, "expired");
  assert.equal(result.summary.expired, 1);
  const listSql = calls.find((sql) => sql.startsWith("SELECT site.id, site.slug, draft.content,"))!;
  const summarySql = calls.find((sql) => sql.includes("FILTER (WHERE"))!;
  assert.match(listSql, /transaction_timestamp\(\) THEN 'expired'/u);
  assert.match(listSql, /\$2::text = 'all' OR CASE/u);
  assert.match(summarySql, /FILTER \(WHERE CASE/u);
});

test("websites without drafts remain listed, counted, and paginated without invented draft fields", async () => {
  const calls: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      calls.push(sql);
      if (sql.startsWith("BEGIN") || ["COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT site.id, site.slug, draft.content,")) {
        return { rows: [{
          id: websiteId, slug: "legacy-site", content: null, business_name: null,
          status: "active", expires_at: null, created_at: now, updated_at: now,
          revision: null, lifecycle_state: "active",
        }], rowCount: 1 } as unknown as QueryResult<Row>;
      }
      if (sql.includes("WHERE ($1::text")) return { rows: [{ total: 2 }], rowCount: 1 } as unknown as QueryResult<Row>;
      return { rows: [{ total: 2, active: 2, suspended: 0, expired: 0 }], rowCount: 1 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const result = await listWebsites({ status: "all", page: 2, pageSize: 1 }, () => pool);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.slug, "legacy-site");
  assert.equal(result.items[0]?.businessName, null);
  assert.equal(result.items[0]?.revision, null);
  assert.equal(result.pagination.totalItems, 2);
  assert.equal(result.pagination.totalPages, 2);
  assert.deepEqual(result.summary, { total: 2, active: 2, suspended: 0, expired: 0 });
  const listingSql = calls.filter((sql) => sql.startsWith("SELECT site.id, site.slug, draft.content,") || sql.startsWith("SELECT count(*)::int AS total"));
  assert.ok(listingSql.slice(0, 2).every((sql) => sql.includes("LEFT JOIN public.website_drafts")));
});

test("settings fail with a clear conflict when a website has no draft", async () => {
  const events: string[] = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      events.push(sql);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT site.id, site.slug, site.status")) return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
      if (sql.startsWith("SELECT EXISTS (SELECT 1 FROM public.websites")) return { rows: [{ exists: true }], rowCount: 1 } as unknown as QueryResult<Row>;
      return { rows: [], rowCount: 0 } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  await assert.rejects(
    updateWebsiteSettings(websiteId, {
      expectedRevision: 1, businessName: "Changed", description: "Changed.", seoTitle: "Changed",
      seoDescription: "Changed.", canonicalUrl: "", openGraphImageUrl: "", expiresAt: null,
    }, actorId, () => pool),
    (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_DRAFT_MISSING" && error.statusCode === 409,
  );
  assert.deepEqual(events.slice(-2), ["SELECT EXISTS (SELECT 1 FROM public.websites WHERE id = $1) AS exists", "ROLLBACK"]);
  assert.equal(events.some((sql) => sql.startsWith("UPDATE ")), false);
});

test("draftless websites can be suspended and reactivated without fabricating draft data", async () => {
  const fake = makePool({ missingDraft: true });
  const suspended = await updateWebsiteStatus(websiteId, "suspended", actorId, fake.getPool, "Policy violation");
  assert.equal(fake.state.website?.status, "suspended");
  assert.equal(suspended.status, "suspended");
  assert.equal(suspended.businessName, null);
  assert.equal(suspended.revision, null);

  const reactivated = await updateWebsiteStatus(websiteId, "active", actorId, fake.getPool);
  assert.equal(fake.state.website?.status, "active");
  assert.equal(reactivated.status, "active");
  assert.equal(reactivated.businessName, null);
  assert.equal(reactivated.revision, null);
  assert.equal(fake.state.content, undefined);
  assert.equal(fake.state.revision, 0);
  assert.deepEqual(fake.state.activity, ["website.suspended", "website.reactivated"]);
  assert.deepEqual(fake.state.activityActors, [actorId, actorId]);
  assert.equal(fake.sqlCalls.some(({ sql }) => sql.startsWith("INSERT INTO public.website_drafts") || sql.startsWith("UPDATE public.website_drafts")), false);
  const lockQuery = fake.sqlCalls.find(({ sql }) => sql.startsWith("SELECT id, slug, status, expires_at, created_at, updated_at"))?.sql;
  assert.ok(lockQuery);
  assert.doesNotMatch(lockQuery, /website_drafts/u);
  assert.match(lockQuery, /FOR UPDATE/u);
});

test("missing websites still return not found for administrative status changes", async () => {
  const fake = makePool();
  await assert.rejects(
    updateWebsiteStatus(websiteId, "suspended", actorId, fake.getPool, "Policy violation"),
    (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_NOT_FOUND" && error.statusCode === 404,
  );
  assert.equal(fake.sqlCalls.some(({ sql }) => sql.startsWith("UPDATE public.websites SET status")), false);
  assert.deepEqual(fake.state.activity, []);
});

test("administrative suspension remains separate from expiration", async () => {
  const fake = makePool({ missingDraft: true });
  fake.state.website!.expires_at = new Date("2026-11-07T08:00:00.000Z");
  const suspended = await updateWebsiteStatus(websiteId, "suspended", actorId, fake.getPool, "Policy violation");
  assert.equal(suspended.status, "suspended");
  assert.equal(suspended.lifecycleState, "suspended");
  const reactivated = await updateWebsiteStatus(websiteId, "active", actorId, fake.getPool);
  assert.equal(reactivated.status, "active");
  assert.equal(reactivated.lifecycleState, "expired");
  assert.equal(reactivated.expiresAt, "2026-11-07T08:00:00.000Z");
});
