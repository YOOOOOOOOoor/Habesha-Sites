import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { env } from "../config/env.js";
import { createApp } from "../app.js";
import type { MediaStorage } from "./mediaStorage.js";

const assetId = "1740b4d1-05c6-4bfc-9a17-d856f9ac59f2";
const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const sessionId = "50b0d584-7be4-4b75-8d92-cb6077a68741";
const sessionSecret = "B".repeat(43);
const session = { id: sessionId, secretHash: createHash("sha256").update(sessionSecret).digest("hex") };
const eligibleSnapshot = { hero: { imageUrl: `/media/${assetId}` } };
const bytes = Buffer.from("image bytes");

type CustomerState = "active-paid" | "active-trial" | "expired-subscription" | "expired-trial" | "admin-suspended" | "unpublished" | "missing-association" | "cross-website" | "unreferenced" | "template-only";

function fixture(options: { customerState?: CustomerState; templateReference?: boolean; admin?: boolean; storage?: MediaStorage; storageKey?: string } = {}) {
  const customerState = options.customerState ?? "active-paid";
  const statements: string[] = [];
  const storageReads: string[] = [];
  const storage: MediaStorage = options.storage ?? { async write() {}, async remove() {}, async read(key) { storageReads.push(key); return bytes; } };
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      statements.push(sql);
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("WITH touched AS")) {
        rows = options.admin ? [{ id: sessionId, secret_hash: session.secretHash, expires_at: new Date(Date.now() + 60_000), created_at: new Date(), last_seen_at: new Date(), user_id: adminId, email: "admin@example.test", display_name: "Platform Admin", platform_role: "admin", account_created_at: new Date() }] : [];
      } else if (sql.includes("FROM public.media_assets AS asset")) {
        assert.match(sql, /JOIN public\.websites AS site ON site\.id = asset\.website_id/u);
        assert.match(sql, /JOIN public\.customer_lifecycles AS lifecycle/u);
        assert.match(sql, /lifecycle\.subscription_state='active'/u);
        assert.match(sql, /lifecycle\.trial_state='active'/u);
        if (customerState === "active-paid" || customerState === "active-trial") rows = [{ id: assetId, storage_key: options.storageKey ?? "customer-image.png", media_type: "image/png", content_snapshot: eligibleSnapshot }];
      } else if (sql.includes("FROM public.platform_template_media media")) {
        assert.match(sql, /jsonb_path_exists/u);
        assert.match(sql, /JOIN public\.customer_lifecycles lifecycle/u);
        if (options.templateReference && ["active-paid", "active-trial", "template-only"].includes(customerState)) rows = [{ storage_key: "template-image.png", media_type: "image/jpeg" }];
      } else if (sql.includes("FROM public.platform_template_media WHERE template_id=$1 AND id=$2")) {
        assert.ok(["generated-private-1234", "cafe-heritage"].includes(String(values?.[0])));
        assert.equal(values?.[1], assetId);
        rows = [{ storage_key: "template-image.png", media_type: "image/jpeg" }];
      }
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  const app = createApp({ databasePoolProvider: () => pool, mediaStorage: storage, templateMediaStorage: storage });
  return { app, statements, storageReads };
}

