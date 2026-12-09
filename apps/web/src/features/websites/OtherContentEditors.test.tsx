import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { FaqEditorPanel } from "./FaqEditorPanel";
import { GalleryEditorPanel } from "./GalleryEditorPanel";

const content = { templateVersion: "3", faq: { title: "Common questions", questions: [{ id: "q1", question: "Do you roast here?", answer: "Yes, every week." }] } } as CafeWebsiteContentV3;
const noop = () => undefined;

test("FAQ overview presents expandable answers and contextual actions without permanent forms", () => {
  const html = renderToStaticMarkup(createElement(FaqEditorPanel, { title: content.faq!.title, questions: content.faq!.questions, onChange: noop }));
  assert.ok(html.includes("Do you roast here?"));
  assert.ok(html.includes("Yes, every week."));
  assert.ok(html.includes("Edit"));
  assert.ok(html.includes("Add question"));
  assert.ok(!html.includes('aria-label="Add question"'));
});

test("FAQ empty state gives an obvious add action", () => {
  const html = renderToStaticMarkup(createElement(FaqEditorPanel, { title: "Common questions", questions: [], onChange: noop }));
  assert.ok(html.includes("No questions yet"));
  assert.ok(html.includes("Add question"));
});

test("Gallery overview shows current images, library choices, and image actions", () => {
  const html = renderToStaticMarkup(createElement(GalleryEditorPanel, { gallery: { title: "Our cafe", images: [{ id: "g1", imageUrl: "https://example.test/cafe.jpg", alt: "Cafe interior", caption: "A sunny table" }] }, websiteId: "website-1", media: [], imageLimit: null, onAdd: noop, onChange: noop }));
  assert.ok(html.includes("A sunny table"));
  assert.ok(html.includes("Cafe interior"));
  assert.ok(html.includes("Edit details"));
  assert.ok(html.includes("Remove"));
  assert.ok(html.includes("Move gallery image up"));
  assert.ok(!html.includes("Image description (alt text)"));
});

test("Gallery empty state directs the owner to add an image", () => {
  const html = renderToStaticMarkup(createElement(GalleryEditorPanel, { gallery: { title: "Our cafe", images: [] }, websiteId: "website-1", media: [], imageLimit: null, onAdd: noop, onChange: noop }));
  assert.ok(html.includes("Your gallery is empty"));
  assert.ok(html.includes("No images are available yet"));
});
