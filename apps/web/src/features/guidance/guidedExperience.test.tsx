import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { guidance } from "@/content/guidance";
import { GuidedField } from "@/features/customer/GuidedField";
import { WebsiteTypeChooser, WebsiteTypeConfirmation } from "@/features/customer/WebsiteTypeChooser";
import { fetchCustomerGuideProgress, saveCustomerGuideProgress } from "@/features/customer/customerApi";
import { apiClient } from "@/lib/apiClient";
import { closeTour, initialTourState, restartTour, studioTourSteps, workspaceTourSteps } from "./editorTour";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
const text = (value: string) => value.replaceAll("&", "&amp;").replaceAll("’", "’");

test("wizard fields show plain-language help, linked to the input, with more detail behind a ? button", () => {
  const html = renderToStaticMarkup(createElement(GuidedField, { label: "Business name", guide: guidance.wizard.fields.businessName, children: (field) => createElement("input", field) }));
  assert.match(html, /Shown at the top of your website and in Google results\./u);
  assert.match(html, /<input id="([^"]+)" aria-describedby="\1-help"\/>/u, "the help line is read with the field");
  assert.match(html, /aria-expanded="false" aria-label="More about Business name"/u);
  assert.match(html, /hidden="" id="[^"]+-more">Use the name customers know you by[^<]*Example: Buna House Café\./u);
  const optional = renderToStaticMarkup(createElement(GuidedField, { label: "Business phone", optional: true, guide: guidance.wizard.fields.phone, children: (field) => createElement("input", field) }));
  assert.match(optional, /\(optional\)/u);
  assert.match(optional, /Many customers would rather call than type a message\./u, "optional fields say why they are useful");
});

