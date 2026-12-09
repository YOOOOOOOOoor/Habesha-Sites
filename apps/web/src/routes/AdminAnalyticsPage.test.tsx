import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminAnalyticsPage } from "./AdminAnalyticsPage.js";
import { adminAnalyticsRanges } from "./AdminAnalyticsRangeControls.js";

test("platform analytics page exposes period filtering and a clear loading state", () => {
  const html = renderToStaticMarkup(createElement(AdminAnalyticsPage));
  assert.match(html, /Platform Analytics/u);
  assert.match(html, /Reporting period/u);
  assert.deepEqual(adminAnalyticsRanges.map(({ label }) => label), ["Last 7 days", "Last 30 days", "Last 90 days", "Last year", "All time", "Custom range"]);
  assert.match(html, /Last 30 days/u);
  assert.match(html, /Loading platform analytics/u);
});
