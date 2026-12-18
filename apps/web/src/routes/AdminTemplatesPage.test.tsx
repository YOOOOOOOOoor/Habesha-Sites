import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Route, Routes, StaticRouter } from "react-router";
import { test } from "node:test";
import { CafeWebsiteTemplate } from "@/templates/cafe/CafeWebsiteTemplate";
import { listCafePresentationTemplates } from "@/templates/registry";
import { templatePreviewReducer } from "@/templates/templateLibraryModel";
import { createTemplatePreviewContent } from "@/templates/templatePreview";
import { AdminTemplateDefaultsPage, AdminTemplatesPage } from "./AdminTemplatesPage";
import { templateDefaultsTabs } from "./AdminTemplateDefaultsEditor";

test("template library renders registered catalog designs with accessible thumbnails and actions", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/templates" }, createElement(AdminTemplatesPage)));
  for (const template of listCafePresentationTemplates()) {
    assert.match(html, new RegExp(`data-template-id="${template.id}"`, "u"));
    assert.match(html, new RegExp(`aria-label="${template.name} visual thumbnail"`, "u"));
    assert.ok(html.includes(template.name));
    assert.ok(html.includes(template.description));
    assert.match(html, new RegExp(`href="/admin/template-defaults/${template.id}"`, "u"));
  }
  assert.equal((html.match(/aria-label="Preview /gu) ?? []).length, 9);
  assert.equal((html.match(/data-template-visible="true"/gu) ?? []).length, 9);
  assert.match(html, /Platform default/u);
  assert.match(html, /Signature/u);
  assert.match(html, /Hidden Templates/u);
  assert.match(html, /href="\/admin\/templates\/hidden"/u);
  assert.doesNotMatch(html, /New Template|Create a Template|Generate design/u);
  assert.match(html, /Generated Templates/u);
  assert.match(html, /Loading generated templates/u);
  assert.equal((html.match(/data-template-id="/gu) ?? []).length, 9, "the library must list every registered built-in catalog template");
});

test("each registered design renders representative sample content through the shared website renderer", () => {
  for (const template of listCafePresentationTemplates()) {
    const content = createTemplatePreviewContent(template);
    assert.equal(content.templateId, "cafe");
    assert.equal(content.presentation.design, template.id);
    const html = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content, routePath: `/site/${content.slug}` }));
    for (const label of [content.businessName, content.hero.title, "Home", "Menu", "About", "Gallery", "Contact", "Jebena Buna", ...(content.contact?.email ? [content.contact.email] : [])]) {
      assert.ok(html.includes(label), `${template.name} preview should render ${label}`);
    }
  }
});

test("preview state opens the selected identity, switches viewport, navigates, and closes", () => {
  const open = templatePreviewReducer(null, { type: "open", templateId: "cafe-heritage" });
  assert.deepEqual(open, { templateId: "cafe-heritage", device: "desktop", routePath: "/site/template-cafe-heritage" });
  const mobile = templatePreviewReducer(open, { type: "set-device", device: "mobile" });
  assert.equal(mobile?.device, "mobile");
  const menu = templatePreviewReducer(mobile, { type: "navigate", path: "/site/template-cafe-heritage/menu" });
  assert.equal(menu?.routePath, "/site/template-cafe-heritage/menu");
  assert.equal(templatePreviewReducer(menu, { type: "close" }), null);
});

test("Edit defaults entry point mounts the saved defaults editor with a loading state", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/template-defaults/cafe-heritage" }, createElement(Routes, null,
    createElement(Route, { path: "/admin/template-defaults/:templateId", element: createElement(AdminTemplateDefaultsPage) }),
  )));
  assert.match(html, /Loading Heritage defaults/u);
});

test("generated template IDs open the shared built-in content defaults editor", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/template-defaults/generated-warm-cafe-1234" }, createElement(Routes, null,
    createElement(Route, { path: "/admin/template-defaults/:templateId", element: createElement(AdminTemplateDefaultsPage) }),
  )));
  assert.match(html, /Loading generated template defaults/u);
  assert.doesNotMatch(html, /Loading Heritage defaults/u);
});

test("generated defaults use the shared content editor tabs", () => {
  assert.deepEqual(templateDefaultsTabs, ["General", "Hero", "Menu", "About", "Gallery", "Contact", "Pages & Navigation", "FAQ & Sections", "Products", "Location & Metadata", "Appearance"]);
});

test("generated defaults reuse persisted café v3 content, the standard menu form, and the generated shared-renderer preview", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./AdminTemplateDefaultsEditor.tsx", import.meta.url), "utf8");
  assert.match(source, /<BuiltInTemplateDefaultsEditor templateId="modern-editorial" generatedTemplateId=\{templateId\}\/>/u);
  assert.match(source, /saved\.contentConfig \?\? createGeneratedTemplatePreviewContent\(saved\.designConfig\)/u);
  assert.match(source, /updateAdminCafeTemplateDefaults\(generatedTemplateId/u);
  assert.match(source, /generatedDesignConfig=\{generatedDesign\}/u);
  for (const field of ["Menu heading", "Menu introduction", "Add menu category", "Add menu item", "Image description (alt text)", "Feature on homepage"]) assert.ok(source.includes(field), `shared content editor includes ${field}`);
  assert.match(source, /Only generated templates in Draft status can be edited/u);
});

test("template library and defaults routes are nested behind the admin session guard", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../app/router/AppRouter.tsx", import.meta.url), "utf8");
  const protectedAdmin = source.indexOf("<Route element={<AdminRoute />}>");
  const hidden = source.indexOf('<Route path="templates/hidden" element={<AdminHiddenTemplatesPage />} />');
  const library = source.indexOf('<Route path="templates" element={<AdminTemplatesPage />} />');
  const defaults = source.indexOf('<Route path="template-defaults/:templateId" element={<AdminTemplateDefaultsPage />} />');
  const homepage = source.indexOf('<Route path="admin/homepage" element={<AdminHomepageEditorPage />} />');
  const closeGuard = source.indexOf("</Route>", source.indexOf("</Route>", protectedAdmin) + 1);
  assert.ok(protectedAdmin >= 0 && hidden > protectedAdmin && hidden < library && library > protectedAdmin && defaults > library && defaults < source.indexOf("</Route>", defaults + 1));
    assert.ok(homepage > protectedAdmin && source.indexOf('<Route path="homepage/platform-configuration" element={<Navigate replace to="/admin/subscriptions?tab=plans" />} />') > homepage);
  assert.ok(closeGuard > defaults);
  const guard = await readFile(new URL("./AdminRoute.tsx", import.meta.url), "utf8");
  assert.match(guard, /auth\.status !== "authenticated"[\s\S]*?<Navigate to="\/admin\/login"/u);
});
