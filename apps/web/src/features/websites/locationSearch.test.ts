import assert from "node:assert/strict";
import test from "node:test";
import { buildLocationSearchQueries, rankLocationResults, searchLocation } from "./locationSearch";

const result = (name: string, lat: string, lon: string, place_id?: number) => ({ name, display_name: `${name}, Addis Ababa`, lat, lon, place_id });

test("location query alternatives normalize punctuation and component order", () => {
  const queries = buildLocationSearchQueries("Abrehot, 4 kilo");
  assert.deepEqual(queries, ["Abrehot, 4 kilo", "Abrehot 4 kilo", "Abrehot", "4 kilo", "4 kilo, Abrehot"]);
  assert.deepEqual(buildLocationSearchQueries("  Abrehot ;   4   kilo "), queries);
});

test("location search falls back sequentially when the complete query has no result", async () => {
  const requested: string[] = [];
  const found = await searchLocation("Abrehot, 4 kilo", async (url) => {
    const query = new URL(String(url)).searchParams.get("q")!; requested.push(query);
    return new Response(query === "Abrehot" ? JSON.stringify([result("Abrehot", "9", "38")]) : "[]", { status: 200, headers: { "Content-Type": "application/json" } });
  });
  assert.deepEqual(requested, ["Abrehot, 4 kilo", "Abrehot 4 kilo", "Abrehot"]);
  assert.equal(found[0]?.name, "Abrehot");
});

test("results are deduplicated and ranked by matching terms", () => {
  const ranked = rankLocationResults([result("4 Kilo", "9", "38", 2), result("Abrehot 4 Kilo", "9.1", "38.1", 1), result("Abrehot 4 Kilo", "9.1", "38.1", 1)], "Abrehot, 4 kilo");
  assert.deepEqual(ranked.map((item) => item.place_id), [1, 2]);
});

test("provider errors and rate limits are surfaced", async () => {
  await assert.rejects(() => searchLocation("some place", async () => new Response("", { status: 503 })), /temporarily unavailable/u);
  await assert.rejects(() => searchLocation("another place", async () => new Response("", { status: 429 })), /busy/u);
});
