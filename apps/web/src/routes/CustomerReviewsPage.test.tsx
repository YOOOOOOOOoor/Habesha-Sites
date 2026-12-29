import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { CustomerPortalContext, type CustomerPortalState } from "@/app/providers/CustomerPortalContext";
import { CustomerReviewsPage } from "./CustomerReviewsPage.js";

function render(enabled: boolean) {
  const state = {
    entitlements: { planKey: "free", planName: "Essential", resolvedAt: new Date().toISOString(), features: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType, operational }) => ({ key, operational, value: key === "customer_reviews" ? enabled : valueType === "boolean" ? false : null, source: "plan" as const })) },
    dashboard: { websites: [] }, notifications: [], unreadSupport: false, loading: false, retry() {}, refreshNotifications: async () => {},
  } as unknown as CustomerPortalState;
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CustomerPortalContext.Provider, { value: state }, createElement(CustomerReviewsPage))));
}

test("customer reviews show an upgrade lock when the effective entitlement is disabled", () => {
  const html = render(false);
  assert.match(html, /Customer reviews are not included in your current plan/u);
  assert.match(html, /Your existing review data is retained/u);
  assert.match(html, /View plans/u);
  assert.doesNotMatch(html, /Add a review|Delete/u);
});

test("customer reviews show visitor feedback without the paused saved testimonial library", () => {
  const html = render(true);
  assert.doesNotMatch(html, /role="tablist"/u);
  assert.match(html, /Filter reviews by visibility/u);
  assert.match(html, /Visitor reviews/u);
  assert.doesNotMatch(html, /Saved testimonials/u);
  assert.doesNotMatch(html, /Add a review|Delete/u);
});
