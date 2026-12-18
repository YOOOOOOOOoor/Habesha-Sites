import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { Express } from "express";
import type { QueryResult } from "pg";
import { DEFAULT_HOMEPAGE_CONTENT, type AdminHomepageDraftState, type HomepageContent } from "@habesha/contracts";
import { createApp } from "../../app.js";
import { createSessionCsrfToken } from "../../auth/sessionService.js";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { MediaStorage } from "../../media/mediaStorage.js";
import { createCloudinaryImages, type FetchLike } from "../../media/cloudinary.js";
import { withImageHosting } from "../../media/configuredMediaStorage.js";
import { changedHomepageSections, cleanFileName } from "./homepageEditor.js";

const SESSION_ID = "50b0d584-7be4-4b75-8d92-cb6077a68741";
const ADMIN_ID = "fa23bc30-16a3-4888-93c7-c89d62b4f518";
const MEDIA_ID = "7d3f4b9e-2a51-4c8e-9f60-1b2c3d4e5f60";

async function withServer(app: Express, run: (url: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test server address.");
  try { await run(`http://127.0.0.1:${address.port}`); } finally { server.close(); await once(server, "close"); }
}

/** An in-memory homepage settings row and media table behind the SQL the routes send. */
function fakeHomepageDatabase(options: { signedIn?: boolean; published?: unknown; role?: string } = {}) {
  const secret = "e".repeat(43);
  const secretHash = createHash("sha256").update(secret).digest("hex");
  const row: Record<string, unknown> = {
    homepage_content: structuredClone(options.published ?? DEFAULT_HOMEPAGE_CONTENT), homepage_draft_content: null, homepage_revision: 0,
    homepage_draft_updated_at: null, homepage_published_at: null, setting_value: "modern-editorial", generated_template_id: null,
  };
  const media = new Map<string, Record<string, unknown>>();
  const statements: string[] = [];
  const audit: unknown[][] = [];
  const result = <Row>(rows: unknown[]) => ({ rows, rowCount: rows.length }) as unknown as QueryResult<Row extends Record<string, unknown> ? Row : never>;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      statements.push(sql);
      if (sql.startsWith("WITH touched AS")) {
        return options.signedIn === false ? result<Row>([]) : result<Row>([{ id: SESSION_ID, secret_hash: secretHash, expires_at: new Date(Date.now() + 60_000), created_at: new Date(), last_seen_at: new Date(), user_id: ADMIN_ID, email: "admin@example.test", display_name: "Admin", platform_role: options.role ?? "admin" }]);
      }
      if (/^(BEGIN|COMMIT|ROLLBACK)/u.test(sql)) return result<Row>([]);
      if (sql.includes("FROM public.platform_homepage_settings") && sql.trimStart().startsWith("SELECT homepage_content,homepage_draft_content")) return result<Row>([{ ...row }]);
      if (sql.startsWith("SELECT homepage_content,setting_value")) return result<Row>([{ ...row }]);
      if (sql.includes("UPDATE public.platform_homepage_settings") && sql.includes("SET homepage_draft_content=$1::jsonb")) {
        row.homepage_draft_content = values[0] === null ? null : JSON.parse(String(values[0]));
        row.homepage_draft_updated_at = values[0] === null ? null : new Date();
        row.homepage_revision = Number(row.homepage_revision) + 1;
        return result<Row>([{ ...row }]);
      }
      if (sql.includes("SET homepage_content=$1::jsonb, homepage_draft_content=NULL")) {
        row.homepage_content = JSON.parse(String(values[0])); row.homepage_draft_content = null; row.homepage_draft_updated_at = null;
        row.homepage_published_at = new Date(); row.homepage_revision = Number(row.homepage_revision) + 1;
        return result<Row>([{ ...row }]);
      }
      if (sql.includes("SET homepage_draft_content=NULL, homepage_draft_updated_at=NULL, homepage_revision")) {
        row.homepage_draft_content = null; row.homepage_draft_updated_at = null; row.homepage_revision = Number(row.homepage_revision) + 1;
        return result<Row>([{ ...row }]);
      }
      if (sql.startsWith("INSERT INTO public.platform_homepage_setting_audit_events")) { audit.push(values); return result<Row>([]); }
      if (sql.startsWith("SELECT id FROM public.platform_homepage_media")) return result<Row>((values[0] as string[]).filter((id) => media.has(id)).map((id) => ({ id })));
      if (sql.startsWith("INSERT INTO public.platform_homepage_media")) {
        const [id, storage_key, media_type, original_filename, width, height, size_bytes, , provider = "storage", cloudinary_public_id = null, cloudinary_version = null, cloudinary_format = null] = values;
        const record = { id, storage_key, media_type, original_filename, width, height, size_bytes, created_at: new Date(), provider, cloudinary_public_id, cloudinary_version, cloudinary_format };
        media.set(String(id), record);
        return result<Row>([record]);
      }
      if (sql.startsWith("SELECT id,storage_key,media_type")) return result<Row>([...media.values()]);
      if (sql.startsWith("DELETE FROM public.platform_homepage_media")) {
        const record = media.get(String(values[0])); media.delete(String(values[0]));
        return result<Row>(record ? [record] : []);
      }
      if (sql.includes("FROM public.platform_homepage_media media WHERE media.id=$1")) {
        const record = media.get(String(values[0]));
        const published = JSON.stringify(row.homepage_content).includes(`/media/${String(values[0])}`);
        return result<Row>(record ? [{ ...record, published }] : []);
      }
      // Other media tables (website and template images) have nothing for these tests.
      if (/^\s*SELECT/u.test(sql)) return result<Row>([]);
      throw new Error(`Unexpected SQL in homepage editor test: ${sql.slice(0, 80)}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const files = new Map<string, Buffer>();
  const storage: MediaStorage = {
    async write(key, bytes) { files.set(key, bytes); },
    async read(key) { const bytes = files.get(key); if (!bytes) throw new Error("missing"); return bytes; },
    async remove(key) { files.delete(key); },
  };
  const headers = (json = true) => ({ ...(json ? { "Content-Type": "application/json" } : {}), Origin: "http://localhost:4173", cookie: `habesha_session=${secret}`, "x-csrf-token": createSessionCsrfToken({ id: SESSION_ID, secretHash }) });
  return { row, media, files, statements, audit, pool, storage, headers, secret };
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const json = async <T>(response: Response) => (await response.json() as { data: T }).data;

test("drafts are saved privately and reach the public homepage only when published", async () => {
  const db = fakeHomepageDatabase();
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: db.storage }), async (url) => {
    const initial = await json<AdminHomepageDraftState>(await fetch(`${url}/api/v1/admin/homepage/draft`, { headers: db.headers(false) }));
    assert.equal(initial.hasDraft, false);
    assert.equal(initial.revision, 0);

    const edited: HomepageContent = { ...initial.draft, hero: { ...initial.draft.hero, heading: "A new public headline" }, featuredTemplates: [{ templateId: "restaurant-heritage", label: "Sable & Stone" }] };
    const saved = await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content: edited, revision: 0 }) });
    assert.equal(saved.status, 200);
    const afterSave = await json<AdminHomepageDraftState>(saved);
    assert.equal(afterSave.hasDraft, true);
    assert.equal(afterSave.revision, 1);
    assert.equal(afterSave.draft.hero.heading, "A new public headline");
    assert.equal(afterSave.published.hero.heading, DEFAULT_HOMEPAGE_CONTENT.hero.heading);

    const publicBefore = await json<HomepageContent>(await fetch(`${url}/api/v1/public/homepage/content`));
    assert.equal(publicBefore.hero.heading, DEFAULT_HOMEPAGE_CONTENT.hero.heading, "visitors keep seeing the published homepage");

    const stale = await fetch(`${url}/api/v1/admin/homepage/publish`, { method: "POST", headers: db.headers(), body: JSON.stringify({ revision: 0 }) });
    assert.equal(stale.status, 409, "a publish based on an old revision is refused");

    const published = await fetch(`${url}/api/v1/admin/homepage/publish`, { method: "POST", headers: db.headers(), body: JSON.stringify({ revision: 1 }) });
    assert.equal(published.status, 200);
    const afterPublish = await json<AdminHomepageDraftState>(published);
    assert.equal(afterPublish.hasDraft, false);
    assert.ok(afterPublish.publishedAt);
    const publicAfter = await json<HomepageContent>(await fetch(`${url}/api/v1/public/homepage/content`));
    assert.equal(publicAfter.hero.heading, "A new public headline");
    assert.deepEqual(publicAfter.featuredTemplates, [{ templateId: "restaurant-heritage", label: "Sable & Stone" }]);
    assert.equal(db.audit.length, 1);
    assert.match(String(db.audit[0]![2]), /"sections":\["featuredTemplates","hero"\]/u);

    const again = await fetch(`${url}/api/v1/admin/homepage/publish`, { method: "POST", headers: db.headers(), body: JSON.stringify({ revision: 2 }) });
    assert.equal(again.status, 409, "nothing to publish");
    assert.equal(db.statements.some((sql) => /UPDATE public\.(websites|website_drafts|website_versions)/u.test(sql)), false);
  });
});

test("discarding returns the editor to the published homepage", async () => {
  const db = fakeHomepageDatabase();
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: db.storage }), async (url) => {
    const edited = { ...DEFAULT_HOMEPAGE_CONTENT, faq: { ...DEFAULT_HOMEPAGE_CONTENT.faq, heading: "Questions?" } };
    await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content: edited, revision: 0 }) });
    const discarded = await json<AdminHomepageDraftState>(await fetch(`${url}/api/v1/admin/homepage/draft/discard`, { method: "POST", headers: db.headers(), body: JSON.stringify({ revision: 1 }) }));
    assert.equal(discarded.hasDraft, false);
    assert.equal(discarded.draft.faq.heading, DEFAULT_HOMEPAGE_CONTENT.faq.heading);
    assert.equal(db.row.homepage_draft_content, null);
  });
});

test("draft writes validate content, CSRF and the admin session before touching the row", async () => {
  const db = fakeHomepageDatabase();
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: db.storage }), async (url) => {
    const invalid = await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content: { ...DEFAULT_HOMEPAGE_CONTENT, contact: { ...DEFAULT_HOMEPAGE_CONTENT.contact, email: "bad" } }, revision: 0 }) });
    assert.equal(invalid.status, 400);
    const outsideImage = await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content: { ...DEFAULT_HOMEPAGE_CONTENT, trust: { ...DEFAULT_HOMEPAGE_CONTENT.trust, image: { src: "https://evil.example/x.png", alt: "x", decorative: false } } }, revision: 0 }) });
    assert.equal(outsideImage.status, 400, "images must come from the library");
    const unknownUpload = await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content: { ...DEFAULT_HOMEPAGE_CONTENT, trust: { ...DEFAULT_HOMEPAGE_CONTENT.trust, image: { src: `/media/${MEDIA_ID}`, alt: "Bakery", decorative: false } } }, revision: 0 }) });
    assert.equal(unknownUpload.status, 400, "an upload that is not in the library is refused");
    const noCsrf = await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: { ...db.headers(), "x-csrf-token": "nope" }, body: JSON.stringify({ content: DEFAULT_HOMEPAGE_CONTENT, revision: 0 }) });
    assert.equal(noCsrf.status, 403);
    assert.equal(db.row.homepage_revision, 0);
  });
  const signedOut = fakeHomepageDatabase({ signedIn: false });
  await withServer(createApp({ databasePoolProvider: () => signedOut.pool, templateMediaStorage: signedOut.storage }), async (url) => {
    assert.equal((await fetch(`${url}/api/v1/admin/homepage/draft`)).status, 401);
    assert.equal((await fetch(`${url}/api/v1/admin/homepage/publish`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:4173" }, body: JSON.stringify({ revision: 0 }) })).status, 401);
  });
});

test("publishing refuses an empty carousel while it is shown", async () => {
  const db = fakeHomepageDatabase();
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: db.storage }), async (url) => {
    await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content: { ...DEFAULT_HOMEPAGE_CONTENT, featuredTemplates: [] }, revision: 0 }) });
    const response = await fetch(`${url}/api/v1/admin/homepage/publish`, { method: "POST", headers: db.headers(), body: JSON.stringify({ revision: 1 }) });
    assert.equal(response.status, 400);
    assert.equal(((await response.json()) as { code: string }).code, "HOMEPAGE_NO_FEATURED_TEMPLATES");
  });
});

test("uploaded images are private until the published homepage uses them, and in-use images cannot be deleted", async () => {
  const db = fakeHomepageDatabase();
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: db.storage }), async (url) => {
    const rejected = await fetch(`${url}/api/v1/admin/homepage/media`, { method: "POST", headers: { ...db.headers(false), "Content-Type": "image/png" }, body: Buffer.from("not an image") });
    assert.equal(rejected.status, 415, "bytes that are not a JPEG or PNG are refused");
    const uploaded = await fetch(`${url}/api/v1/admin/homepage/media`, { method: "POST", headers: { ...db.headers(false), "Content-Type": "image/png", "X-Original-Filename": encodeURIComponent("../Bakery <counter>.png") }, body: PNG });
    assert.equal(uploaded.status, 201);
    const image = await json<{ id: string; src: string; fileName: string }>(uploaded);
    assert.equal(image.fileName, "Bakery counter.png");
    assert.equal(image.src, `/media/${image.id}`);

    const content = { ...DEFAULT_HOMEPAGE_CONTENT, trust: { ...DEFAULT_HOMEPAGE_CONTENT.trust, image: { src: image.src, alt: "Bakery counter", decorative: false } } };
    assert.equal((await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content, revision: 0 }) })).status, 200);
    const inDraft = await fetch(`${url}/api/v1/admin/homepage/media/${image.id}`, { method: "DELETE", headers: db.headers(false) });
    assert.equal(inDraft.status, 409);
    const listed = await json<Array<{ usedIn: string[] }>>(await fetch(`${url}/api/v1/admin/homepage/media`, { headers: db.headers(false) }));
    assert.deepEqual(listed[0]!.usedIn, ["draft"]);
    assert.equal((await fetch(`${url}/api/v1/admin/homepage/publish`, { method: "POST", headers: db.headers(), body: JSON.stringify({ revision: 1 }) })).status, 200);
    const served = await fetch(`${url}/media/${image.id}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/png");
    assert.match(served.headers.get("cache-control") ?? "", /public/u);
    assert.equal((await fetch(`${url}/api/v1/admin/homepage/media/${image.id}`, { method: "DELETE", headers: db.headers(false) })).status, 409);
  });
});

