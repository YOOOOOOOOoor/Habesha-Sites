import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../../styles/global.css", import.meta.url), "utf8");
const editor = readFileSync(new URL("../../routes/WebsiteContentEditorPage.tsx", import.meta.url), "utf8");
const preview = readFileSync(new URL("../../templates/cafe/previewScale.ts", import.meta.url), "utf8");
const previewFrame = readFileSync(new URL("../../templates/cafe/CafePreviewFrame.tsx", import.meta.url), "utf8");
const menuEditor = readFileSync(new URL("./MenuEditorPanel.tsx", import.meta.url), "utf8");

test("menu item editing uses one dedicated page view", () => {
  assert.match(editor, /renderMenuItemEditor/u);
  assert.match(editor, /Back to Menu/u);
  assert.match(editor, /Save item/u);
  assert.match(editor, /onEditItem=\{openMenuItemEditor\}/u);
  assert.match(editor, /onAddItem=\{\(categoryId\) => openMenuItemEditor\(categoryId\)\}/u);
  assert.doesNotMatch(menuEditor, /itemForm|itemDraft|CafeMenuItemSchema/u);
});

test("category editing uses the dedicated editor and navigation can leave it", () => {
  assert.match(editor, /renderMenuCategoryEditor/u);
  assert.match(editor, /onEditCategory=\{openMenuCategoryEditor\}/u);
  assert.match(editor, /onAddCategory=\{\(\) => openMenuCategoryEditor\(\)\}/u);
  assert.match(editor, /if \(menuCategoryEditor\) return renderMenuCategoryEditor\(\)/u);
  assert.match(editor, /const closeDedicatedEditor = \(\) => \{ setMenuItemEditor\(undefined\); setMenuCategoryEditor\(undefined\); \}/u);
  assert.match(editor, /const selectTool = .*closeDedicatedEditor\(\)/u);
  assert.match(editor, /const selectHomeSection = .*closeDedicatedEditor\(\)/u);
  assert.doesNotMatch(readFileSync(new URL("./MenuEditorPanel.tsx", import.meta.url), "utf8"), /categoryForm|categoryDraft|saveCategory/u);
});

test("editor hides the empty catalog status and Pages navigation", () => {
  assert.doesNotMatch(editor, /product catalog is loaded and currently empty/u);
  assert.doesNotMatch(editor, /catalogLoaded/u);
  assert.match(readFileSync(new URL("./EditorNavigation.tsx", import.meta.url), "utf8"), />Content<\/h2>/u);
  assert.doesNotMatch(readFileSync(new URL("./EditorNavigation.tsx", import.meta.url), "utf8"), />Pages<\/h2>/u);
});

