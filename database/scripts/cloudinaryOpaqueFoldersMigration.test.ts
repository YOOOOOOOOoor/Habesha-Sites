import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = (name: string) => readFile(new URL(`../migrations/${name}`, import.meta.url), "utf8");
const checkPattern = (sql: string) => new RegExp(/cloudinary_public_id ~ '([^']+)'/u.exec(sql)![1]!, "u");

test("0090 only widens the media_assets Cloudinary public_id check, under its own name", async () => {
  const sql = await read("0090_cloudinary_opaque_folders.sql");
  assert.match(sql, /DROP CONSTRAINT media_assets_cloudinary_public_id_check,\s+ADD CONSTRAINT media_assets_cloudinary_public_id_check CHECK/u);
  assert.doesNotMatch(sql, /\b(UPDATE|DELETE FROM|TRUNCATE|RENAME|DROP TABLE|DROP COLUMN)\b/u, "no row, table or column changes");
});

test("0090 accepts the opaque folders and every public_id 0088 accepted, and nothing else", async () => {
  const before = checkPattern(await read("0088_cloudinary_image_hosting.sql"));
  const after = checkPattern(await read("0090_cloudinary_opaque_folders.sql"));
  const asset = "4e9c6e2c-7b1a-4a5a-9d6e-ad3b5e6f7081";
  const account = "0a5e2a8e-3d76-4c1c-9f2a-6f9d1a2b3c4d";
  const website = "2c7a4c0a-5f98-4e3e-9b4c-8b1f3c4d5e6f";
  const key = "0123456789abcdef0123456789abcdef";
  for (const existing of [`customers/${account}/websites/${website}/${asset}`, `dev/customers/${account}/library/${asset}`, `customers/unassigned/websites/${website}/${asset}`]) {
    assert.match(existing, before, existing);
    assert.match(existing, after, `still valid: ${existing}`);
  }
  for (const opaque of [`sites/${key}/${asset}`, `dev/sites/${key}/${asset}`, `library/${asset}`, `staging/library/${asset}`]) assert.match(opaque, after, opaque);
  for (const invalid of [`sites/${website}/${asset}`, `sites/${key}/../${asset}`, `platform/homepage/${asset}`, `library/${key}/${asset}`, `sites/${key.toUpperCase()}/${asset}`]) {
    assert.doesNotMatch(invalid, after, invalid);
  }
});
