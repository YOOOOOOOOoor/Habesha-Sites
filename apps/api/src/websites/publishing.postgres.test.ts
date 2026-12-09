import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Pool } from "pg";
import {
  CafeWebsiteEditorContentSchema,
  type CafeWebsiteContent,
} from "@habesha/contracts";
import { env } from "../config/env.js";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { createApp } from "../app.js";
import { createDatabasePublicWebsiteService } from "../publicSites/databasePublicWebsiteService.js";
import { publishWebsite } from "./publishingService.js";
import { updateWebsiteEditorContent } from "../media/mediaService.js";
import { createIsolatedPostgresTestPool, isolatedPostgresTestPoolConfig } from "../auth/postgresTestTarget.js";
import { createLocalMediaStorage, type MediaStorage } from "../media/mediaStorage.js";

const targetIsApproved = isolatedPostgresTestPoolConfig(env.DATABASE_URL, env.DATABASE_TARGET_CLASS) !== undefined;

function createTestPool(): Pool {
  const pool = createIsolatedPostgresTestPool(env.DATABASE_URL, env.DATABASE_TARGET_CLASS, (config) => new Pool(config));
  if (!pool) throw new Error("The configured PostgreSQL target is not the approved isolated test database.");
  return pool;
}

function testPng(): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunk = (name: string, payload: Buffer) => {
    const result = Buffer.alloc(12 + payload.length);
    result.writeUInt32BE(payload.length, 0);
    result.write(name, 4, "ascii");
    payload.copy(result, 8);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", Buffer.from([0])), chunk("IEND", Buffer.alloc(0))]);
}

function createContent(slug: string, businessName = "Phase Seven Test Cafe", imageUrl?: string): CafeWebsiteContent {
  return CafeWebsiteEditorContentSchema.parse({
    templateId: "cafe",
    templateVersion: "1",
    slug,
    businessName,
    description: "Disposable PostgreSQL publishing integration fixture.",
    seo: { title: businessName, description: "Disposable PostgreSQL publishing integration fixture." },
    hero: {
      title: businessName,
      description: "A publication integration fixture.",
      ...(imageUrl ? { imageUrl, imageAlt: "Fixture cafe image" } : {}),
    },
    presentation: {
      visibleSections: { hero: true, menu: false, about: false, gallery: false, contact: false },
      theme: "forest-cream",
    },
  });
}

function createStorage(): MediaStorage {
  const files = new Map<string, Buffer>();
  return {
    async write(key, bytes) { files.set(key, Buffer.from(bytes)); },
    async read(key) {
      const value = files.get(key);
      if (!value) throw Object.assign(new Error("Fixture media is missing."), { code: "ENOENT" });
      return Buffer.from(value);
    },
    async remove(key) { files.delete(key); },
  };
}

interface Fixture {
  userId: string;
  websiteId: string;
  mediaId: string;
  slug: string;
  content: CafeWebsiteContent;
  storage: MediaStorage;
}

