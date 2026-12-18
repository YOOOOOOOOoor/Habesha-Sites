import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = () => readFile(new URL("../migrations/0088_cloudinary_image_hosting.sql", import.meta.url), "utf8");

test("0088 only adds Cloudinary location columns, defaults and constraints that existing rows already satisfy", async () => {
  const sql = await read();
  for (const table of ["media_assets", "platform_template_media", "platform_homepage_media"]) {
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${table}\\s+ADD COLUMN`, "u"), table);
  }
  assert.match(sql, /ADD COLUMN cloudinary_public_id text,/u, "nullable: storage rows have none");
  assert.match(sql, /ADD COLUMN provider text NOT NULL DEFAULT 'storage'/u, "existing platform rows become storage rows");
  assert.match(sql, /provider <> 'cloudinary' AND cloudinary_public_id IS NULL/u, "existing media_assets rows ('local') pass the location check");
  assert.doesNotMatch(sql, /\b(UPDATE|DELETE FROM|DROP TABLE|DROP COLUMN|TRUNCATE|RENAME)\b/u, "no data or column is rewritten or removed");
  assert.doesNotMatch(sql, /payment_receipt/iu, "private payment receipts are not involved");
});

test("0088 only widens the replaced platform checks (adds WebP) under their original names", async () => {
  const sql = await read();
  const dropped = [...sql.matchAll(/DROP CONSTRAINT (\w+)/gu)].map((match) => match[1]);
  assert.deepEqual(dropped, ["platform_template_media_media_type_check", "platform_template_media_storage_key_check", "platform_homepage_media_media_type_check", "platform_homepage_media_storage_key_check"]);
  for (const name of dropped) assert.match(sql, new RegExp(`ADD CONSTRAINT ${name}\\s+CHECK`, "u"), `${name} is re-added`);
  assert.equal((sql.match(/media_type IN \('image\/jpeg','image\/png','image\/webp'\)/gu) ?? []).length, 2);
  assert.equal((sql.match(/\\\.\(jpg\|png\|webp\)\$'\)/gu) ?? []).length, 2, "storage keys keep the generated <uuid>.<ext> shape");
});

test("0088 pins Cloudinary public ids to the server-chosen folders", async () => {
  const sql = await read();
  assert.match(sql, /customers\/\[0-9a-z-\]\+\/\(websites\/\[0-9a-f-\]\{36\}\|library\)/u);
  assert.match(sql, /platform\/templates\/\[a-z0-9-\]\+\/\[0-9a-f-\]\{36\}/u);
  assert.match(sql, /platform\/homepage\/\[0-9a-f-\]\{36\}/u);
  assert.equal((sql.match(/CREATE UNIQUE INDEX \w+_cloudinary_public_id_unique/gu) ?? []).length, 3);
});
