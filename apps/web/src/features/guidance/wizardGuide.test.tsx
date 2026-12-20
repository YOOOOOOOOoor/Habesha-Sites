import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { guidance } from "@/content/guidance";
import { saveCustomerGuideProgress } from "@/features/customer/customerApi";
import { apiClient } from "@/lib/apiClient";
import { firstWebsiteRedirect, isFocusedOnboarding } from "@/app/layouts/CustomerPortalLayout";
import { GuideSpot, WizardGuideCard, wizardGuideExample } from "./WizardGuideCard";
import {
  RECOMMENDED_DESIGN,
  WIZARD_GUIDE_PAGE,
  completeWizardGuideStep,
  initialWizardGuide,
  nextWizardGuideStep,
  previousWizardGuideStep,
  stepForPage,
  wizardGuideSteps,
} from "./wizardGuide";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
const all = wizardGuideSteps({ typeChoosable: true, needsConfirmation: true });
const g = guidance.wizardGuide;

test("the walkthrough covers every field in the order the customer meets them", () => {
  assert.deepEqual(all, ["business-name", "website-type", "description", "contact", "address", "design", "confirm", "create"]);
  assert.deepEqual(all.map((step) => WIZARD_GUIDE_PAGE[step]), [2, 2, 2, 2, 3, 4, 4, 4], "steps follow the wizard's pages, never jumping back");
  assert.deepEqual(wizardGuideSteps({ typeChoosable: false, needsConfirmation: false }), ["business-name", "description", "contact", "address", "design", "create"], "no type or confirmation step once the account's type is set");
});

test("the guide starts by itself only for a customer creating their first website who has not hidden or finished it", () => {
  const options = { eligible: true, page: 2, steps: all };
  assert.deepEqual(initialWizardGuide({ outcome: null, step: null }, options), { open: true, step: "business-name" });
  assert.deepEqual(initialWizardGuide({ outcome: null, step: null }, { ...options, eligible: false }), { open: false, step: undefined }, "adding another website, or a failed load, gets no guide");
  assert.deepEqual(initialWizardGuide(undefined, options), { open: false, step: undefined }, "nothing opens before the server answers");
  for (const outcome of ["hidden", "completed", "skipped"] as const) assert.equal(initialWizardGuide({ outcome, step: "description" }, options).open, false, outcome);
  assert.deepEqual(initialWizardGuide({ outcome: null, step: null }, { ...options, page: 1 }), { open: true, step: undefined }, "on the welcome page it waits, with no card, for the first field");
  assert.equal(stepForPage(all, undefined, 2), "business-name", "and starts at the business name when setup begins");
});

test("only the first-website wizard enables the guide; adding another website does not", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /useWizardGuide\(\{ eligible: loaded && !createAnother && !loadFailed, page: step, steps: guideSteps \}\)/u);
  assert.match(wizard, /guide\.finish\(\);\s*\/\/[^\n]*\n\s*await refreshOnboarding/u, "creating the website finishes the guide");
});

test("it resumes after a reload at the saved step, or at the right step for the page the wizard reopens on", () => {
  const options = { eligible: true, steps: all };
  assert.deepEqual(initialWizardGuide({ outcome: null, step: "description" }, { ...options, page: 2 }), { open: true, step: "description" });
  assert.deepEqual(initialWizardGuide({ outcome: null, step: "description" }, { ...options, page: 3 }), { open: true, step: "address" });
  assert.deepEqual(initialWizardGuide({ outcome: null, step: "not-a-step" }, { ...options, page: 4 }), { open: true, step: "design" });
  assert.equal(stepForPage(all, "address", 2, "back"), "contact", "going back lands on the previous page's last step");
});