test("a draft-only image is not served to visitors", async () => {
  const db = fakeHomepageDatabase({ signedIn: false });
  db.media.set(MEDIA_ID, { id: MEDIA_ID, storage_key: `${MEDIA_ID}.png`, media_type: "image/png", original_filename: "x.png", width: 1, height: 1, size_bytes: PNG.length, created_at: new Date() });
  await db.storage.write(`${MEDIA_ID}.png`, PNG);
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: db.storage }), async (url) => {
    assert.equal((await fetch(`${url}/media/${MEDIA_ID}`)).status, 404);
  });
});

test("publish audit lists changed sections and upload names are cleaned", () => {
  const after = { ...DEFAULT_HOMEPAGE_CONTENT, faq: { ...DEFAULT_HOMEPAGE_CONTENT.faq, heading: "Questions" } };
  assert.deepEqual(changedHomepageSections(DEFAULT_HOMEPAGE_CONTENT, after), ["faq"]);
  assert.equal(cleanFileName(encodeURIComponent("C:\\photos\\shop.jpg")), "shop.jpg");
  assert.equal(cleanFileName(undefined), "image");
  assert.equal(cleanFileName("%E0%A4%A"), "%E0%A4%A");
});

test("with Cloudinary on, an admin replaces a homepage image: platform/homepage upload, redirect, old image destroyed", async () => {
  const db = fakeHomepageDatabase();
  const secret = "s3cr3t-Value_ForTests-Only1";
  const uploads: string[] = [];
  const destroyed: string[] = [];
  const sign = (params: Record<string, string>) => createHash("sha1").update(Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join("&") + secret).digest("hex");
  const fetchImpl: FetchLike = async (input, init) => {
    const fields = Object.fromEntries([...(init!.body as FormData).entries()].filter(([, value]) => typeof value === "string")) as Record<string, string>;
    if (input.endsWith("/destroy")) { destroyed.push(fields.public_id!); return Response.json({ result: "ok" }); }
    uploads.push(fields.public_id!);
    return Response.json({ public_id: fields.public_id, version: 42, signature: sign({ public_id: fields.public_id!, version: "42" }), format: "png", resource_type: "image", type: "upload", bytes: PNG.length, width: 1, height: 1 });
  };
  const settings = { cloudName: "demo-cloud", apiKey: "123456789012345", apiSecret: secret };
  const storage = withImageHosting("template-defaults", db.storage, { uploadProvider: "cloudinary", cloudinary: settings }, createCloudinaryImages(settings, { uploadsEnabled: true, fetch: fetchImpl }));
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: storage }), async (url) => {
    const upload = async () => json<{ id: string; src: string }>(await fetch(`${url}/api/v1/admin/homepage/media`, { method: "POST", headers: { ...db.headers(false), "Content-Type": "image/png" }, body: PNG }));
    const publish = async (src: string, revision: number) => {
      const content = { ...DEFAULT_HOMEPAGE_CONTENT, trust: { ...DEFAULT_HOMEPAGE_CONTENT.trust, image: { src, alt: "Bakery", decorative: false } } };
      assert.equal((await fetch(`${url}/api/v1/admin/homepage/draft`, { method: "PUT", headers: db.headers(), body: JSON.stringify({ content, revision }) })).status, 200);
      assert.equal((await fetch(`${url}/api/v1/admin/homepage/publish`, { method: "POST", headers: db.headers(), body: JSON.stringify({ revision: revision + 1 }) })).status, 200);
    };
    const first = await upload();
    await publish(first.src, 0);
    const served = await fetch(`${url}${first.src}?w=1280`, { redirect: "manual" });
    assert.equal(served.status, 302);
    assert.equal(served.headers.get("location"), `https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto,c_limit,w_1280/v42/platform/homepage/${first.id}`);
    const second = await upload();
    await publish(second.src, 2);
    assert.equal((await fetch(`${url}/api/v1/admin/homepage/media/${first.id}`, { method: "DELETE", headers: db.headers(false) })).status, 200);
    assert.deepEqual(uploads, [`platform/homepage/${first.id}`, `platform/homepage/${second.id}`]);
    assert.deepEqual(destroyed, [`platform/homepage/${first.id}`]);
    assert.equal(db.files.size, 0, "nothing was written to MEDIA_STORAGE");
  });
});

test("a customer session cannot upload into the platform homepage folder", async () => {
  const db = fakeHomepageDatabase({ role: "customer" });
  let cloudinaryCalls = 0;
  const settings = { cloudName: "demo-cloud", apiKey: "123456789012345", apiSecret: "s3cr3t-Value_ForTests-Only1" };
  const storage = withImageHosting("template-defaults", db.storage, { uploadProvider: "cloudinary", cloudinary: settings }, createCloudinaryImages(settings, { uploadsEnabled: true, fetch: async () => { cloudinaryCalls++; throw new Error("must not be called"); } }));
  await withServer(createApp({ databasePoolProvider: () => db.pool, templateMediaStorage: storage }), async (url) => {
    const response = await fetch(`${url}/api/v1/admin/homepage/media`, { method: "POST", headers: { ...db.headers(false), "Content-Type": "image/png" }, body: PNG });
    assert.equal(response.status, 403);
  });
  assert.equal(cloudinaryCalls, 0);
  assert.equal(db.media.size, 0);
});
