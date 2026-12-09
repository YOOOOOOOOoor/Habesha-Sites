import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { LockedAnalyticsPreview } from "./LockedAnalyticsPreview.js";

test("locked analytics preview shows the access state and selected period without fabricated report values", () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LockedAnalyticsPreview, { from: "2026-10-19", to: "2026-11-17" })));
  assert.match(html, /aria-label="Visitor analytics plan preview"/u);
  assert.match(html, /Dashboard locked/u);
  assert.match(html, /Your analytics history is being collected/u);
  assert.match(html, /2026-10-19 to 2026-11-17/u);
  assert.match(html, /View plans/u);
  assert.doesNotMatch(html, /traffic-chart|real visitor count|\d+ page views/u);
});
