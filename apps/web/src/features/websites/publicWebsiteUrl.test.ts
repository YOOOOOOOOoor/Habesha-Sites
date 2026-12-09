import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPublicWebsiteUrl } from "./publicWebsiteUrl.js";

test("public website URLs use the configured origin and public site route", () => {
  assert.equal(buildPublicWebsiteUrl("ccafe", "http://localhost:5173"), "http://localhost:5173/site/ccafe");
  assert.equal(buildPublicWebsiteUrl("cafe and tea", "https://sites.example.test"), "https://sites.example.test/site/cafe%20and%20tea");
});