test("completing the highlighted field moves the guide on, within the page only", () => {
  const open = { open: true, step: "business-name" as const };
  assert.deepEqual(completeWizardGuideStep(open, all, "business-name"), { open: true, step: "website-type" });
  assert.deepEqual(completeWizardGuideStep(open, all, "website-type"), { open: true, step: "description" }, "getting ahead of the guide on the same page moves it along");
  assert.equal(completeWizardGuideStep({ open: true, step: "description" }, all, "business-name").step, "description", "going back to an earlier field doesn't pull the guide back");
  assert.equal(completeWizardGuideStep({ open: true, step: "address" }, all, "design").step, "address", "a field on another page changes nothing");
  assert.equal(completeWizardGuideStep({ open: false, step: "business-name" }, all, "business-name").step, "business-name", "a hidden guide stays where it is");
  const lastOnPage = { open: true, step: "contact" as const };
  assert.equal(completeWizardGuideStep(lastOnPage, all, "contact"), lastOnPage, "the next page is reached with Continue");
  assert.deepEqual(nextWizardGuideStep(all, "contact"), { step: "address", changesPage: true });
  assert.deepEqual(previousWizardGuideStep(all, "design"), { step: "address", changesPage: true });
  assert.deepEqual(nextWizardGuideStep(all, "create"), { step: undefined, changesPage: false });
});

test("the wizard completes steps as the customer fills them in", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  for (const step of ["business-name", "website-type", "description", "design", "confirm"]) assert.match(wizard, new RegExp(`guide\\.complete\\("${step}"\\)`, "u"), step);
});

test("each step says what to write, why, where it shows, with an example for the chosen website type", () => {
  for (const step of all) {
    const copy = g.steps[step];
    assert.ok(copy.title && copy.body && copy.why && copy.where, step);
  }
  assert.equal(wizardGuideExample("business-name", "cafe-bakery"), "Buna House Café");
  assert.equal(wizardGuideExample("business-name", "restaurant"), "Habesha Kitchen");
  assert.equal(wizardGuideExample("business-name", "personal"), "Selam Tesfaye Photography");
  const html = renderToStaticMarkup(createElement(WizardGuideCard, { step: "business-name", index: 0, total: 8, type: "restaurant", onHide: () => undefined, onNext: () => undefined }));
  assert.match(html, /Guide · step 1 of 8/u);
  assert.match(html, /Why it matters/u);
  assert.match(html, /Where it shows/u);
  assert.match(html, /Habesha Kitchen/u);
  assert.match(html, />Hide guide</u);
  assert.match(html, /<aside aria-labelledby="wizard-guide-business-name-title"/u, "a labelled landmark, not a dialog that blocks the field");
  assert.doesNotMatch(html, />Back</u, "no Back on the first step");
  const last = renderToStaticMarkup(createElement(WizardGuideCard, { step: "create", index: 7, total: 8, type: "cafe-bakery", onHide: () => undefined, onBack: () => undefined }));
  assert.match(last, />Back</u);
  assert.doesNotMatch(last, />Next</u, "the last step points at the Create button instead");
});

test("the highlighted field carries its card right after it; other fields have none", () => {
  const active = renderToStaticMarkup(createElement(GuideSpot, { active: true, card: createElement("aside", null, "card"), children: createElement("input") }));
  assert.match(active, /data-guide-active="true"[^>]*><input\/><aside>card<\/aside>/u);
  const idle = renderToStaticMarkup(createElement(GuideSpot, { active: false, card: createElement("aside", null, "card"), children: createElement("input") }));
  assert.doesNotMatch(idle, /aside|data-guide-active/u);
});

test("description examples for every type can be inserted, with a live count and a tip", async () => {
  for (const type of ["cafe-bakery", "restaurant", "personal", "e-commerce"] as const) {
    const examples = g.steps.description.examples[type];
    assert.ok(examples.length >= 2 && examples.length <= 3, type);
    for (const example of examples) assert.ok(example.length >= 80 && example.length <= 250, `${type}: examples are a good length`);
  }
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /onClick=\{\(\) => insertDescriptionExample\(example\)\}/u);
  assert.match(wizard, /update\(\{ description: example \}\);/u, "the example goes into the field, where it can be edited");
  assert.match(wizard, /copy\.description\.count\(descriptionLength\)/u);
  assert.match(wizard, /copy\.description\.tip/u);
});

