import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { AdminSubscriptionsPage } from "./AdminSubscriptionsPage";
import { AdminPaymentsPage } from "./AdminPaymentsPage";
import { AdminPaymentAccountsPage } from "./AdminPaymentAccountsPage";
import { AdminPublishingApprovalPage } from "./AdminPublishingApprovalPage";

function render(location: string, page: ReactNode) {
  return renderToStaticMarkup(createElement(StaticRouter, { location }, page));
}

test("billing routes share semantic, theme-aware headings without decorative green gradients", () => {
  const pages = [
    ["/admin/subscriptions", createElement(AdminSubscriptionsPage), "Subscriptions", "Manage customer subscriptions, plan configuration, pricing, and payment operations in one workspace."],
    ["/admin/payments", createElement(AdminPaymentsPage), "Payments", "Review customer transaction references and receipts."],
    ["/admin/payment-accounts", createElement(AdminPaymentAccountsPage), "Payment Accounts", "Manage the CBE and Telebirr destinations"],
  ] as const;

  for (const [location, page, title, description] of pages) {
    const html = render(location, page);
    assert.match(html, /Platform administration \/ Billing/u);
    assert.match(html, new RegExp(`<h1[^>]*>${title}<\/h1>`, "u"));
    assert.ok(html.includes(description), `${title} description is present`);
    assert.match(html, /rounded-card border border-border\/80 bg-card p-6 shadow-raised/u);
    assert.doesNotMatch(html, /from-white|to-emerald-50|hover:bg-emerald-50|bg-emerald-50 text-primary/u);
  }
});

test("legacy request links open the Overview requests section",()=>{
  const html=render("/admin/subscriptions?tab=requests",createElement(AdminSubscriptionsPage));
  assert.match(html,/aria-label="Subscription sections"/u);
  assert.match(html,/aria-current="page"[^>]*>Plan assignments and requests/u);
});

test("publishing approval uses theme-aware surfaces and reserves green for semantic states", () => {
  const html = render("/admin/publishing-approval", createElement(AdminPublishingApprovalPage));
  assert.match(html, /Platform administration \/ Websites/u);
  assert.match(html, /<h1[^>]*>Publishing Approval<\/h1>/u);
  assert.match(html, /text-muted-foreground/u);
  assert.match(html, /bg-card/u);
  assert.doesNotMatch(html, /bg-gradient-to-br from-white to-emerald|bg-emerald-50 ring-1 ring-inset/u);
});
