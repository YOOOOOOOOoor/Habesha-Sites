import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { fetchDemoTemplate } from "./homepageApi";
import { resolveCafeDemoRendererSelection } from "./MarketingCafeDemo";
import { CafeWebsiteTemplate } from "@/templates/cafe/CafeWebsiteTemplate";
import { createGeneratedTemplatePreviewContent, GENERATED_TEMPLATE_PREVIEW_CONFIG } from "@/templates/templatePreview";

const generatedId = "generated-demo-roastery";
const generatedConfig = { ...GENERATED_TEMPLATE_PREVIEW_CONFIG, palette: { ...GENERATED_TEMPLATE_PREVIEW_CONFIG.palette, primary: "#123456" } };

function renderSelection(selection: Awaited<ReturnType<typeof fetchDemoTemplate>>) {
  const props = resolveCafeDemoRendererSelection(selection);
  const content = createGeneratedTemplatePreviewContent(generatedConfig);
  content.presentation.design = props.templateId;
  return renderToStaticMarkup(createElement(CafeWebsiteTemplate, {
    content,
    routePath: `/site/${content.slug}`,
    generatedDesignConfig: props.generatedTemplateId ? props.generatedDesignConfig : undefined,
  }));
}

test("public homepage selection response reaches the shared renderer through generated, built-in, generated, and default states", async () => {
  const previousFetch = globalThis.fetch;
  const selections = [
    { templateId: "modern-editorial", generatedTemplateId: generatedId, designConfig: generatedConfig },
    { templateId: "ethiopian-heritage" },
    { templateId: "modern-editorial", generatedTemplateId: generatedId, designConfig: generatedConfig },
    { templateId: "modern-editorial" },
  ];
  try {
    globalThis.fetch = async () => {
      const selection = selections.shift();
      assert.ok(selection, "the public homepage requests the authoritative saved demo selection");
      return { ok: true, json: async () => ({ success: true, data: selection }) } as Response;
    };

    const generated = await fetchDemoTemplate();
    assert.equal(generated.generatedTemplateId, generatedId);
    const generatedHtml = renderSelection(generated);
    assert.match(generatedHtml, /data-generated="true"/u);
    assert.match(generatedHtml, /--cafe-gen-primary:#123456/u);
    assert.match(generatedHtml, /cafe-generated-config/u);

    const builtIn = await fetchDemoTemplate();
    const builtInHtml = renderSelection(builtIn);
    assert.doesNotMatch(builtInHtml, /data-generated="true"/u);
    assert.match(builtInHtml, /cafe-design--ethiopian-heritage/u);

    const generatedAgain = await fetchDemoTemplate();
    const generatedAgainHtml = renderSelection(generatedAgain);
    assert.match(generatedAgainHtml, /data-generated="true"/u);
    assert.match(generatedAgainHtml, /--cafe-gen-primary:#123456/u);

    const defaultSelection = await fetchDemoTemplate();
    assert.equal(defaultSelection.generatedTemplateId, undefined);
    const defaultHtml = renderSelection(defaultSelection);
    assert.doesNotMatch(defaultHtml, /data-generated="true"/u);
    assert.match(defaultHtml, /cafe-design--modern-editorial/u);
    assert.equal(selections.length, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