async function insertFixture(client: { query(sql: string, values?: unknown[]): Promise<unknown> }, withMedia = false, storage = createStorage()): Promise<Fixture> {
  const userId = randomUUID();
  const websiteId = randomUUID();
  const mediaId = randomUUID();
  const slug = `phase7-${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const content = createContent(slug, "Phase Seven Test Cafe", withMedia ? `/media/${mediaId}` : undefined);

  await client.query(
    `INSERT INTO public.users (id, email, password_hash, display_name, platform_role, is_active)
     VALUES ($1, $2, $3, $4, 'admin', true)`,
    [userId, `phase7-${userId}@example.test`, "integration-test-only", "Phase Seven Test Admin"],
  );
  await client.query(
    `INSERT INTO public.websites (id, slug, status, created_by_user_id)
     VALUES ($1, $2, 'active', $3)`,
    [websiteId, slug, userId],
  );
  await client.query(
    `INSERT INTO public.website_drafts
       (website_id, template_key, template_revision, content, revision, updated_by_user_id)
     VALUES ($1, 'cafe', '1', $2::jsonb, 1, $3)`,
    [websiteId, JSON.stringify(content), userId],
  );
  if (withMedia) {
    const bytes = testPng();
    await storage.write(`${mediaId}.png`, bytes);
    await client.query(
      `INSERT INTO public.media_assets
         (id, website_id, provider, storage_key, media_type, width, height, size_bytes, created_by_user_id)
       VALUES ($1, $2, 'local', $3, 'image/png', 1, 1, $4, $5)`,
      [mediaId, websiteId, `${mediaId}.png`, bytes.length, userId],
    );
  }
  return { userId, websiteId, mediaId, slug, content, storage };
}

function nestedTransactionPool(client: DatabaseClient, options: { onWebsiteLock?: () => void; failPublishEvent?: boolean } = {}): ManagedDatabasePool {
  return {
    async connect() {
      return {
        async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
          if (sql === "BEGIN") return client.query<Row>("SAVEPOINT phase7_service_transaction");
          if (sql === "COMMIT") return client.query<Row>("RELEASE SAVEPOINT phase7_service_transaction");
          if (sql === "ROLLBACK") {
            await client.query("ROLLBACK TO SAVEPOINT phase7_service_transaction");
            return client.query<Row>("RELEASE SAVEPOINT phase7_service_transaction");
          }
          if (sql.includes("FROM public.websites WHERE id = $1 FOR UPDATE")) options.onWebsiteLock?.();
          if (options.failPublishEvent && sql.includes("'website.published'")) {
            throw new Error("Injected failure at the publication activity-event boundary.");
          }
          return client.query<Row>(sql, values);
        },
        release() {},
      } as DatabaseClient;
    },
    async end() {},
  };
}

async function withFixture<T>(operation: (fixture: Fixture, client: DatabaseClient, servicePool: ManagedDatabasePool, pool: Pool) => Promise<T>, withMedia = false, storage?: MediaStorage): Promise<T> {
  const pool = createTestPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const fixture = await insertFixture(client, withMedia, storage);
    const servicePool = nestedTransactionPool(client);
    return await operation(fixture, client as unknown as DatabaseClient, servicePool, pool);
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await pool.end();
  }
}

async function countForWebsite(client: DatabaseClient, websiteId: string) {
  const result = await client.query<{
    published_version_id: string | null;
    versions: string | number;
    publish_events: string | number;
  }>(
    `SELECT site.published_version_id,
       (SELECT count(*) FROM public.website_versions AS version WHERE version.website_id = site.id) AS versions,
       (SELECT count(*) FROM public.activity_events AS event WHERE event.website_id = site.id AND event.action_type = 'website.published') AS publish_events
     FROM public.websites AS site WHERE site.id = $1`,
    [websiteId],
  );
  return result.rows[0];
}

function assertPgBigint(actual: string | number | undefined, expected: bigint): void {
  assert.notEqual(actual, undefined);
  assert.equal(BigInt(String(actual)), expected);
}

async function withHttpServer(app: ReturnType<typeof createApp>, callback: (baseUrl: string) => Promise<void>) {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("PostgreSQL first publication writes the immutable version, live pointer, and actor event", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => withFixture(async (fixture, client, servicePool) => {
  const publication = await publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => servicePool, fixture.storage);
  const pointer = await client.query<{ published_version_id: string }>("SELECT published_version_id FROM public.websites WHERE id = $1", [fixture.websiteId]);
  const version = await client.query<{ id: string; version_number: number; content_snapshot: CafeWebsiteContent; published_by_user_id: string }>(
    "SELECT id, version_number, content_snapshot, published_by_user_id FROM public.website_versions WHERE website_id = $1",
    [fixture.websiteId],
  );
  const event = await client.query<{ actor_user_id: string; target_id: string }>(
    "SELECT actor_user_id, target_id FROM public.activity_events WHERE website_id = $1 AND action_type = 'website.published'",
    [fixture.websiteId],
  );
  assert.equal(publication.versionNumber, 1);
  assert.equal(pointer.rows[0]?.published_version_id, publication.publishedVersionId);
  assert.equal(version.rows.length, 1);
  assert.equal(version.rows[0]?.version_number, 1);
  assert.deepEqual(version.rows[0]?.content_snapshot, fixture.content);
  assert.equal(version.rows[0]?.published_by_user_id, fixture.userId);
  assert.equal(event.rows.length, 1);
  assert.equal(event.rows[0]?.actor_user_id, fixture.userId);
  assert.equal(event.rows[0]?.target_id, publication.publishedVersionId);
}));

test("PostgreSQL draft edits remain unpublished until republish, which appends a linked version", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => withFixture(async (fixture, client, servicePool) => {
  const first = await publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => servicePool, fixture.storage);
  const changed = createContent(fixture.slug, "Updated Phase Seven Cafe");
  const saved = await updateWebsiteEditorContent(fixture.websiteId, { expectedRevision: 1, expiresAt: null, content: changed }, fixture.userId, () => servicePool);
  assert.equal(saved.revision, 2);

  const resolver = createDatabasePublicWebsiteService(() => servicePool);
  const beforeRepublish = await resolver.resolveBySlug(fixture.slug);
  assert.equal(beforeRepublish.state, "published");
  if (beforeRepublish.state === "published") assert.equal((beforeRepublish.data as CafeWebsiteContent).businessName, fixture.content.businessName);

  const second = await publishWebsite(fixture.websiteId, { expectedRevision: 2 }, fixture.userId, () => servicePool, fixture.storage);
  const versions = await client.query<{ id: string; version_number: number; source_version_id: string | null; content_snapshot: CafeWebsiteContent }>(
    "SELECT id, version_number, source_version_id, content_snapshot FROM public.website_versions WHERE website_id = $1 ORDER BY version_number",
    [fixture.websiteId],
  );
  const afterRepublish = await resolver.resolveBySlug(fixture.slug);
  assert.equal(versions.rows.length, 2);
  assert.equal(versions.rows[0]?.id, first.publishedVersionId);
  assert.equal(versions.rows[0]?.version_number, 1);
  assert.equal(versions.rows[0]?.source_version_id, null);
  assert.equal(versions.rows[1]?.id, second.publishedVersionId);
  assert.equal(versions.rows[1]?.version_number, 2);
  assert.equal(versions.rows[1]?.source_version_id, first.publishedVersionId);
  assert.deepEqual(versions.rows[0]?.content_snapshot, fixture.content);
  assert.deepEqual(versions.rows[1]?.content_snapshot, changed);
  assert.equal(afterRepublish.state, "published");
  if (afterRepublish.state === "published") assert.equal((afterRepublish.data as CafeWebsiteContent).businessName, changed.businessName);
  assertPgBigint((await countForWebsite(client, fixture.websiteId))?.versions, 2n);
}));

test("PostgreSQL publishing rejects stale revisions and invalid snapshots without moving the current pointer", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => withFixture(async (fixture, client, servicePool) => {
  const first = await publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => servicePool, fixture.storage);
  await assert.rejects(
    publishWebsite(fixture.websiteId, { expectedRevision: 0 }, fixture.userId, () => servicePool, fixture.storage),
    (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_REVISION_CONFLICT",
  );
  await client.query("UPDATE public.website_drafts SET content = $2::jsonb WHERE website_id = $1", [fixture.websiteId, JSON.stringify({ templateId: "unsupported" })]);
  await assert.rejects(
    publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => servicePool, fixture.storage),
    (error: unknown) => error instanceof ApiError && error.code === "WEBSITE_CONTENT_INVALID",
  );
  const persisted = await countForWebsite(client, fixture.websiteId);
  assert.equal(persisted?.published_version_id, first.publishedVersionId);
  assertPgBigint(persisted?.versions, 1n);
  assertPgBigint(persisted?.publish_events, 1n);
}));

test("PostgreSQL transaction rollback removes a version, pointer change, and publication event together", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => withFixture(async (fixture, client) => {
  const failingPool = nestedTransactionPool(client, { failPublishEvent: true });
  await assert.rejects(
    publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => failingPool, fixture.storage),
    /Injected failure at the publication activity-event boundary/u,
  );
  assert.deepEqual(await countForWebsite(client, fixture.websiteId), {
    published_version_id: null,
    versions: "0",
    publish_events: "0",
  });
}));

test("PostgreSQL serializes concurrent publishes on the website row lock", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const pool = createTestPool();
  const seed = await pool.connect();
  let seedReleased = false;
  let fixture: Fixture | undefined;
  let clientA: DatabaseClient | undefined;
  let clientB: DatabaseClient | undefined;
  let rollbackA = false;
  let rollbackB = false;
  let publishB: Promise<Awaited<ReturnType<typeof publishWebsite>>> | undefined;
  try {
    await seed.query("BEGIN");
    fixture = await insertFixture(seed);
    await seed.query("COMMIT");
    seed.release();
    seedReleased = true;

    const pgA = await pool.connect();
    const pgB = await pool.connect();
    clientA = pgA as unknown as DatabaseClient;
    clientB = pgB as unknown as DatabaseClient;
    await pgA.query("BEGIN"); rollbackA = true;
    await pgB.query("BEGIN"); rollbackB = true;

    const poolA = nestedTransactionPool(clientA);
    const firstPublish = await publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => poolA, fixture.storage);
    assert.equal(firstPublish.versionNumber, 1);

    let secondLockAttempt!: () => void;
    const lockAttempted = new Promise<void>((resolve) => { secondLockAttempt = resolve; });
    const poolB = nestedTransactionPool(clientB, { onWebsiteLock: secondLockAttempt });
    let secondFinished = false;
    publishB = publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => poolB, fixture.storage)
      .finally(() => { secondFinished = true; });
    await lockAttempted;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(secondFinished, false, "second publish must wait for the first website row lock");

    await pgA.query("ROLLBACK"); rollbackA = false;
    const secondPublish = await publishB;
    assert.equal(secondPublish.versionNumber, 1);
    await pgB.query("ROLLBACK"); rollbackB = false;

    const state = await pool.query<{ published_version_id: string | null; versions: string }>(
      `SELECT site.published_version_id,
         (SELECT count(*) FROM public.website_versions AS version WHERE version.website_id = site.id) AS versions
       FROM public.websites AS site WHERE site.id = $1`,
      [fixture.websiteId],
    );
    assert.equal(state.rows[0]?.published_version_id, null);
    assert.equal(state.rows[0]?.versions, "0");
  } finally {
    if (rollbackA && clientA) await clientA.query("ROLLBACK").catch(() => undefined);
    if (publishB) await publishB.catch(() => undefined);
    if (rollbackB && clientB) await clientB.query("ROLLBACK").catch(() => undefined);
    if (clientA) clientA.release();
    if (clientB) clientB.release();
    if (!seedReleased) {
      await seed.query("ROLLBACK").catch(() => undefined);
      seed.release();
    }
    if (fixture) {
      await pool.query("DELETE FROM public.activity_events WHERE website_id = $1", [fixture.websiteId]);
      await pool.query("DELETE FROM public.media_assets WHERE website_id = $1", [fixture.websiteId]);
      await pool.query("DELETE FROM public.website_drafts WHERE website_id = $1", [fixture.websiteId]);
      await pool.query("DELETE FROM public.websites WHERE id = $1", [fixture.websiteId]);
      await pool.query("DELETE FROM public.users WHERE id = $1", [fixture.userId]);
    } else {
      await seed.query("ROLLBACK").catch(() => undefined);
      seed.release();
    }
    await pool.end();
  }
});

test("PostgreSQL triggers reject updates and deletes of published website versions", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => withFixture(async (fixture, client, servicePool) => {
  const publication = await publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => servicePool, fixture.storage);
  const immutableError = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "55000");

  await client.query("SAVEPOINT phase7_try_version_update");
  await assert.rejects(client.query("UPDATE public.website_versions SET version_number = 99 WHERE id = $1", [publication.publishedVersionId]), immutableError);
  await client.query("ROLLBACK TO SAVEPOINT phase7_try_version_update");
  await client.query("RELEASE SAVEPOINT phase7_try_version_update");

  await client.query("SAVEPOINT phase7_try_version_delete");
  await assert.rejects(client.query("DELETE FROM public.website_versions WHERE id = $1", [publication.publishedVersionId]), immutableError);
  await client.query("ROLLBACK TO SAVEPOINT phase7_try_version_delete");
  await client.query("RELEASE SAVEPOINT phase7_try_version_delete");

  const remaining = await client.query("SELECT id FROM public.website_versions WHERE id = $1", [publication.publishedVersionId]);
  assert.equal(remaining.rowCount, 1);
}));

test("PostgreSQL public route resolves only the live snapshot and enforces unpublished, suspended, and expired states", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => withFixture(async (fixture, client, servicePool) => {
  const app = createApp({
    databasePoolProvider: () => servicePool,
    publicWebsiteService: createDatabasePublicWebsiteService(() => servicePool),
    publicWebsiteRenderer: { render(_url, data) { return `<main>${data.businessName}</main>`; } },
    mediaStorage: fixture.storage,
  });
  await withHttpServer(app, async (baseUrl) => {
    const missing = await fetch(`${baseUrl}/site/${fixture.slug}-missing`);
    assert.equal(missing.status, 404);

    const unpublished = await fetch(`${baseUrl}/site/${fixture.slug}`);
    assert.equal(unpublished.status, 404);
    assert.equal((await unpublished.json() as { code: string }).code, "WEBSITE_UNPUBLISHED");

    await publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => servicePool, fixture.storage);
    const live = await fetch(`${baseUrl}/site/${fixture.slug}`);
    assert.equal(live.status, 200);
    assert.match(await live.text(), /Phase Seven Test Cafe/u);
    assert.equal(live.headers.get("cache-control"), "no-store");

    const changedDraft = createContent(fixture.slug, "Private Draft Cafe");
    await updateWebsiteEditorContent(fixture.websiteId, { expectedRevision: 1, expiresAt: null, content: changedDraft }, fixture.userId, () => servicePool);
    const unchangedLive = await fetch(`${baseUrl}/site/${fixture.slug}`);
    assert.equal(unchangedLive.status, 200);
    const unchangedLiveHtml = await unchangedLive.text();
    assert.match(unchangedLiveHtml, /Phase Seven Test Cafe/u);
    assert.doesNotMatch(unchangedLiveHtml, /Private Draft Cafe/u);

        const republished = await publishWebsite(fixture.websiteId, { expectedRevision: 2 }, fixture.userId, () => servicePool, fixture.storage);
        const updatedLive = await fetch(`${baseUrl}/site/${fixture.slug}`);
        assert.equal(updatedLive.status, 200);
        assert.match(await updatedLive.text(), /Private Draft Cafe/u);
        const pointer = await client.query<{ published_version_id: string }>(
          "SELECT published_version_id FROM public.websites WHERE id = $1",
          [fixture.websiteId],
        );
        assert.equal(pointer.rows[0]?.published_version_id, republished.publishedVersionId);

    await client.query("UPDATE public.websites SET status = 'suspended' WHERE id = $1", [fixture.websiteId]);
    const suspended = await fetch(`${baseUrl}/site/${fixture.slug}`);
    assert.equal(suspended.status, 503);
    assert.match(await suspended.text(), /temporarily unavailable/u);

    await client.query("UPDATE public.websites SET status = 'active', expires_at = transaction_timestamp() - interval '1 day' WHERE id = $1", [fixture.websiteId]);
    const expired = await fetch(`${baseUrl}/site/${fixture.slug}`);
    assert.equal(expired.status, 503);
    assert.match(await expired.text(), /hosting period has ended/u);
  });
}));

test("PostgreSQL media delivery blocks draft-only assets and serves published assets only while live", {
  skip: !targetIsApproved ? "requires the explicitly classified isolated PostgreSQL test target" : false,
}, async () => {
  const storageDirectory = await mkdtemp(join(tmpdir(), "habesha-phase7-media-"));
  const storage = createLocalMediaStorage(storageDirectory);
  try {
    await withFixture(async (fixture, client, servicePool) => {
      const draft = await client.query<{ id: string; website_id: string; storage_key: string }>(
        "SELECT id, website_id, storage_key FROM public.media_assets WHERE id = $1",
        [fixture.mediaId],
      );
      assert.equal(draft.rows.length, 1);
      assert.equal(draft.rows[0]?.website_id, fixture.websiteId);
      assert.equal(draft.rows[0]?.storage_key, `${fixture.mediaId}.png`);
      assert.deepEqual(await storage.read(draft.rows[0]!.storage_key), testPng());

      const app = createApp({ databasePoolProvider: () => servicePool, mediaStorage: fixture.storage });
      await withHttpServer(app, async (baseUrl) => {
        const draftOnly = await fetch(`${baseUrl}/media/${fixture.mediaId}`);
        assert.equal(draftOnly.status, 404);

        await publishWebsite(fixture.websiteId, { expectedRevision: 1 }, fixture.userId, () => servicePool, fixture.storage);
        const publishedRow = await client.query<{ content_snapshot: CafeWebsiteContent }>(
          `SELECT version.content_snapshot FROM public.websites AS site
           JOIN public.website_versions AS version ON version.id = site.published_version_id AND version.website_id = site.id
           WHERE site.id = $1`,
          [fixture.websiteId],
        );
        assert.equal(publishedRow.rows.length, 1);
        assert.equal(publishedRow.rows[0]?.content_snapshot.hero.imageUrl, `/media/${fixture.mediaId}`);

        const published = await fetch(`${baseUrl}/media/${fixture.mediaId}`);
        assert.equal(published.status, 200);
        assert.equal(published.headers.get("content-type"), "image/png");
        assert.deepEqual(Buffer.from(await published.arrayBuffer()), testPng());

        const changedDraft = createContent(fixture.slug, "Draft Without Image");
        await updateWebsiteEditorContent(fixture.websiteId, { expectedRevision: 1, expiresAt: null, content: changedDraft }, fixture.userId, () => servicePool);
        const stillPublished = await fetch(`${baseUrl}/media/${fixture.mediaId}`);
        assert.equal(stillPublished.status, 200);

        await client.query("UPDATE public.websites SET status = 'suspended' WHERE id = $1", [fixture.websiteId]);
        const suspended = await fetch(`${baseUrl}/media/${fixture.mediaId}`);
        assert.equal(suspended.status, 404);

        await client.query("UPDATE public.websites SET status = 'active', expires_at = transaction_timestamp() - interval '1 day' WHERE id = $1", [fixture.websiteId]);
        const expired = await fetch(`${baseUrl}/media/${fixture.mediaId}`);
        assert.equal(expired.status, 404);
      });
    }, true, storage);
  } finally {
    await rm(storageDirectory, { recursive: true });
  }
});
