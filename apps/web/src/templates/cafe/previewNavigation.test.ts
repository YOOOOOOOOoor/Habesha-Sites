import assert from "node:assert/strict";
import test from "node:test";
import { resolvePreviewInternalPath } from "./previewNavigation.js";

test("same-site menu and item routes stay inside the preview with path-based item identifiers", () => {
  const origin = "https://habesha.test";
  const base = "/site/josi";
  assert.equal(resolvePreviewInternalPath(`${origin}${base}/menu`, origin, base), `${base}/menu`);
  const itemPath = `${base}/menu/signature-coffee/traditional-jebena-buna`;
  assert.equal(resolvePreviewInternalPath(`${origin}${itemPath}`, origin, base), itemPath);
  assert.equal(resolvePreviewInternalPath(`${origin}${base}/menu?filter=coffee#items`, origin, base), `${base}/menu?filter=coffee#items`);
});

test("home anchors remain in scope while external and other-site links are not intercepted", () => {
  const origin = "https://habesha.test";
  const base = "/site/josi";
  assert.equal(resolvePreviewInternalPath(`${origin}${base}#contacts`, origin, base), `${base}#contacts`);
  assert.equal(resolvePreviewInternalPath("#home", origin, base), `${base}/#home`);
  assert.equal(resolvePreviewInternalPath("menu", origin, base), `${base}/menu`);
  assert.equal(resolvePreviewInternalPath("https://example.com/reservation", origin, base), undefined);
  assert.equal(resolvePreviewInternalPath("https://habesha.test/site/other-cafe/menu", origin, base), undefined);
});

test("all homepage section anchors, including Contact, stay inside the preview route", () => {
  const origin = "https://habesha.test";
  const base = "/site/josi";
  for (const anchor of ["#home", "#featured-menu-title", "#about", "#gallery", "#contacts"]) {
    assert.equal(resolvePreviewInternalPath(`${base}${anchor}`, origin, base), `${base}${anchor}`);
  }
});
