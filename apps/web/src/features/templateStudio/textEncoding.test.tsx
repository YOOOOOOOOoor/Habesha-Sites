import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CafeWebsiteContentV3Schema, createInitialCafeTemplateDefaults, createInitialCafeWebsiteContent, makeApiSuccessResponse, upgradeCafeWebsiteContent, upgradeCafeWebsiteContentV2 } from "@habesha/contracts";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";
import { CafeWebsiteTemplate } from "@/templates/cafe/CafeWebsiteTemplate";

/** Text in Amharic (Ge'ez script) and the punctuation and accents the templates use. */
const amharic = "እንኳን ደህና መጡ";
const story = `${amharic} — the café’s “first” cup · ጣፋጭ`;
const MOJIBAKE = /â€|Ã[\u0080-\u00ff]|Â[\u00a0-\u00bf]|\ufffd/u;

function amharicSite() {
  const site = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "buna", businessName: amharic, description: story })));
  site.hero!.primaryActionLabel = "ምናሌውን ይመልከቱ";
  site.menu!.categories = [{ id: "buna", name: "ቡና", items: [{ id: "jebena", name: "ጀበና ቡና", description: story, price: { amount: 180, currency: "ETB" }, featured: true }] }];
  site.about = { title: "ታሪካችን", story };
  site.presentation.sections = site.presentation.sections.map((section) => ({ ...section, visible: ["home", "menu", "about"].includes(section.type) }));
  return site;
}

/** The same trip the text makes: saved by the editor as JSON, stored, returned in the API envelope, parsed by the client. */
function throughTheApi<T>(value: T): unknown {
  const wire = Buffer.from(JSON.stringify(makeApiSuccessResponse(value)), "utf8");
  return apiSuccessDataOf(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(wire)));
}

test("the built-in café defaults contain no garbled text", () => {
  for (const id of ["cafe-urban", "cafe-heritage"] as const) {
    const defaults = JSON.stringify(createInitialCafeTemplateDefaults(id));
    assert.doesNotMatch(defaults, MOJIBAKE, id);
  }
  const urban = createInitialCafeTemplateDefaults("cafe-urban");
  assert.equal(urban.hero?.primaryActionLabel, "See what’s brewing");
  assert.equal(urban.hero?.secondaryActionLabel, "Find the café");
});

// The editor itself renders into a portal on document.body, so it is checked in the browser; its fields read
// the same parsed content asserted here.
test("Amharic and curly punctuation survive the API and the public website unchanged", () => {
  const parsed = CafeWebsiteContentV3Schema.parse(throughTheApi(amharicSite()));
  assert.equal(parsed.businessName, amharic);
  assert.equal(parsed.about?.story, story);

  const site = renderToStaticMarkup(createElement(CafeWebsiteTemplate, { content: parsed, routePath: "/site/buna/" }));
  assert.match(site, new RegExp(amharic, "u"));
  assert.ok(site.includes(story), "the story keeps every character");
  assert.match(site, /ጀበና ቡና/u);
  assert.match(site, /ታሪካችን/u);
  assert.match(site, /ምናሌውን ይመልከቱ/u);
  assert.doesNotMatch(site, MOJIBAKE);
});
