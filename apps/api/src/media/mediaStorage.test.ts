import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createLocalMediaStorage } from "./mediaStorage.js";

const key = "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d.png";

test("local media storage writes generated files, reads bytes, rejects traversal, and removes only the requested key", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "habesha-media-test-"));
  context.after(async () => rm(directory, { recursive: true, force: true }));
  const storage = createLocalMediaStorage(directory);
  const bytes = Buffer.from([137, 80, 78, 71]);
  await storage.write(key, bytes);
  assert.deepEqual(await storage.read(key), bytes);
  await assert.rejects(storage.read("..\\outside.png"));
  await storage.remove(key);
  await assert.rejects(readFile(join(directory, key)), { code: "ENOENT" });
});
