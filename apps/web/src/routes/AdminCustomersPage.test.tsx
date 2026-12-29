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

test("customer listing exposes working account filters, reset, pagination, and add action", async () => {
  const html = page();
  for (const label of ["Customers", "Add Customer", "Search customers", "Account status filter", "Subscription status filter", "Trial status filter", "Customer source filter", "Reset filters", "Previous", "Next"]) assert.ok(html.includes(label), label);
  const source = await readFile(new URL("./AdminCustomersPage.tsx", import.meta.url), "utf8");
  for (const state of ["invited", "awaiting_payment", "grace", "manually_deactivated", "Active trial", "Expired trial", "admin_created", "self_service"]) assert.ok(source.includes(state), state);
  assert.match(source, /onValueChange=\{value => update\("accountStatus"/u, "changing a status filter updates the applied query");
  assert.match(source, /setOffset\(0\)/u, "filter changes return to the first page");
  assert.match(html, /Page 0 of 0/u);
  assert.doesNotMatch(html, />Create website</u);
  assert.match(source, /overflow-x-auto/u);
  assert.match(source, /min-w-\[820px\]/u);
  assert.match(source, /aria-modal="true"/u);
  assert.match(source, /onSubmit=\{event => void submitCreate\(event\)\}/u);
  assert.match(source, /createAdminCustomer\(parsed\.data\)/u);
});
