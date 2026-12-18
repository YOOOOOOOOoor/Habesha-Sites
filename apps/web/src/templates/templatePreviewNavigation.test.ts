import assert from "node:assert/strict";
import test from "node:test";
import { resolveTemplatePreviewLink } from "./templatePreviewNavigation";

const origin = "http://localhost:5173";

test("home and section links of every renderer style stay on the template preview route", () => {
  for (const base of ["/site/template-preview-cafe-urban", "/site/template-preview-personal-brand", "/site/template-preview-ecommerce-brutalist"]) {
    assert.deepEqual(resolveTemplatePreviewLink(base, origin, base), { kind: "home", hash: "" });
    assert.deepEqual(resolveTemplatePreviewLink(`${base}/`, origin, base), { kind: "home", hash: "" });
    // Café and Personal link to "<base>#section"; E-commerce links to "<base>/#section".
    assert.deepEqual(resolveTemplatePreviewLink(`${base}#about`, origin, base), { kind: "home", hash: "#about" });
    assert.deepEqual(resolveTemplatePreviewLink(`${base}/#contact`, origin, base), { kind: "home", hash: "#contact" });
    assert.deepEqual(resolveTemplatePreviewLink(`${origin}${base}#menu`, origin, base), { kind: "home", hash: "#menu" });
    // In-page links written as bare hashes resolve against the previewed site too.
    assert.deepEqual(resolveTemplatePreviewLink("#top", origin, base), { kind: "home", hash: "#top" });
  }
});

test("other pages of the previewed site render in place; everything else is left to the browser", () => {
  const base = "/site/template-preview-restaurant-modern";
  assert.deepEqual(resolveTemplatePreviewLink(`${base}/about`, origin, base), { kind: "page", path: `${base}/about` });
  assert.deepEqual(resolveTemplatePreviewLink(`${base}/products/linen-tote`, origin, base), { kind: "page", path: `${base}/products/linen-tote` });
  assert.deepEqual(resolveTemplatePreviewLink(`${base}?view=grid`, origin, base), { kind: "page", path: `${base}?view=grid` });
  for (const href of ["/site/another-site#about", "/site/template-preview-restaurant-modernist", "/templates", "https://example.com/", "mailto:hello@example.com", "tel:+251900000000"]) {
    assert.equal(resolveTemplatePreviewLink(href, origin, base), undefined, href);
  }
});
