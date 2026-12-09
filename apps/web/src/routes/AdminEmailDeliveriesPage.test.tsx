import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { test } from "node:test";
import { AdminEmailDeliveriesPage, emailDeliveryStatusLabel } from "./AdminEmailDeliveriesPage.js";

test("email delivery overview exposes status, customer, type, date, and uncertain filters", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/email-deliveries" }, createElement(AdminEmailDeliveriesPage)));
  for (const label of ["Search customer", "Filter by delivery status", "Filter by notification type", "Created from", "Created through", "Uncertain only"]) assert.match(html, new RegExp(label, "u"));
  assert.match(html, /“Accepted” means the provider accepted the message; it does not confirm recipient delivery/u);
  assert.equal(emailDeliveryStatusLabel("accepted"), "Accepted by provider · delivery unconfirmed");
  assert.doesNotMatch(emailDeliveryStatusLabel("accepted"), /Delivered/u);
});

test("uncertain delivery detail requires evidence and duplicate-risk confirmation before resend", async () => {
  const source = await readFile(new URL("./AdminEmailDeliveryDetailPage.tsx", import.meta.url), "utf8");
  assert.match(source, /External evidence reference/u);
  assert.match(source, /The original message may already have been accepted/u);
  assert.match(source, /duplicateRiskAcknowledged/u);
  assert.match(source, /window\.confirm/u);
  assert.match(source, /The original remains uncertain/u);
  assert.match(source, /Attempt history/u);
  assert.match(source, /Reconciliation history/u);
  assert.doesNotMatch(source, /Delivered successfully/u);
});
