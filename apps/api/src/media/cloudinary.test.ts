import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import type { QueryResult } from "pg";
import { createApp } from "../app.js";
import { parseEnvironment, type CloudinarySettings } from "../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { deleteTemplateDefaultMedia, uploadTemplateDefaultMedia } from "../settings/templateDefaults.js";
import { cloudinaryFolderKey, cloudinaryPublicId, createCloudinaryImages, signDeliveryPath, type FetchLike } from "./cloudinary.js";
import { withImageHosting } from "./configuredMediaStorage.js";
import { inspectImage, inspectWebsiteImage } from "./imageValidation.js";
import { deleteWebsiteMedia, listWebsiteMedia, readAdminWebsiteMedia, uploadWebsiteMedia } from "./mediaService.js";
import type { MediaStorage } from "./mediaStorage.js";

const SETTINGS: CloudinarySettings = { cloudName: "demo-cloud", apiKey: "123456789012345", apiSecret: "s3cr3t-Value_ForTests-Only1" };
const CUSTOMER_A = "0a5e2a8e-3d76-4c1c-9f2a-6f9d1a2b3c4d";
const CUSTOMER_B = "1b6f3b9f-4e87-4d2d-8a3b-7a0e2b3c4d5e";
const WEBSITE_A = "2c7a4c0a-5f98-4e3e-9b4c-8b1f3c4d5e6f";
const WEBSITE_B = "3d8b5d1b-6a09-4f4f-8c5d-9c2a4d5e6f70";
const ASSET_A = "4e9c6e2c-7b1a-4a5a-9d6e-ad3b5e6f7081";
const ASSET_B = "5fad7f3d-8c2b-4b6b-8e7f-be4c6f708192";
const ADMIN_ID = "6abe8a4e-9d3c-4c7c-9f80-cf5d70819203";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function webp(chunks: Array<[string, Buffer]>): Buffer {
  const body = Buffer.concat(chunks.map(([type, data]) => {
    const header = Buffer.alloc(8); header.write(type, 0, "ascii"); header.writeUInt32LE(data.length, 4);
    return Buffer.concat([header, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  }));
  const riff = Buffer.alloc(12); riff.write("RIFF", 0, "ascii"); riff.writeUInt32LE(body.length + 4, 4); riff.write("WEBP", 8, "ascii");
  return Buffer.concat([riff, body]);
}
/** A lossless 3×2 WebP header (VP8L): width-1 and height-1 packed into 14-bit fields. */
const WEBP = webp([["VP8L", Buffer.from([0x2f, 0x02, 0x40, 0x00, 0x00, 0x00])]]);

const siteKey = (websiteId: string) => cloudinaryFolderKey(websiteId, SETTINGS.apiSecret);
const signedDelivery = (transformation: string, publicId: string, version = 1765000000) => `https://res.cloudinary.com/demo-cloud/image/upload/${signDeliveryPath(transformation, publicId, SETTINGS.apiSecret)}/${transformation}/v${version}/${publicId}`;
const signed = (params: Record<string, string>) => createHash("sha1").update(Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join("&") + SETTINGS.apiSecret).digest("hex");

/** Cloudinary's upload, destroy and delivery endpoints, in memory. Requests must carry a valid signature. */
function fakeCloudinary(tamper?: "signature" | "public_id", settings: CloudinarySettings = SETTINGS) {
  const uploads: Array<Record<string, string>> = [];
  const destroyed: string[] = [];
  const delivered: string[] = [];
  const files = new Map<string, Buffer>();
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    calls.push(input);
    if (input.startsWith("https://res.cloudinary.com/")) {
      delivered.push(input);
      const publicId = input.replace(/^https:\/\/res\.cloudinary\.com\/demo-cloud\/image\/upload\/v\d+\//u, "").replace(/\.[a-z]+$/u, "");
      const bytes = files.get(publicId);
      return bytes ? new Response(new Uint8Array(bytes)) : new Response("missing", { status: 404 });
    }
    const form = init?.body as FormData;
    const fields: Record<string, string> = {};
    let file: Blob | undefined;
    for (const [key, value] of form.entries()) { if (typeof value === "string") fields[key] = value; else file = value; }
    const { api_key: apiKey, signature, ...params } = fields;
    assert.equal(apiKey, SETTINGS.apiKey);
    assert.equal(signature, signed(params), "every request is signed with the secret");
    assert.ok(!Object.values(fields).includes(SETTINGS.apiSecret), "the secret itself is never sent");
    if (input === "https://api.cloudinary.com/v1_1/demo-cloud/image/upload") {
      uploads.push(fields);
      const bytes = Buffer.from(await file!.arrayBuffer());
      const image = inspectWebsiteImage(bytes);
      files.set(params.public_id!, bytes);
      const version = 1_765_000_000;
      const publicId = tamper === "public_id" ? `customers/${CUSTOMER_B}/library/${ASSET_B}` : params.public_id!;
      const responseSignature = tamper === "signature" ? "0".repeat(40) : signed({ public_id: publicId, version: String(version) });
      return Response.json({ public_id: publicId, version, signature: responseSignature, format: image.extension, resource_type: "image", type: "upload", bytes: bytes.length, width: image.width, height: image.height });
    }
    if (input === "https://api.cloudinary.com/v1_1/demo-cloud/image/destroy") {
      destroyed.push(params.public_id!);
      files.delete(params.public_id!);
      return Response.json({ result: "ok" });
    }
    throw new Error(`Unexpected Cloudinary request: ${input}`);
  };
  const images = createCloudinaryImages(settings, { uploadsEnabled: true, fetch: fetchImpl, now: () => 1_765_000_000_000 });
  const storageWrites: string[] = [];
  const storageFiles = new Map<string, Buffer>();
  const base: MediaStorage = {
    async write(key, bytes) { storageWrites.push(key); storageFiles.set(key, bytes); },
    async read(key) { const bytes = storageFiles.get(key); if (!bytes) throw Object.assign(new Error("missing"), { code: "ENOENT" }); return bytes; },
    async remove(key) { storageFiles.delete(key); },
  };
  const storage = withImageHosting("media", base, { uploadProvider: "cloudinary", cloudinary: settings }, images);
  return { images, storage, uploads, destroyed, delivered, calls, storageWrites, storageFiles };
}

const result = <Row>(rows: unknown[]) => ({ rows, rowCount: rows.length }) as unknown as QueryResult<Row extends Record<string, unknown> ? Row : never>;

/**
 * media_assets and website_memberships for two customers, answering only the SQL the media service sends.
 * Each query is filtered by the ids it is given, as Postgres would.
 */
function fakeMediaDatabase() {
  const assets = new Map<string, Record<string, unknown>>([
    [ASSET_A, { id: ASSET_A, website_id: WEBSITE_A, provider: "cloudinary", storage_key: `${ASSET_A}.png`, media_type: "image/png", width: 1, height: 1, size_bytes: 68, created_at: new Date(), original_filename: "a.png", cloudinary_public_id: `customers/${CUSTOMER_A}/websites/${WEBSITE_A}/${ASSET_A}`, cloudinary_version: "1765000000", cloudinary_format: "png", draft_content: {}, content_snapshot: null }],
    [ASSET_B, { id: ASSET_B, website_id: WEBSITE_B, provider: "cloudinary", storage_key: `${ASSET_B}.png`, media_type: "image/png", width: 1, height: 1, size_bytes: 68, created_at: new Date(), original_filename: "b.png", cloudinary_public_id: `customers/${CUSTOMER_B}/websites/${WEBSITE_B}/${ASSET_B}`, cloudinary_version: "1765000000", cloudinary_format: "png", draft_content: {}, content_snapshot: null }],
  ]);
  const owners = new Map([[WEBSITE_A, CUSTOMER_A], [WEBSITE_B, CUSTOMER_B]]);
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/u.test(sql)) return result<Row>([]);
      if (sql.startsWith("SELECT user_id FROM public.website_memberships WHERE website_id = $1 AND role = 'owner'")) return result<Row>(owners.has(String(values[0])) ? [{ user_id: owners.get(String(values[0])) }] : []);
      if (sql.startsWith("SELECT id FROM public.websites WHERE id = $1")) return result<Row>(owners.has(String(values[0])) ? [{ id: values[0] }] : []);
      if (sql.startsWith("SELECT COALESCE(sum(size_bytes)")) return result<Row>([{ bytes: 0, count: 0 }]);
      if (sql.startsWith("INSERT INTO public.media_assets")) {
        const [id, website_id, storage_key, media_type, width, height, size_bytes, , original_filename, provider, cloudinary_public_id, cloudinary_version, cloudinary_format] = values;
        assets.set(String(id), { id, website_id, storage_key, media_type, width, height, size_bytes, original_filename, provider, cloudinary_public_id, cloudinary_version, cloudinary_format, created_at: new Date(), draft_content: {}, content_snapshot: null });
        return result<Row>([{ created_at: new Date() }]);
      }
      if (sql.startsWith("INSERT INTO public.activity_events")) return result<Row>([]);
      if (sql.includes("WHERE asset.website_id = $1 ORDER BY")) return result<Row>([...assets.values()].filter((asset) => asset.website_id === values[0]));
      if (sql.startsWith("SELECT") && (sql.includes("FROM public.media_assets WHERE website_id = $1 AND id = $2") || sql.includes("WHERE site.id = $1 AND asset.id = $2"))) {
        const asset = assets.get(String(values[1]));
        return result<Row>(asset && asset.website_id === values[0] ? [asset] : []);
      }
      if (sql.startsWith("DELETE FROM public.media_assets WHERE website_id = $1 AND id = $2")) {
        const asset = assets.get(String(values[1]));
        if (asset && asset.website_id === values[0]) assets.delete(String(values[1]));
        return result<Row>([]);
      }
      throw new Error(`Unexpected media SQL: ${sql.slice(0, 100)}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  return { assets, getPool: () => pool };
}

test("the server chooses the folder and public_id and signs the upload; the secret never leaves the server", async () => {
  const cloud = fakeCloudinary();
  const ref = await cloud.images.upload({ kind: "website", websiteId: WEBSITE_A }, ASSET_A, PNG, inspectWebsiteImage(PNG));
  assert.deepEqual(ref, { publicId: `sites/${siteKey(WEBSITE_A)}/${ASSET_A}`, version: 1_765_000_000, format: "png" });
  assert.equal(cloud.uploads[0]!.public_id, ref.publicId);
  assert.equal(cloud.uploads[0]!.overwrite, "false");
  assert.equal(cloud.uploads[0]!.allowed_formats, "jpg,png,webp");
  assert.equal(cloud.images.deliveryUrl(ref, 700), signedDelivery("f_auto,q_auto,c_limit,w_960", ref.publicId));

  assert.equal(cloudinaryPublicId({ kind: "template", templateId: "modern-editorial" }, ASSET_A, { ...SETTINGS, folderPrefix: "staging" }), `staging/platform/templates/modern-editorial/${ASSET_A}`);
  assert.equal(cloudinaryPublicId({ kind: "homepage" }, ASSET_A, SETTINGS), `platform/homepage/${ASSET_A}`);
  assert.equal(cloudinaryPublicId({ kind: "customer-library" }, ASSET_B, SETTINGS), `library/${ASSET_B}`);
  // Nothing that is not a server-generated id can become part of a path.
  for (const folder of [
    { kind: "website", websiteId: "x/../../platform/homepage" },
    { kind: "template", templateId: "../homepage" },
  ] as const) assert.throws(() => cloudinaryPublicId(folder, ASSET_A, SETTINGS));
  assert.throws(() => cloudinaryPublicId({ kind: "homepage" }, "../other", SETTINGS));
});

test("an upload whose response signature or public_id does not match is rejected and removed", async () => {
  for (const tamper of ["signature", "public_id"] as const) {
    const cloud = fakeCloudinary(tamper);
    const db = fakeMediaDatabase();
    const before = db.assets.size;
    await assert.rejects(uploadWebsiteMedia(WEBSITE_A, CUSTOMER_A, PNG, cloud.storage, db.getPool), (error) => error instanceof ApiError && error.code === "IMAGE_PROVIDER_UNAVAILABLE");
    assert.equal(db.assets.size, before, `${tamper}: no media record is saved`);
    assert.equal(cloud.destroyed.length, 1, `${tamper}: the unverified asset is destroyed`);
    assert.match(cloud.destroyed[0]!, new RegExp(`^sites/${siteKey(WEBSITE_A)}/`, "u"));
  }
});

test("a customer upload lands in the website Owner's folder whoever uploads it, never a platform folder", async () => {
  const cloud = fakeCloudinary();
  const db = fakeMediaDatabase();
  const editorId = "7bcf9b5f-ae4d-4d8d-8a91-d06e8192a314";
  const uploaded = await uploadWebsiteMedia(WEBSITE_A, editorId, WEBP, cloud.storage, db.getPool, "../../platform/homepage/x.webp");
  assert.equal(uploaded.mediaType, "image/webp");
  assert.equal(cloud.uploads[0]!.public_id, `sites/${siteKey(WEBSITE_A)}/${uploaded.id}`);
  assert.deepEqual(cloud.storageWrites, [], "Cloudinary uploads do not also write to MEDIA_STORAGE");
  const saved = db.assets.get(uploaded.id)!;
  assert.equal(saved.provider, "cloudinary");
  assert.equal(saved.cloudinary_format, "webp");
  assert.equal(saved.storage_key, `${uploaded.id}.webp`);
});

test("CLOUDINARY_FOLDER_PREFIX from the environment prefixes customer website uploads, and URLs show no customer or website id", async () => {
  const hosting = parseEnvironment({ NODE_ENV: "development", IMAGE_UPLOAD_PROVIDER: "cloudinary", CLOUDINARY_CLOUD_NAME: SETTINGS.cloudName, CLOUDINARY_API_KEY: SETTINGS.apiKey, CLOUDINARY_API_SECRET: SETTINGS.apiSecret, CLOUDINARY_FOLDER_PREFIX: "dev" }).IMAGE_HOSTING;
  assert.equal(hosting.cloudinary?.folderPrefix, "dev");
  const cloud = fakeCloudinary(undefined, hosting.cloudinary);
  const db = fakeMediaDatabase();
  const uploaded = await uploadWebsiteMedia(WEBSITE_A, CUSTOMER_A, PNG, cloud.storage, db.getPool);
  const publicId = cloud.uploads[0]!.public_id!;
  assert.equal(publicId, `dev/sites/${siteKey(WEBSITE_A)}/${uploaded.id}`);
  assert.equal(db.assets.get(uploaded.id)!.cloudinary_public_id, publicId);
  for (const id of [CUSTOMER_A, WEBSITE_A]) assert.ok(!cloud.images.deliveryUrl({ publicId, version: 1, format: "png" }).includes(id), "no internal id in the image URL");
  // Two websites of the same owner get unrelated keys.
  assert.notEqual(siteKey(WEBSITE_A), siteKey(WEBSITE_B));
  assert.match(siteKey(WEBSITE_A), /^[0-9a-f]{32}$/u);
});

test("non-images and SVG are rejected before anything reaches Cloudinary", async () => {
  const cloud = fakeCloudinary();
  const db = fakeMediaDatabase();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const animated = webp([["VP8X", Buffer.from([0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0])], ["ANIM", Buffer.alloc(6)], ["ANMF", Buffer.alloc(16)]]);
  for (const bytes of [svg, Buffer.from("GIF89a....."), animated, Buffer.concat([WEBP, Buffer.alloc(4)])]) {
    await assert.rejects(uploadWebsiteMedia(WEBSITE_A, CUSTOMER_A, bytes, cloud.storage, db.getPool), (error) => error instanceof ApiError && error.statusCode === 415);
  }
  assert.deepEqual(cloud.calls, []);
  assert.deepEqual(inspectWebsiteImage(WEBP), { mediaType: "image/webp", extension: "webp", width: 3, height: 2 });
  // Payment receipts keep the JPEG/PNG-only check.
  assert.throws(() => inspectImage(WEBP), (error) => error instanceof ApiError && error.statusCode === 415);
});

test("customer A cannot list, open or delete customer B's images; B's own delete destroys them on Cloudinary", async () => {
  const cloud = fakeCloudinary();
  const db = fakeMediaDatabase();
  assert.deepEqual((await listWebsiteMedia(WEBSITE_A, db.getPool)).map((asset) => asset.id), [ASSET_A]);
  await assert.rejects(readAdminWebsiteMedia(WEBSITE_A, ASSET_B, cloud.storage, db.getPool), (error) => error instanceof ApiError && error.statusCode === 404);
  await assert.rejects(deleteWebsiteMedia(WEBSITE_A, ASSET_B, CUSTOMER_A, cloud.storage, db.getPool), (error) => error instanceof ApiError && error.statusCode === 404);
  assert.ok(db.assets.has(ASSET_B));
  assert.deepEqual(cloud.calls, [], "authorization is decided by our database before Cloudinary is called");

  const own = await readAdminWebsiteMedia(WEBSITE_B, ASSET_B, cloud.storage, db.getPool);
  assert.equal(own.kind, "cloudinary");
  await deleteWebsiteMedia(WEBSITE_B, ASSET_B, CUSTOMER_B, cloud.storage, db.getPool);
  assert.equal(db.assets.has(ASSET_B), false);
  assert.deepEqual(cloud.destroyed, [`customers/${CUSTOMER_B}/websites/${WEBSITE_B}/${ASSET_B}`]);
});

test("payment receipts never get Cloudinary, whatever IMAGE_UPLOAD_PROVIDER says", () => {
  const base: MediaStorage = { async write() {}, async read() { return Buffer.alloc(0); }, async remove() {} };
  const hosting = { uploadProvider: "cloudinary" as const, cloudinary: SETTINGS };
  assert.equal(withImageHosting("payment-receipts", base, hosting), base);
  assert.equal(withImageHosting("payment-receipts", base, hosting).cloudinary, undefined);
  assert.equal(withImageHosting("media", base, hosting).cloudinary?.uploadsEnabled, true);
  assert.equal(withImageHosting("template-defaults", base, { ...hosting, uploadProvider: "storage" }).cloudinary?.uploadsEnabled, false);
});

test("an admin replaces a template default: new image to the template's platform folder, old one destroyed", async () => {
  const cloud = fakeCloudinary();
  const media = new Map<string, Record<string, unknown>>();
  let defaultsContent: unknown = {};
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values: unknown[] = []) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/u.test(sql)) return result<Row>([]);
      if (sql.includes("INSERT INTO public.platform_template_defaults")) return result<Row>([]);
      if (sql.startsWith("SELECT template_id,content,revision,updated_at FROM public.platform_template_defaults")) return result<Row>([{ template_id: values[0], content: defaultsContent, revision: 1, updated_at: new Date() }]);
      if (sql.includes("INSERT INTO public.platform_template_media")) {
        const [id, template_id, storage_key, media_type, , , , , , provider, cloudinary_public_id, cloudinary_version, cloudinary_format] = values;
        media.set(String(id), { id, template_id, storage_key, media_type, provider, cloudinary_public_id, cloudinary_version, cloudinary_format });
        return result<Row>([{ created_at: new Date() }]);
      }
      if (sql.includes("FROM public.platform_template_media media") && sql.includes("FOR UPDATE OF media,defaults")) {
        const row = media.get(String(values[1]));
        return result<Row>(row && row.template_id === values[0] ? [row] : []);
      }
      if (sql.startsWith("SELECT content FROM public.platform_template_defaults")) return result<Row>([{ content: defaultsContent }]);
      if (sql.includes("AS in_use")) return result<Row>([{ in_use: false }]);
      if (sql.startsWith("DELETE FROM public.platform_template_media")) { media.delete(String(values[1])); return result<Row>([]); }
      throw new Error(`Unexpected template SQL: ${sql.slice(0, 100)}`);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const first = await uploadTemplateDefaultMedia("modern-editorial", ADMIN_ID, PNG, cloud.storage, () => pool, "old.png");
  defaultsContent = { hero: { imageUrl: first.imageUrl } };
  await assert.rejects(deleteTemplateDefaultMedia("modern-editorial", first.id, cloud.storage, () => pool), (error) => error instanceof ApiError && error.statusCode === 409);
  const second = await uploadTemplateDefaultMedia("modern-editorial", ADMIN_ID, WEBP, cloud.storage, () => pool, "new.webp");
  defaultsContent = { hero: { imageUrl: second.imageUrl } };
  await deleteTemplateDefaultMedia("modern-editorial", first.id, cloud.storage, () => pool);
  assert.deepEqual(cloud.uploads.map((upload) => upload.public_id), [`platform/templates/modern-editorial/${first.id}`, `platform/templates/modern-editorial/${second.id}`]);
  assert.deepEqual(cloud.destroyed, [`platform/templates/modern-editorial/${first.id}`]);
  assert.deepEqual([...media.keys()], [second.id]);
  assert.equal(media.get(second.id)!.media_type, "image/webp");
});

/** /media/<id> for one published website image row. */
async function serveWebsiteImage(row: Record<string, unknown>, storage: MediaStorage, path: string) {
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      if (sql.includes("FROM public.media_assets AS asset")) return result<Row>([{ id: ASSET_A, content_snapshot: { hero: { imageUrl: `/media/${ASSET_A}` } }, ...row }]);
      return result<Row>([]);
    },
    release() {},
  };
  const pool: ManagedDatabasePool = { async connect() { return client; }, async end() {} };
  const server = createApp({ databasePoolProvider: () => pool, mediaStorage: storage, templateMediaStorage: storage }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test server address.");
  try { return await fetch(`http://127.0.0.1:${address.port}${path}`, { redirect: "manual" }); }
  finally { server.close(); await once(server, "close"); }
}

test("/media/<id> redirects Cloudinary images to an f_auto,q_auto URL and still serves existing storage images", async () => {
  const cloud = fakeCloudinary();
  const redirected = await serveWebsiteImage({ provider: "cloudinary", storage_key: `${ASSET_A}.png`, media_type: "image/png", cloudinary_public_id: `customers/${CUSTOMER_A}/websites/${WEBSITE_A}/${ASSET_A}`, cloudinary_version: "1765000000", cloudinary_format: "png" }, cloud.storage, `/media/${ASSET_A}?w=500`);
  assert.equal(redirected.status, 302);
  // An image uploaded before opaque folders keeps its stored public_id and still gets a signed URL.
  assert.equal(redirected.headers.get("location"), signedDelivery("f_auto,q_auto,c_limit,w_640", `customers/${CUSTOMER_A}/websites/${WEBSITE_A}/${ASSET_A}`));
  assert.equal(redirected.headers.get("cache-control"), "no-store");
  assert.match(redirected.headers.get("content-security-policy") ?? "", /img-src[^;]*https:\/\/res\.cloudinary\.com/u);
  const unknownWidth = await serveWebsiteImage({ provider: "cloudinary", storage_key: `${ASSET_A}.png`, media_type: "image/png", cloudinary_public_id: `customers/${CUSTOMER_A}/websites/${WEBSITE_A}/${ASSET_A}`, cloudinary_version: "1765000000", cloudinary_format: "png" }, cloud.storage, `/media/${ASSET_A}?w=../../x`);
  assert.match(unknownWidth.headers.get("location") ?? "", /\/s--[A-Za-z0-9_-]{8}--\/f_auto,q_auto,c_limit,w_1600\//u);

  await cloud.storage.write(`${ASSET_A}.png`, PNG);
  const old = await serveWebsiteImage({ provider: "local", storage_key: `${ASSET_A}.png`, media_type: "image/png", cloudinary_public_id: null, cloudinary_version: null, cloudinary_format: null }, cloud.storage, `/media/${ASSET_A}`);
  assert.equal(old.status, 200);
  assert.equal(old.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await old.arrayBuffer()), PNG);
  assert.deepEqual(cloud.calls, []);
});