test("the type, design and address steps help decide: questions, a recommended design and a suggested address", async () => {
  assert.match(g.steps["website-type"].why, /can’t be changed later/u);
  assert.equal(g.recommended["cafe-bakery"], "Popular for cafés");
  assert.equal(RECOMMENDED_DESIGN["cafe-bakery"], "cafe-urban");
  assert.match(g.steps.design.body, /Preview/u);
  assert.match(g.steps.address.where, /\/site\//u);
  assert.match(g.steps.address.rules, /lowercase letters, numbers and single dashes/u);
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.match(wizard, /guideCopy\.steps\["website-type"\]\.questions\[category\]/u);
  assert.match(wizard, /recommended=\{recommended\}/u);
  assert.match(wizard, /update\(\{ slug: suggestedSlug \}\)/u);
});

test("hiding, showing and moving through the guide is saved on the server as the wizard_guide step", async () => {
  const calls: unknown[][] = [];
  const original = apiClient.put;
  apiClient.put = (async (...args: unknown[]) => { calls.push(args); return { data: { success: true, data: { guideKey: "wizard_guide", outcome: null, step: "description", updatedAt: "2026-12-20T09:00:00.000Z" } } }; }) as typeof apiClient.put;
  try {
    assert.equal((await saveCustomerGuideProgress("wizard_guide", null, "description")).step, "description");
    await saveCustomerGuideProgress("wizard_guide", "hidden", "contact");
  } finally { apiClient.put = original; }
  assert.deepEqual(calls[0]!.slice(0, 2), ["/customer/guides/wizard_guide", { outcome: null, step: "description" }]);
  assert.deepEqual(calls[1]!.slice(0, 2), ["/customer/guides/wizard_guide", { outcome: "hidden", step: "contact" }]);
});

test("until the first website exists, portal pages send a self-registered customer back to setup", () => {
  const setup = { needsFirstWebsite: true, selfService: true };
  for (const page of ["/customer/dashboard", "/customer/websites", "/customer/subscription", "/customer/account", "/customer/team"]) assert.equal(firstWebsiteRedirect(page, "", setup), "/customer/onboarding", page);
  assert.equal(firstWebsiteRedirect("/customer/onboarding", "", setup), undefined, "the wizard itself stays");
  assert.equal(firstWebsiteRedirect("/customer/onboarding", "?create=1", setup), "/customer/onboarding", "the add-another flow becomes the first-website wizard");
  assert.equal(firstWebsiteRedirect("/customer/support", "", setup), undefined, "support stays reachable");
  assert.equal(firstWebsiteRedirect("/customer/dashboard", "", { ...setup, selfService: undefined }), undefined, "nothing happens before the setup state is known");
});

test("administrator-made accounts and customers with a website are not redirected or put in the focused setup", () => {
  assert.equal(firstWebsiteRedirect("/customer/dashboard", "", { needsFirstWebsite: true, selfService: false }), undefined);
  assert.equal(firstWebsiteRedirect("/customer/dashboard", "", { needsFirstWebsite: false, selfService: true }), undefined);
  assert.equal(isFocusedOnboarding("/customer/onboarding", "", true), true);
  assert.equal(isFocusedOnboarding("/customer/onboarding", "", false), false);
  assert.equal(isFocusedOnboarding("/customer/onboarding", "?create=1", true), false, "adding another website keeps the portal menu");
  assert.equal(isFocusedOnboarding("/customer/dashboard", "", true), false);
});

test("the focused setup has no Save and leave; signing out saves the answers first", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  assert.doesNotMatch(wizard, /Save and leave/u);
  assert.match(wizard, /if \(step > 1\) await persist\(step\);[\s\S]{0,200}requestSignOut\?\.\(\);/u);
  assert.match(wizard, /\{header\.needHelp\}/u);
  const layout = await source("../../app/layouts/CustomerPortalLayout.tsx");
  assert.match(layout, /if \(focused\) return <CustomerPortalContext\.Provider value=\{portalState\}>\s*<div[^>]*><Outlet\/>\{signOutDialog\}<\/div>/u, "no sidebar, header or tab bar in the focused setup");
});
