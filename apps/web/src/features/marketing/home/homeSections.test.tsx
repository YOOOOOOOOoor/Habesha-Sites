import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { DEFAULT_HOMEPAGE_CONTENT, PLAN_ENTITLEMENT_FEATURES, resolveHomepageContent, type PublicPlanInformation } from "@habesha/contracts";
import { HomePricing, featureLine, planPrices, typeCatalogPricing } from "./HomePricing.js";
import { resolveTemplateFrame } from "./HomeHero.js";
import { Accented, sectionHref } from "./homeUi.js";
import { HomeContact, HomeFaq, toggleFaqItem } from "./HomeSections.js";
import { MarketingSiteFooter } from "./MarketingSiteFooter.js";
import type { MarketingAccountStatus } from "./MarketingSiteHeader.js";

const content = resolveHomepageContent(DEFAULT_HOMEPAGE_CONTENT);
const information: PublicPlanInformation = {
  pricing: null,
  features: [...PLAN_ENTITLEMENT_FEATURES],
  plans: (["free", "basic", "premium"] as const).map((planKey) => ({
    planKey, displayName: planKey[0]!.toUpperCase() + planKey.slice(1), isActive: true,
    features: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: key === "website_limit" ? planKey === "premium" ? null : 1 : key === "gallery_image_limit" ? 30 : valueType === "boolean" ? planKey !== "free" : null })),
  })),
};
const inRouter = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(StaticRouter, { location: "/" }, element));
const pricing = (props: { information?: PublicPlanInformation; loading?: boolean; error?: string; accountStatus?: MarketingAccountStatus }) => inRouter(createElement(HomePricing, {
  content: content.pricing, information: props.information, loading: props.loading ?? false, error: props.error, onRetry: () => undefined, accountStatus: props.accountStatus ?? "unauthenticated",
}));