async function withServer(app: ReturnType<typeof createApp>, callback: (url: string) => Promise<void>) {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await callback(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
}

test("the public media HTTP route serves eligible paid and trial websites without caching lifecycle-gated images", async () => {
  for (const state of ["active-paid", "active-trial"] as const) {
    const data = fixture({ customerState: state });
    await withServer(data.app, async (url) => {
      const response = await fetch(`${url}/media/${assetId}`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type") ?? "", /image\/png/u);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    });
    assert.deepEqual(data.storageReads, ["customer-image.png"]);
  }
});

test("expired, suspended, unpublished, unassociated, cross-site, and unreferenced customer media is not public", async () => {
  for (const state of ["expired-subscription", "expired-trial", "admin-suspended", "unpublished", "missing-association", "cross-website", "unreferenced"] as const) {
    const data = fixture({ customerState: state });
    await withServer(data.app, async (url) => {
      const response = await fetch(`${url}/media/${assetId}`);
      assert.equal(response.status, 404, state);
      assert.equal(response.headers.get("cache-control"), null, state);
    });
    assert.deepEqual(data.storageReads, [], state);
  }
});

test("built-in and generated template images are public only when referenced by an eligible published site", async () => {
  for (const templateType of ["built-in", "generated"] as const) {
    const data = fixture({ customerState: "template-only", templateReference: true });
    await withServer(data.app, async (url) => {
      const response = await fetch(`${url}/media/${assetId}`);
      assert.equal(response.status, 200, templateType);
      assert.equal(response.headers.get("content-type")?.split(";")[0], "image/jpeg");
      assert.equal(response.headers.get("cache-control"), "no-store");
    });
    assert.deepEqual(data.storageReads, ["template-image.png"], templateType);
  }
});

test("unreferenced template media and referenced template media after lifecycle expiry stay private", async () => {
  for (const options of [{ customerState: "missing-association" as const, templateReference: false }, { customerState: "expired-trial" as const, templateReference: true }]) {
    const data = fixture(options);
    await withServer(data.app, async (url) => {
      const response = await fetch(`${url}/media/${assetId}`);
      assert.equal(response.status, 404);
    });
    assert.deepEqual(data.storageReads, []);
  }
});

test("template media is private by default and remains available through authenticated no-store admin preview routes", async () => {
  const data = fixture({ customerState: "missing-association", admin: true });
  await withServer(data.app, async (url) => {
    const publicResponse = await fetch(`${url}/media/${assetId}`);
    assert.equal(publicResponse.status, 404);
    for (const path of [`/api/v1/admin/generated-templates/generated-private-1234/media/${assetId}`, `/api/v1/admin/template-defaults/cafe-heritage/media/${assetId}`]) {
      const unauthorized = await fetch(`${url}${path}`);
      assert.equal(unauthorized.status, 401);
      const authorized = await fetch(`${url}${path}`, { headers: { cookie: `habesha_session=${sessionSecret}` } });
      assert.equal(authorized.status, 200);
      assert.equal(authorized.headers.get("cache-control"), "private, no-store");
      assert.equal(authorized.headers.get("x-content-type-options"), "nosniff");
      assert.deepEqual(Buffer.from(await authorized.arrayBuffer()), bytes);
    }
  });
  assert.deepEqual(data.storageReads, ["template-image.png", "template-image.png"]);
});

test("the public media route serves bucket-backed media with the same headers and a 404 for a missing object", async () => {
  const { createS3MediaStorage } = await import("./s3MediaStorage.js");
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const storageKey = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d.png";
  const requestedKeys: string[] = [];
  let present = true;
  // Fake S3 client: no network; the bucket stays private and is read server-side only.
  const client = {
    async send(command: unknown) {
      assert.ok(command instanceof GetObjectCommand);
      requestedKeys.push(String(command.input.Key));
      if (!present) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
      return { Body: { transformToByteArray: async () => new Uint8Array(bytes) } };
    },
  };
  const storage = createS3MediaStorage({ client, bucket: "habesha-media-test", keyPrefix: "prod/media/" });
  const data = fixture({ storage, storageKey });
  await withServer(data.app, async (url) => {
    const response = await fetch(`${url}/media/${assetId}`, { redirect: "manual" });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /image\/png/u);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("content-disposition"), "inline");
    assert.equal(response.headers.get("location"), null);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);

    present = false;
    const missing = await fetch(`${url}/media/${assetId}`);
    assert.equal(missing.status, 404);
    const missingBody = await missing.text();
    assert.match(missingBody, /NOT_FOUND/u);
    assert.doesNotMatch(missingBody, /NoSuchKey|habesha-media-test|prod\/media/u);
  });
  assert.deepEqual(requestedKeys, [`prod/media/${storageKey}`, `prod/media/${storageKey}`]);
});
