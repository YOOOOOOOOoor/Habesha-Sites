import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("customer review library migration preserves existing website media and creates owner-scoped review selections",async()=>{
 const sql=await readFile(new URL("../migrations/0031_customer_review_library.sql",import.meta.url),"utf8");
 assert.match(sql,/ALTER COLUMN website_id DROP NOT NULL/u);
 assert.match(sql,/CHECK \(\(website_id IS NOT NULL AND owner_user_id IS NULL\) OR \(website_id IS NULL AND owner_user_id IS NOT NULL\)\)/u);
 assert.match(sql,/CREATE TABLE public\.customer_review_library/u);
 assert.match(sql,/FOREIGN KEY \(owner_user_id, photo_asset_id\)/u);
 assert.match(sql,/CREATE TABLE public\.website_customer_review_selections/u);
 assert.match(sql,/FOREIGN KEY \(website_id, owner_user_id\)/u);
 assert.match(sql,/UNIQUE \(website_id, display_order\)/u);
 assert.doesNotMatch(sql,/UPDATE public\.|DELETE FROM public\.|TRUNCATE /iu);
});