test("pricing shows the configured plans and features and never invents prices", () => {
  const html = pricing({ information });
  for (const text of ["Free", "Basic", "Premium", "1 website", "Unlimited websites", "30 gallery images", "Pricing details coming soon", "href=\"/register\""]) assert.ok(html.includes(text), `expected ${text}`);
  assert.doesNotMatch(html, /ETB\s?\d|\$\s?\d/u, "no price is shown when none is configured");
  assert.doesNotMatch(html, /Monthly|Annual/u, "the period toggle needs configured prices");
  assert.doesNotMatch(html, /website_limit|gallery_image_limit|remove_branding/u);
  assert.equal((html.match(/<article class="lp-plan/gu) ?? []).length, 3);
  assert.match(html, /class="lp-plan lp-full"/u, "the last plan is the highlighted one");
  assert.match(html, /\(not included\)/u, "excluded features are announced");
});

test("pricing loading, error and empty states are clear", () => {
  assert.match(pricing({ loading: true }), /Loading current plan features/u);
  const error = pricing({ error: "Plan service unavailable." });
  assert.match(error, /role="alert"/u);
  assert.match(error, /Plan service unavailable\./u);
  assert.match(error, /Try again/u);
  assert.match(pricing({ information: { ...information, plans: [] } }), /Plans are temporarily unavailable/u);
});

test("pricing account actions follow the session", () => {
  const loading = pricing({ information, accountStatus: "loading" });
  assert.doesNotMatch(loading, /Get started|customer\/register/u);
  assert.match(loading, /lp-btn-placeholder/u, "space is kept so the cards do not jump");
  const signedIn = pricing({ information, accountStatus: "authenticated" });
  assert.doesNotMatch(signedIn, /Get started|customer\/register/u);
  assert.match(signedIn, /You are signed in/u);
  const inactive = pricing({ information: { ...information, plans: information.plans.map((plan) => plan.planKey === "basic" ? { ...plan, isActive: false } : plan) } });
  assert.match(inactive, /This plan is not currently available for requests\./u);
  assert.equal((inactive.match(/>Get started</gu) ?? []).length, 2);
});

test("configured prices, periods, manual activation and promotions are shown as configured", () => {
  const configured: PublicPlanInformation = { ...information, pricing: [
    { planKey: "basic", currency: "ETB", billingPeriod: "month", amount: 93.33 },
    { planKey: "basic", currency: "ETB", billingPeriod: "year", amount: 1000 },
    { planKey: "premium", currency: "ETB", billingPeriod: "manual", amount: 6000 },
  ] };
  assert.deepEqual(planPrices(configured, "basic", "monthly").map((price) => price.per), ["/ month"]);
  assert.deepEqual(planPrices(configured, "basic", "annual").map((price) => price.per), ["/ year"]);
  const manual = planPrices(configured, "premium", "monthly");
  assert.equal(manual.length, 1);
  assert.match(manual[0]!.amount, /6,000/u);
  assert.equal(manual[0]!.note, "manual activation");
  assert.equal(planPrices(configured, "free", "monthly").length, 0);
  const html = pricing({ information: configured });
  assert.match(html, /aria-pressed="true"[^>]*>Monthly/u, "monthly is the default period");
  assert.match(html, /No monthly price/u, "a plan without a price for the period says so");

  const promoted: PublicPlanInformation = { ...information, pricing: [{ planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 100, promotion: { id: "00000000-0000-4000-8000-000000000001", name: "Launch offer", planKey: "basic", billingPeriod: "annual", status: "active", percentage: 15, baseAmount: 100, discountAmount: 15, finalAmount: 85, startsAt: "2026-01-01T00:00:00.000Z", endsAt: "2027-02-01T00:00:00.000Z" } }] };
  const [promotion] = planPrices(promoted, "basic", "annual");
  assert.match(promotion!.amount, /85/u);
  assert.match(promotion!.note ?? "", /Launch offer/u);
  assert.match(promotion!.note ?? "", /15%/u);
});

test("feature lines read naturally for flags, limits and unlimited values", () => {
  assert.deepEqual(featureLine("Custom pages", "custom_pages", false), { text: "Custom pages", included: false });
  assert.deepEqual(featureLine("Websites", "website_limit", 1), { text: "1 website", included: true });
  assert.deepEqual(featureLine("Websites", "website_limit", null), { text: "Unlimited websites", included: true });
  assert.equal(featureLine("Gallery images", "gallery_image_limit", 0).included, false);
});

test("hero frames use visible templates only and fall back in a stable order", () => {
  const ref = { templateId: "restaurant-heritage", alt: "Sable & Stone", decorative: false };
  assert.equal(resolveTemplateFrame(ref, "desktop", "cafe-heritage", undefined), undefined, "nothing is chosen before visibility is known");
  assert.equal(resolveTemplateFrame(ref, "desktop", "cafe-heritage", new Set(["restaurant-heritage"]))?.ref.alt, "Sable & Stone");
  const fallback = resolveTemplateFrame(ref, "desktop", "cafe-heritage", new Set(["cafe-heritage"]));
  assert.equal(fallback?.templateId, "cafe-heritage");
  assert.equal(fallback?.ref.decorative, true, "a substitute frame does not borrow the chosen template's alt text");
  assert.equal(resolveTemplateFrame(ref, "mobile", "cafe-heritage", new Set(["restaurant-modern"]))?.screenshot.src, "/assets/marketing/templates/restaurant-modern-mobile.jpg", "the phone falls back to a visible template's mobile screenshot");
  assert.equal(resolveTemplateFrame(ref, "mobile", "cafe-heritage", new Set(["interior-studio"])), undefined, "no phone frame without a visible mobile screenshot");
  assert.equal(resolveTemplateFrame(ref, "desktop", "cafe-heritage", new Set()), undefined);
});

test("section links work on and off the homepage", () => {
  assert.equal(sectionHref("#pricing", true), "#pricing");
  assert.equal(sectionHref("#pricing", false), "/#pricing");
  assert.equal(sectionHref("#examples", true), "#templates");
  assert.equal(sectionHref("#home", false), "/#top");
});

test("text from homepage content is escaped and accents are emphasised only as a suffix", () => {
  const faq = { ...content.faq, items: [{ id: "x", question: "<script>alert(1)</script>?", answer: "<img src=x onerror=alert(1)>", enabled: true }, { id: "y", question: "Hidden question", answer: "Hidden answer", enabled: false }] };
  const html = inRouter(createElement(HomeFaq, { faq, showSupportLink: true }));
  assert.doesNotMatch(html, /<script>|<img src=x/u);
  assert.match(html, /&lt;script&gt;/u);
  assert.doesNotMatch(html, /Hidden question/u, "disabled questions are not shown");
  assert.equal(renderToStaticMarkup(createElement(Accented, { text: "Common questions.", accent: "questions." })), "Common <span class=\"lp-serif\">questions.</span>");
  assert.equal(renderToStaticMarkup(createElement(Accented, { text: "Common questions.", accent: "" })), "Common questions.");
});

test("FAQ answers toggle independently with accessible state and animated long-answer layout", async () => {
  const faq = { ...content.faq, items: [
    { id: "first", question: "First question?", answer: "A detailed first answer.", enabled: true },
    { id: "second", question: "A long question that wraps comfortably on a narrow phone?", answer: "A long answer. ".repeat(90), enabled: true },
  ] };
  const html = inRouter(createElement(HomeFaq, { faq, showSupportLink: false }));
  assert.match(html, /aria-expanded="true" class="lp-faq-question" id="faq-first-trigger"/u);
  assert.match(html, /aria-controls="faq-second-answer"[^>]*aria-expanded="false"/u);
  assert.match(html, /role="region" aria-labelledby="faq-second-trigger"/u);
  assert.match(html, /A long answer/u);
  assert.deepEqual([...toggleFaqItem(new Set(["first"]), "second")].sort(), ["first", "second"]);
  assert.deepEqual([...toggleFaqItem(new Set(["first"]), "first")], []);
  const css = await readFile(new URL("../../../styles/marketingHome.css", import.meta.url), "utf8");
  assert.match(css, /\.lp-faq-answer \{[^}]*grid-template-rows: 0fr[^}]*transition: grid-template-rows/u);
  assert.match(css, /\.lp-faq-item\[data-open="true"\] \.lp-faq-answer \{ grid-template-rows: 1fr/u);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.lp-faq-answer/u);
  assert.match(css, /\.lp-faq-question:focus-visible/u, "native buttons keep a clear keyboard focus ring");
});

test("contact renders only configured details", () => {
  assert.equal(inRouter(createElement(HomeContact, { contact: { ...content.contact, email: "", phone: "", whatsapp: "", address: "", facebook: "", instagram: "", telegram: "", linkedin: "", otherLinks: [] } })), "");
  const html = inRouter(createElement(HomeContact, { contact: { ...content.contact, email: "hello@example.com", phone: "", whatsapp: "", address: "", facebook: "", instagram: "", telegram: "", linkedin: "", otherLinks: [] } }));
  assert.match(html, /mailto:hello@example\.com/u);
  assert.doesNotMatch(html, /tel:/u);
});

test("the mobile footer keeps its existing navigation and has a deliberate narrow layout", async () => {
  const html = inRouter(createElement(MarketingSiteFooter, { footer: content.footer, contact: content.contact, onHomepage: true, accountStatus: "unauthenticated", visibility: content.sections.visibility }));
  for (const label of ["Product", "Your website", "Help", "Sign in", "Create an account", "Support"]) assert.ok(html.includes(label), `footer keeps ${label}`);
  const css = await readFile(new URL("../../../styles/marketingHome.css", import.meta.url), "utf8");
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*?\.lp-foot-grid \{ gap: 26px; \}/u);
  assert.match(css, /\.lp-foot-grid nav \{ display: grid; align-content: start; \}/u);
  assert.match(css, /\.lp-foot-big \{ display: grid; gap: 10px;/u);
  assert.match(css, /\.lp-foot-big \.lp-word \{ font-size: clamp\(38px, 11vw, 54px\)/u);
});

test("pricing by website type: selection options, prices, billing periods, and sign-up carry the selected type", () => {
  const configured: PublicPlanInformation = { ...information, pricing: [
    { planKey: "basic", currency: "ETB", billingPeriod: "monthly", amount: 100 },
    { planKey: "basic", currency: "ETB", billingPeriod: "annual", amount: 1000, promotion: { id: "00000000-0000-4000-8000-000000000001", name: "Launch offer", planKey: "basic", billingPeriod: "annual", status: "active", percentage: 10, baseAmount: 1000, discountAmount: 100, finalAmount: 900, startsAt: "2026-01-01T00:00:00.000Z", endsAt: "2027-01-01T00:00:00.000Z" } },
  ] };
  const types = (["restaurant", "cafe-bakery", "personal", "e-commerce"] as const).map((categoryKey) => ({ categoryKey, plans: [{ planKey: "basic" as const, planName: "Professional", monthly: categoryKey === "restaurant" ? 150 : 100, annual: categoryKey === "restaurant" ? 1500 : 1000 }] }));
  const restaurant = typeCatalogPricing(configured.pricing!, types[0]!);
  assert.equal(restaurant.find((price) => price.billingPeriod === "monthly")?.amount, 150);
  assert.deepEqual(restaurant.find((price) => price.billingPeriod === "annual")?.promotion && { base: restaurant[1]!.promotion!.baseAmount, final: restaurant[1]!.promotion!.finalAmount }, { base: 1500, final: 1350 });
  const cafe = typeCatalogPricing(configured.pricing!, types[1]!);
  assert.equal(cafe[1], configured.pricing![1], "a type with the default price shows the catalog price unchanged");

  const html = inRouter(createElement(HomePricing, { content: content.pricing, information: configured, loading: false, onRetry: () => undefined, accountStatus: "unauthenticated", websiteTypes: types }));
  assert.match(html, /What are you building\?/u);
  assert.match(html, /role="radio"[^>]*aria-checked="true"|aria-checked="true"[^>]*role="radio"/u);
  assert.match(html, /Showing prices for <b>Restaurant<\/b>/u);
  assert.match(html, /150/u);
  assert.match(html, /save 17%/u);
  assert.match(html, /Start a Restaurant website with this plan\./u);
  assert.match(html, /aria-pressed="true"[^>]*>Monthly/u, "monthly is the default billing period");
  assert.match(html, /aria-pressed="false"[^>]*>Annual/u, "annual is available as a separate selection");
  for (const label of ["Restaurant", "Caf", "Personal", "E-commerce"]) assert.match(html, new RegExp(label, "u"), `type option ${label}`);
  assert.doesNotMatch(html, /entitlement|override|snapshot|precedence/iu);

  const withoutTypes = pricing({ information: configured });
  assert.doesNotMatch(withoutTypes, /What are you building/u, "no picker without type prices");
});

test("pricing controls update the selected website type and billing period", async () => {
  const source = await readFile(new URL("./HomePricing.tsx", import.meta.url), "utf8");
  assert.match(source, /onClick=\{\(\) => setWebsiteType\(categoryKey\)\}/u);
  assert.match(source, /onClick=\{\(\) => setPeriod\("monthly"\)\}/u);
  assert.match(source, /onClick=\{\(\) => setPeriod\("annual"\)\}/u);
  assert.match(source, /state=\{selectedType \? \{ websiteType: selectedType\.categoryKey \} : undefined\}/u, "the selected website type is carried to sign-up");
});
