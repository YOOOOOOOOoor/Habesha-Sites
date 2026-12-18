import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createS3Client, createS3MediaStorage } from "./s3MediaStorage.js";
import { createMediaStorageFromSettings } from "./configuredMediaStorage.js";
import { copyPlannedMedia, planMediaCopy } from "./mediaBucketCopy.js";

const PNG_KEY = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d.png";
const JPG_KEY = "7b0c3a52-90d8-4d4f-9f1e-2a6b3c4d5e6f.jpg";
const BUCKET = "habesha-media-test";

type AnyCommand = PutObjectCommand | GetObjectCommand | DeleteObjectCommand | HeadObjectCommand;

function s3Error(name: string, status: number) {
  return Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
}

/** In-memory stand-in for S3Client: records every command and never touches the network. */
function fakeS3(options: { failWith?: (command: AnyCommand) => Error | undefined } = {}) {
  const objects = new Map<string, { body: Buffer; contentType?: string }>();
  const commands: AnyCommand[] = [];
  return {
    objects,
    commands,
    async send(command: AnyCommand): Promise<unknown> {
      commands.push(command);
      const failure = options.failWith?.(command);
      if (failure) throw failure;
      const { Bucket, Key } = command.input as { Bucket: string; Key: string };
      assert.equal(Bucket, BUCKET);
      if (command instanceof PutObjectCommand) {
        objects.set(Key, { body: Buffer.from(command.input.Body as Buffer), contentType: command.input.ContentType });
        return {};
      }
      if (command instanceof GetObjectCommand) {
        const stored = objects.get(Key);
        if (!stored) throw s3Error("NoSuchKey", 404);
        return { Body: { transformToByteArray: async () => new Uint8Array(stored.body) } };
      }
      if (command instanceof HeadObjectCommand) {
        if (!objects.has(Key)) throw s3Error("NotFound", 404);
        return {};
      }
      objects.delete(Key);
      return {};
    },
  };
}

test("s3 media storage writes, reads, and removes objects under the namespace prefix", async () => {
  const client = fakeS3();
  const storage = createS3MediaStorage({ client, bucket: BUCKET, keyPrefix: "prod/media/" });
  const png = Buffer.from([137, 80, 78, 71]);
  const jpg = Buffer.from([255, 216, 255]);

  await storage.write(PNG_KEY, png);
  await storage.write(JPG_KEY, jpg);
  assert.deepEqual([...client.objects.keys()].sort(), [`prod/media/${PNG_KEY}`, `prod/media/${JPG_KEY}`].sort());
  assert.equal(client.objects.get(`prod/media/${PNG_KEY}`)?.contentType, "image/png");
  assert.equal(client.objects.get(`prod/media/${JPG_KEY}`)?.contentType, "image/jpeg");
  const put = client.commands[0] as PutObjectCommand;
  assert.equal(put.input.ContentLength, png.length);
  assert.equal(put.input.ACL, undefined, "objects must never be written with a public ACL");

  const read = await storage.read(PNG_KEY);
  assert.ok(Buffer.isBuffer(read));
  assert.deepEqual(read, png);

  await storage.remove(PNG_KEY);
  assert.equal(client.objects.has(`prod/media/${PNG_KEY}`), false);
  assert.equal(client.objects.has(`prod/media/${JPG_KEY}`), true);
});

test("s3 media storage reports a missing object as ENOENT, like the filesystem provider", async () => {
  for (const error of [s3Error("NoSuchKey", 404), Object.assign(new Error("x"), { Code: "NoSuchKey" }), s3Error("Unknown", 404)]) {
    const storage = createS3MediaStorage({ client: fakeS3({ failWith: () => error }), bucket: BUCKET, keyPrefix: "" });
    await assert.rejects(storage.read(PNG_KEY), (thrown: NodeJS.ErrnoException) => thrown.code === "ENOENT" && !/NoSuchKey|prod/u.test(thrown.message));
  }
  const storage = createS3MediaStorage({ client: fakeS3(), bucket: BUCKET, keyPrefix: "" });
  await assert.rejects(storage.read(PNG_KEY), { code: "ENOENT" });
});

test("s3 media storage propagates provider failures other than a missing object", async () => {
  const denied = s3Error("AccessDenied", 403);
  const storage = createS3MediaStorage({ client: fakeS3({ failWith: () => denied }), bucket: BUCKET, keyPrefix: "" });
  await assert.rejects(storage.read(PNG_KEY), denied);
  await assert.rejects(storage.write(PNG_KEY, Buffer.from([1])), denied);
  await assert.rejects(storage.remove(PNG_KEY), denied);

  const missingOnDelete = createS3MediaStorage({ client: fakeS3({ failWith: () => s3Error("NotFound", 404) }), bucket: BUCKET, keyPrefix: "" });
  await missingOnDelete.remove(PNG_KEY);
});

test("s3 media storage rejects non-generated keys before calling the provider", async () => {
  const client = fakeS3();
  const storage = createS3MediaStorage({ client, bucket: BUCKET, keyPrefix: "media/" });
  for (const key of ["../outside.png", "..\\outside.png", `nested/${PNG_KEY}`, "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d.gif", ""]) {
    await assert.rejects(storage.write(key, Buffer.from([1])), /Invalid internal media storage key/u, key);
    await assert.rejects(storage.read(key), /Invalid internal media storage key/u, key);
    await assert.rejects(storage.remove(key), /Invalid internal media storage key/u, key);
  }
  assert.equal(client.commands.length, 0);
  assert.throws(() => createS3MediaStorage({ client, bucket: BUCKET, keyPrefix: "no-slash" }), /must end with a slash/u);
});

