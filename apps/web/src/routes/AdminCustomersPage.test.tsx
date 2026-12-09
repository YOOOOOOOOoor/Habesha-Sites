import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AdminCustomersPage } from "./AdminCustomersPage.js";

function page() {
  return renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/customers" }, createElement(AdminCustomersPage)));
}

test("customer listing exposes account search, combined status filters, reset, pagination, and add action", async () => {
  const html = page();
  for (const label of ["Customers", "Add Customer", "Search customers", "Account status filter", "Subscription status filter", "Trial status filter", "Customer source filter", "Reset filters", "Previous", "Next"]) assert.ok(html.includes(label), label);
  for (const state of ["Invited", "Awaiting payment", "Grace period", "Manually deactivated", "Active trial", "Expired trial", "Admin-created", "Self-service"]) assert.ok(html.includes(state), state);
  assert.match(html, /Page 0 of 0/u);
  assert.doesNotMatch(html, />Create website</u);
  const source = await readFile(new URL("./AdminCustomersPage.tsx", import.meta.url), "utf8");
  assert.match(source, /overflow-x-auto/u);
  assert.match(source, /min-w-\[820px\]/u);
  assert.match(source, /aria-modal="true"/u);
  assert.match(source, /onSubmit=\{event => void submitCreate\(event\)\}/u);
  assert.match(source, /createAdminCustomer\(parsed\.data\)/u);
});
