import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PLAN_ENTITLEMENT_FEATURES, type PublicPlanInformation } from "@habesha/contracts";
import { MarketingPricingSection } from "./MarketingPricingSection.js";

const information: PublicPlanInformation = {
  pricing: null,
  features: [...PLAN_ENTITLEMENT_FEATURES],
  plans: (["free", "basic", "premium"] as const).map((planKey) => ({
    planKey, displayName: planKey[0]!.toUpperCase() + planKey.slice(1), isActive: true,
    features: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: key === "custom_pages" ? planKey !== "free" : key === "advanced_design" ? true : key === "website_limit" ? planKey === "premium" ? null : 1 : valueType === "boolean" ? planKey === "premium" : null })),
  })),
};

test("pricing shows configured values directly and does not infer availability from registry presentation flags", () => {
  const html = renderToStaticMarkup(createElement(MarketingPricingSection, { information, loading: false, onRetry: () => undefined }));
  for (const label of ["Free", "Basic", "Premium", "Custom pages", "Advanced design", "Unlimited", "Pricing details coming soon", "/customer/register"]) assert.ok(html.includes(label), `expected pricing UI to include ${label}`);
  assert.ok(!html.includes("Not available yet"));
  assert.doesNotMatch(html, /null means unlimited/u);
  assert.ok(html.includes("Custom pages</span><span class=\"ml-2 text-muted-foreground\">Not included"));
  assert.ok(html.includes("Remove platform branding"));
  assert.doesNotMatch(html, /\$\s?\d|ETB\s?\d|USD\s?\d|annual savings/iu);
});

test("pricing keeps the full feature list in each card inside the horizontal card row", () => {
  const html = renderToStaticMarkup(createElement(MarketingPricingSection, { information, loading: false, onRetry: () => undefined }));
  assert.match(html, /class="pricing-plan-scroller mt-5 grid items-start gap-4 lg:grid-cols-3"/u);
  assert.equal((html.match(/<article class="rounded-2xl border bg-card p-5 sm:p-6/g) ?? []).length, information.plans.length);
  assert.equal((html.match(/<li class="flex items-start gap-2\.5 text-sm"/g) ?? []).length, information.plans.reduce((total, plan) => total + plan.features.length, 0));
  assert.doesNotMatch(html, /<details|View all \d+ features/u);
  assert.match(html, /Customer reviews/u);
  assert.match(html, /Your account receives its default plan\. This button does not select or assign a paid plan\./u);
});

test("pricing loading and error states are clear and retryable", () => {
  const loading = renderToStaticMarkup(createElement(MarketingPricingSection, { loading: true, onRetry: () => undefined }));
  assert.match(loading, /Loading current plan features/u);
  const error = renderToStaticMarkup(createElement(MarketingPricingSection, { loading: false, error: "Plan service unavailable.", onRetry: () => undefined }));
  assert.match(error, /Plan service unavailable/u);
  assert.match(error, /Try again/u);
});

test("pricing presentation accepts future public price and billing-period configuration", () => {
  const withConfiguredPrice: PublicPlanInformation = { ...information, pricing: [{ planKey: "basic", currency: "ETB", billingPeriod: "year", amount: 125 }] };
  const html = renderToStaticMarkup(createElement(MarketingPricingSection, { information: withConfiguredPrice, loading: false, onRetry: () => undefined }));
  assert.match(html, /ETB/u);
  assert.match(html, /year/u);
  assert.doesNotMatch(html, /Basic<\/h3><p class="mt-2 text-sm font-semibold text-\[#655b45\]">Pricing details coming soon/u);
});

test("public pricing formats configured limits and never prints internal feature keys", () => {
  const configured: PublicPlanInformation = {
    ...information,
    plans: information.plans.map((plan) => ({
      ...plan,
      features: plan.features.map((entry) => entry.key === "website_limit" ? { ...entry, value: 1 } : entry.key === "menu_item_limit" ? { ...entry, value: null } : entry.key === "gallery_image_limit" ? { ...entry, value: 30 } : entry),
    })),
  };
  const html = renderToStaticMarkup(createElement(MarketingPricingSection, { information: configured, loading: false, onRetry: () => undefined }));
  assert.match(html, /1 website/u);
  assert.match(html, /Unlimited/u);
  assert.match(html, /30 gallery images/u);
  assert.match(html, /Not included/u);
  assert.doesNotMatch(html, /remove_branding|website_limit|menu_item_limit|gallery_image_limit/u);
});

test("pricing displays scheduled promotion math and the customer payable amount",()=>{
  const promoted:PublicPlanInformation={...information,pricing:[{planKey:"basic",currency:"ETB",billingPeriod:"annual",amount:100,promotion:{id:"00000000-0000-4000-8000-000000000001",name:"Launch offer",planKey:"basic",billingPeriod:"annual",status:"active",percentage:15,baseAmount:100,discountAmount:15,finalAmount:85,startsAt:"2026-01-01T00:00:00.000Z",endsAt:"2027-02-01T00:00:00.000Z"}}]};
  const html=renderToStaticMarkup(createElement(MarketingPricingSection,{information:promoted,loading:false,onRetry:()=>undefined}));
  assert.match(html,/Launch offer/u);assert.match(html,/85\.00/u);assert.match(html,/15%/u);
});

test("Business Plus manual pricing is described as manual activation", () => {
  const manual: PublicPlanInformation = { ...information, pricing: [{ planKey: "premium", currency: "ETB", billingPeriod: "manual", amount: 6000 }] };
  const html = renderToStaticMarkup(createElement(MarketingPricingSection, { information: manual, loading: false, onRetry: () => undefined }));
  assert.match(html, /6,000\.00[^<]*· manual activation/u);
  assert.doesNotMatch(html, /\/ manual/u);
});