test("every wizard field uses the guided help, from the shared strings module", async () => {
  const wizard = await source("../../routes/CustomerOnboardingPage.tsx");
  for (const field of ["businessName", "description", "phone", "email", "address", "slug"]) assert.match(wizard, new RegExp(`guide=\\{copy\\.fields\\.${field}\\}`, "u"), field);
  assert.match(wizard, /copy\.designs\.intro/u);
  assert.match(wizard, /ConfirmationDialog title=\{copy\.confirmDialog\.title/u, "changing the website type asks once more before creating");
  assert.match(wizard, /type="tel"/u);
  assert.match(wizard, /type="email"/u);
});

test("the website type explains what it decides, that it is permanent, and how to choose", () => {
  const html = renderToStaticMarkup(createElement(WebsiteTypeChooser, { allowed: ["restaurant", "cafe-bakery"], value: "restaurant", onChange: () => undefined, types: undefined, designCounts: {} }));
  assert.match(html, /decides which designs and which prices you get/u);
  assert.match(html, new RegExp(text(guidance.wizard.websiteType.permanent).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"));
  assert.match(html, /Which type should I choose\?/u);
  assert.match(html, /Pick Restaurant if you serve full meals/u);
});

test("the review step says what the type locks, what it does not, and what to do if unsure", () => {
  const html = renderToStaticMarkup(createElement(WebsiteTypeConfirmation, { category: "restaurant", checked: false, onChange: () => undefined }));
  assert.match(html, /Your account will be a Restaurant account/u);
  assert.match(html, /Can’t be changed later/u);
  assert.match(html, /The website type for every website on this account/u);
  assert.match(html, /The prices you pay \(Restaurant plans\)/u);
  assert.match(html, /You can still change/u);
  assert.match(html, /All text, menus, products and photos/u);
  assert.match(html, /Not sure\? Go back/u);
  assert.match(html, /type="checkbox"/u);
});

test("the editor tour starts automatically only for a customer who has never finished or skipped it", () => {
  assert.deepEqual(initialTourState({ outcome: null }, true), { open: true, seen: false });
  assert.deepEqual(initialTourState({ outcome: "completed" }, true), { open: false, seen: true });
  assert.deepEqual(initialTourState({ outcome: "skipped" }, true), { open: false, seen: true });
  assert.deepEqual(initialTourState({ outcome: null }, false), { open: false, seen: false }, "administrators only open it from the help button");
  assert.deepEqual(initialTourState(undefined, true), { open: false, seen: true }, "nothing opens before the server answers");
});

test("finishing or skipping the tour is saved for customers, and the help button restarts it", () => {
  assert.deepEqual(closeTour({ open: true, seen: false }, "skipped", true), { state: { open: false, seen: true }, save: "skipped" });
  assert.deepEqual(closeTour({ open: true, seen: false }, "completed", true), { state: { open: false, seen: true }, save: "completed" });
  assert.deepEqual(closeTour({ open: true, seen: true }, "completed", false), { state: { open: false, seen: true } }, "administrators are not recorded");
  assert.deepEqual(restartTour({ open: false, seen: true }), { open: true, seen: true });
});

test("tour progress is read from and written to the server, per customer", async () => {
  const calls: unknown[][] = [];
  const original = { get: apiClient.get, put: apiClient.put };
  const reply = { data: { success: true, data: { guideKey: "editor_tour", outcome: "completed", updatedAt: "2026-12-20T08:00:00.000Z" } } };
  Object.assign(apiClient, { get: async (...args: unknown[]) => { calls.push(["get", ...args]); return reply; }, put: async (...args: unknown[]) => { calls.push(["put", ...args]); return reply; } });
  try {
    assert.equal((await fetchCustomerGuideProgress("editor_tour")).outcome, "completed");
    assert.equal((await saveCustomerGuideProgress("editor_tour", "completed")).outcome, "completed");
  } finally { Object.assign(apiClient, original); }
  assert.equal(calls[0]![1], "/customer/guides/editor_tour");
  assert.deepEqual(calls[1]!.slice(0, 3), ["put", "/customer/guides/editor_tour", { outcome: "completed" }]);
});

test("both tours cover sections, text, photos, preview, save, publishing and help in at most eight steps", async () => {
  const studio = studioTourSteps({ showEditor: () => undefined, showSection: () => undefined, firstView: "welcome" });
  const workspace = workspaceTourSteps({ showEditor: () => undefined });
  for (const steps of [studio, workspace]) {
    assert.deepEqual(steps.map((step) => step.id), ["sections", "text", "photos", "preview", "save", "publish", "help"]);
    assert.ok(steps.length >= 6 && steps.length <= 8);
    for (const step of steps) assert.ok(step.title && step.body && step.target, step.id);
  }
  assert.match(studio.find((step) => step.id === "publish")!.body, /needs a plan/u);
  assert.equal(studio.find((step) => step.id === "preview")!.mobileTarget, ".ts-viewswitch", "on a phone the tour points at the bottom dock");
  const editor = await source("../../routes/WebsiteContentEditorPage.tsx");
  for (const landmark of ["sections", "editor", "save", "publish", "help", "preview-devices", "view-switch"]) assert.match(editor, new RegExp(`data-tour="${landmark}"`, "u"), landmark);
  assert.match(await source("../websites/EditorNavigation.tsx"), /tour="images"/u);
  for (const studioFile of ["../templateStudio/TemplateStudio.tsx", "../catalogStudio/CatalogStudio.tsx"]) {
    const studioSource = await source(studioFile);
    assert.match(studioSource, /useEditorTour\(host\.context === "customer" && !readOnly\)/u, studioFile);
    assert.match(studioSource, /guidance\.tour\.restart/u, `${studioFile} offers Restart tour from its help button`);
    assert.doesNotMatch(studioSource, /localStorage/u, `${studioFile} keeps tour progress on the server, not in the browser`);
  }
});

test("Edit website replaces Open content editor, including a clear button on the Settings page", async () => {
  const settings = await source("../../routes/WebsiteSettingsPage.tsx");
  assert.doesNotMatch(settings, /Open content editor/u);
  assert.equal(settings.match(/guidance\.actions\.editWebsite/gu)?.length, 2, "in the page header and in Content and lifecycle");
  assert.equal(guidance.actions.editWebsite, "Edit website");
});

test("every restaurant and personal design a new customer can pick opens in an editor with the tour", async () => {
  const { builtInTemplateCatalog } = await import("@/templates/catalog");
  const { hasPublicTemplatePreview } = await import("@/templates/rendererRegistry");
  const { isCatalogStudioTemplate, opensInCatalogStudio } = await import("@/features/catalogStudio/CatalogStudioHosts");
  const { createInitialPersonalWebsiteContent, createRestaurantCatalogDefaults } = await import("@habesha/contracts");
  const pickable = builtInTemplateCatalog.filter((template) => (template.category === "restaurant" || template.category === "personal") && hasPublicTemplatePreview(template.rendererKey));
  assert.deepEqual(pickable.map((template) => template.id).sort(), ["personal-brand", "personal-portfolio", "restaurant-heritage", "restaurant-modern"]);
  for (const template of pickable) assert.ok(isCatalogStudioTemplate(template.id), `${template.id} is edited in the catalog studio, not a legacy editor`);
  // A new website starts from these defaults (or admin defaults saved in the same studio), which the studio must read.
  assert.ok(opensInCatalogStudio("restaurant-heritage", createRestaurantCatalogDefaults("Sable & Stone", "luxury")));
  assert.ok(opensInCatalogStudio("restaurant-modern", createRestaurantCatalogDefaults("Good Company", "modern")));
  assert.ok(opensInCatalogStudio("personal-portfolio", createInitialPersonalWebsiteContent("personal-portfolio")));
  assert.ok(opensInCatalogStudio("personal-brand", createInitialPersonalWebsiteContent("personal-brand")));
});

test("free-plan image limits explain themselves and point to the plans, without losing the editor", async () => {
  const { freeDraftLimitMessage } = await import("@/features/customer/freeDraftLimits");
  assert.match(freeDraftLimitMessage({ code: "FREE_IMAGE_TOO_LARGE" })!, /up to 3 MB/u);
  assert.match(freeDraftLimitMessage({ code: "FREE_IMAGE_LIMIT_REACHED" })!, /all 20 images/u);
  assert.match(freeDraftLimitMessage({ code: "FREE_STORAGE_LIMIT_REACHED" })!, /25 MB of image space/u);
  assert.equal(freeDraftLimitMessage({ code: "WEBSITE_MEDIA_QUOTA_EXCEEDED" }), null, "other errors keep their own message");
  assert.equal(freeDraftLimitMessage(new Error("network")), null);
  for (const file of ["../templateStudio/StudioImagePicker.tsx", "../catalogStudio/CatalogImagePicker.tsx", "../../routes/WebsiteContentEditorPage.tsx"]) assert.match(await source(file), /freeDraftLimitMessage\(cause\)[\s\S]*SeePlansLink/u, file);
  const { renderToStaticMarkup: render } = await import("react-dom/server");
  const { SeePlansLink } = await import("@/features/customer/freeDraftLimits");
  assert.match(render(createElement(SeePlansLink)), /href="\/customer\/subscription" rel="noreferrer" target="_blank"/u);
});