test("configured storage keeps website, template-default, and receipt media in separate namespaces", async () => {
  const client = fakeS3();
  const settings = {
    driver: "s3" as const,
    region: "us-east-1",
    bucket: BUCKET,
    accessKeyId: "test-access-key",
    secretAccessKey: "test-secret-key",
    forcePathStyle: true,
    keyPrefix: "prod/",
  };
  for (const namespace of ["media", "template-defaults", "payment-receipts"] as const) {
    await createMediaStorageFromSettings(namespace, settings, "unused", client).write(PNG_KEY, Buffer.from(namespace));
  }
  assert.deepEqual([...client.objects.keys()].sort(), [
    `prod/media/${PNG_KEY}`,
    `prod/payment-receipts/${PNG_KEY}`,
    `prod/template-defaults/${PNG_KEY}`,
  ]);
  const templateStorage = createMediaStorageFromSettings("template-defaults", settings, "unused", client);
  assert.equal((await templateStorage.read(PNG_KEY)).toString(), "template-defaults");
});

test("configured local storage keeps the existing directory layout", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "habesha-configured-media-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await createMediaStorageFromSettings("media", { driver: "local" }, root).write(PNG_KEY, Buffer.from("site"));
  await createMediaStorageFromSettings("template-defaults", { driver: "local" }, root).write(PNG_KEY, Buffer.from("template"));
  await createMediaStorageFromSettings("payment-receipts", { driver: "local" }, root).write(PNG_KEY, Buffer.from("receipt"));
  assert.equal(await readFile(join(root, PNG_KEY), "utf8"), "site");
  assert.equal(await readFile(join(root, "template-defaults", PNG_KEY), "utf8"), "template");
  assert.equal(await readFile(join(root, "payment-receipts", PNG_KEY), "utf8"), "receipt");
});

test("the S3 client honors a custom endpoint and path-style addressing", async () => {
  const client = createS3Client({
    endpoint: "https://objects.example.test",
    region: "us-east-1",
    accessKeyId: "test-access-key",
    secretAccessKey: "test-secret-key",
    forcePathStyle: true,
  });
  try {
    assert.equal(client.config.forcePathStyle, true);
    const endpoint = await client.config.endpoint?.();
    assert.equal(endpoint?.hostname, "objects.example.test");
    assert.equal(endpoint?.protocol, "https:");
  } finally {
    client.destroy();
  }
});

test("media copy plans every namespace, skips non-media files, and never overwrites", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "habesha-media-copy-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "template-defaults"));
  await mkdir(join(root, "payment-receipts"));
  await mkdir(join(root, "unexpected-folder"));
  await writeFile(join(root, PNG_KEY), "site");
  await writeFile(join(root, ".DS_Store"), "junk");
  await writeFile(join(root, "template-defaults", JPG_KEY), "template");
  await writeFile(join(root, "payment-receipts", PNG_KEY), "receipt");

  const plan = await planMediaCopy(root, "prod/");
  assert.deepEqual(plan.files.map((file) => file.objectKey), [
    `prod/media/${PNG_KEY}`,
    `prod/payment-receipts/${PNG_KEY}`,
    `prod/template-defaults/${JPG_KEY}`,
  ]);
  assert.deepEqual(plan.skipped, [join(root, ".DS_Store"), join(root, "unexpected-folder")].sort());

  const client = fakeS3();
  client.objects.set(`prod/media/${PNG_KEY}`, { body: Buffer.from("already uploaded") });
  const result = await copyPlannedMedia(plan, client, BUCKET);
  assert.deepEqual(result, { copied: 2, alreadyPresent: 1, failed: [] });
  assert.equal(client.objects.get(`prod/media/${PNG_KEY}`)?.body.toString(), "already uploaded");
  assert.equal(client.objects.get(`prod/template-defaults/${JPG_KEY}`)?.body.toString(), "template");
  assert.equal(client.objects.get(`prod/template-defaults/${JPG_KEY}`)?.contentType, "image/jpeg");
  assert.equal(client.objects.get(`prod/payment-receipts/${PNG_KEY}`)?.body.toString(), "receipt");

  const again = await copyPlannedMedia(plan, client, BUCKET);
  assert.deepEqual(again, { copied: 0, alreadyPresent: 3, failed: [] });
});

test("media copy records per-file failures and continues", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "habesha-media-copy-fail-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, PNG_KEY), "site");
  await writeFile(join(root, JPG_KEY), "site2");
  const plan = await planMediaCopy(root, "");
  const client = fakeS3({ failWith: (command) => command instanceof PutObjectCommand && command.input.Key === `media/${PNG_KEY}` ? s3Error("SlowDown", 503) : undefined });
  const result = await copyPlannedMedia(plan, client, BUCKET);
  assert.equal(result.copied, 1);
  assert.deepEqual(result.failed.map((failure) => failure.objectKey), [`media/${PNG_KEY}`]);

  assert.deepEqual(await planMediaCopy(join(root, "missing"), ""), { files: [], skipped: [] });
});