test("wide editor workspace matches the reference proportions and fixes the full-height navigation", () => {
  assert.match(css, /html:has\(body \[data-editor-sidebar\]\),\s*body:has\(\[data-editor-sidebar\]\)\s*\{\s*min-width: 0;\s*height: 100dvh;\s*min-height: 0;\s*overflow: hidden;/u);
  assert.match(css, /#root:has\(\[data-editor-sidebar\]\)\s*\{\s*width: 100%;\s*min-width: 0;\s*height: 100%;\s*min-height: 0;\s*overflow: hidden;/u);
  assert.match(css, /grid-template-columns: minmax\(190px, 15fr\) minmax\(0, 54fr\) minmax\(320px, 31fr\)/u);
  assert.match(css, /\.editor-workspace-container\s*\{\s*display: flex;\s*flex-direction: column;/u);
  assert.match(css, /\.editor-workspace-navigation \{ grid-column: 1;/u);
  assert.match(css, /\.editor-workspace-grid > main \{ grid-column: 2; \}/u);
  assert.match(css, /\.editor-workspace-preview \{ grid-column: 3;/u);
  assert.match(editor, /<header className="editor-workspace-header sticky top-0[\s\S]*?<div className=\{cx\("editor-workspace-grid grid/u);
  assert.match(editor, /<main className=\{cx\("min-w-0", mobileMode !== "edit" && "hidden md:block"\)\}>[\s\S]*?\{renderSectionEditor\(\)\}/u);
  assert.match(css, /border-left: 1px solid var\(--border\)/u);
  assert.doesNotMatch(css, /position: sticky;\s*top: 4\.5rem/u);
  assert.match(css, /\.editor-workspace-grid > main,\s*\.editor-workspace-preview\s*\{\s*min-height: 0;\s*overflow: auto;/u);
  assert.match(css, /\.editor-workspace-navigation \{[^}]*overflow-y: auto/u);
  assert.match(css, /\.admin-editor-main > \* \{ height: 100%; min-height: 0; \}/u);
  assert.match(editor, /className="editor-workspace-header sticky top-0/u);
  assert.match(editor, /Website settings/u);
  assert.match(editor, /href=\{publicUrl\}/u);
  assert.match(editor, /aria-controls="live-preview-panel"/u);
  assert.match(editor, /Save draft[\s\S]*?Publish saved draft/u);
  assert.match(editor, /Last published/u);
  assert.doesNotMatch(editor, /editor-bottom-toolbar/u);
});

test("editor forms share readable control spacing and damaged text literals are corrected", () => {
  assert.match(css, /\.editor-workspace-grid main label:has\(> \.editor-field-control\)\s*\{[\s\S]*?gap: 0\.45rem/u);
  assert.match(css, /\.editor-workspace-grid main \.editor-field-control\s*\{[\s\S]*?min-height: 2\.75rem/u);
  assert.match(editor, /CafePreviewFrame/u);
  assert.match(editor, /listCafePresentationTemplates/u);
  assert.match(editor, /Registered café design · updates as you edit/u);
  assert.match(editor, /Live website/u);
  assert.match(editor, /Draft \(not published\)/u);
  assert.doesNotMatch(editor, /caf\u00c3|\u00c3\u201a\u00c2|\u00c3\u00a2|â€œ|â€/u);
});

test("preview keeps a 428 by 636 outer frame and scales device viewports into it", () => {
  assert.match(preview, /previewFrame = \{ width: 428, height: 636 \}/u);
  assert.match(preview, /desktop: \{ width: 1000, height: 1485 \}/u);
  assert.match(preview, /tablet: \{ width: 800, height: 1190 \}/u);
  assert.match(previewFrame, /display: "flex"[\s\S]*?justifyContent: "center"/u);
  assert.match(previewFrame, /transformOrigin: "top center"/u);
  assert.match(previewFrame, /data-preview-viewport-width=\{width\}/u);
  assert.match(previewFrame, /data-preview-viewport-height=\{viewportHeight\}/u);
  assert.match(previewFrame, /const viewportScale = Math\.min\(1, previewFrame\.width \/ width\)/u);
  assert.doesNotMatch(previewFrame, /Math\.min\(previewFrame\.width \/ width, previewFrame\.height \/ viewportHeight\)/u);
  assert.match(previewFrame, /viewportWidth=\{width\} previewWindow=\{frameBody\.ownerDocument\.defaultView/u);
  const adapter = readFileSync(new URL("../../templates/cafe/referenceCafeAdapter.tsx", import.meta.url), "utf8");
  assert.match(adapter, /isCompactViewport=\{width <= \(generated\?/u);
  assert.match(adapter, /previewWindow\}/u);
});

test("platform administration navigation remains available on editor routes", () => {
  const layout = readFileSync(new URL("../../app/layouts/AdminLayout.tsx", import.meta.url), "utf8");
  assert.match(layout, /Habesha Sites/u);
  assert.match(layout, /Platform administration/u);
  assert.match(layout, /label: "Overview"/u);
  assert.match(layout, /label: "Websites"/u);
  assert.match(layout, /aria-label="Create website"/u);
  assert.doesNotMatch(layout, /isEditorRoute \? "lg:hidden"/u);
});

test("desktop preview can be collapsed from the sticky editor toolbar", () => {
  assert.match(editor, /previewCollapsed \? "Show preview" : "Hide preview"/u);
  assert.match(css, /@media \(min-width: 1280px\)[\s\S]*?grid-template-columns: minmax\(190px, 15fr\) minmax\(0, 54fr\) minmax\(320px, 31fr\)/u);
  assert.match(css, /editor-workspace-grid--preview-collapsed \.editor-workspace-preview \{ display: none; \}/u);
});

test("design editor saves curated and custom brand colors with responsive font pairings", () => {
  assert.match(editor, /Curated Color & Mood Presets/u);
  assert.match(editor, /Addis Forest & Stone/u);
  assert.match(editor, /Yirgacheffe Roast/u);
  assert.match(editor, /Bole Architectural Slate/u);
  assert.match(editor, /Terracotta & Linen/u);
  assert.match(editor, /draft\.presentation\.brandColors = \{ \.\.\.\(draft\.presentation\.brandColors \?\? activeBrandColors\), primary: value \}/u);
  assert.match(editor, /aria-invalid=\{!valid\}/u);
  assert.match(editor, /Editorial Serif & Clean Sans/u);
  assert.match(editor, /Classic Bistro Heritage/u);
  assert.match(editor, /Modern Contemporary/u);
  assert.match(editor, /Refined Hospitality/u);
  assert.match(editor, /listCafePresentationTemplates\(\)\.map/u);
  assert.match(editor, /fetchPublicGeneratedTemplates/u);
  assert.match(editor, /renderTemplateSection/u);
  assert.match(editor, /<Renderer content=\{preview\(design\.id\)\}/u);
  assert.match(editor, /generatedDesignConfig=\{generated\.designConfig\}/u);
  assert.match(editor, /generatedTemplateId: selectedGeneratedTemplateId/u);
});

test("intermediate viewport keeps preview bounded below the editor", () => {
  assert.match(css, /@media \(min-width: 768px\)\s*\{[\s\S]*?\.editor-workspace-preview \{ grid-column: 1 \/ -1;/u);
  assert.match(css, /grid-template-rows: minmax\(0, 1fr\) minmax\(18rem, 45dvh\)/u);
});

test("mobile Edit and Preview switch keeps both editor and live preview mounted", () => {
  assert.match(editor, /className="mt-3 flex rounded-lg border border-border bg-card p-1 md:hidden" role="tablist" aria-label="Builder view"/u);
  assert.match(editor, /\["edit", "preview"\] as const/u);
  assert.match(editor, /<main className=\{cx\("min-w-0", mobileMode !== "edit" && "hidden md:block"\)\}>/u);
  assert.match(editor, /<aside id="live-preview-panel"[\s\S]*?className=\{cx\("editor-workspace-preview min-w-0", mobileMode !== "preview" && "hidden md:block"/u);
});

test("customer editor uses the dashboard palette and accessible action button states", () => {
  const customerLayout = readFileSync(new URL("../../routes/CustomerWebsiteEditorLayout.tsx", import.meta.url), "utf8");
  assert.match(css, /\.admin-portal,\s*\.customer-portal,\s*\.customer-editor-portal\s*\{/u);
  assert.match(customerLayout, /className="customer-editor-portal flex/u);
  assert.match(editor, /rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary\/90 focus-visible:outline/u);
  assert.match(editor, /rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline/u);
  assert.match(editor, /disabled:cursor-not-allowed disabled:opacity-50/u);
});

test("editor keeps image and contact controls visible by default and reports menu uploads", () => {
  assert.match(editor, /<details open>[\s\S]*?Curated caf/u);
  assert.match(editor, /<details open className="rounded-xl border p-4"><summary[\s\S]*?Optional hero details/u);
  assert.match(editor, /<details open className="rounded-lg border border-border p-3"><summary[\s\S]*?Social links/u);
  assert.match(editor, /<details open className="rounded-lg border border-border p-3"><summary[\s\S]*?Opening hours/u);
  assert.match(editor, /\{uploadFeedbackView\}<MenuEditorPanel/u);
  assert.match(css, /\.editor-workspace-editor-content \{ box-sizing: border-box; min-height: 100%; padding:[^}]*2rem;/u);
});
