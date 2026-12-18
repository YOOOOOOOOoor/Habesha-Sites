import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { apiClient } from "@/lib/apiClient";
import { createInitialCafeTemplateDefaults, type GeneratedTemplate, type GeneratedTemplateDesignConfig } from "@habesha/contracts";
import { fetchAdminCafeTemplate, fetchAdminCafeTemplates, fetchGeneratedTemplateModelCatalog, generateAdminCafeTemplate, GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS, refineAdminCafeTemplate, refineAdminCafeTemplateDraft, saveAdminCafeTemplate, setAdminCafeTemplateVisibility, updateAdminCafeTemplateDefaults, updateAdminCafeTemplateDesignConfig } from "./generatedTemplateApi";
import { defaultGeneratedDesignControls } from "./generatedDesignControls";

const config = {
  palette: { primary: "#1e3a2f", secondary: "#9a6b3b", background: "#faf9f6", surface: "#ffffff", text: "#1c1b18", mutedText: "#66665c", accent: "#b8834a", border: "#ded8ce" },
  typography: { preset: "editorial-serif", scale: "balanced", headingWeight: "medium" },
  globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
  header: { alignment: "left", surface: "solid", navigationStyle: "underline" }, hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "soft" },
  menu: { presentation: "cards", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" }, about: { layout: "split", imagePosition: "left", textAlignment: "left" },
  gallery: { presentation: "grid", columns: 3, imageShape: "landscape" }, contact: { layout: "split", alignment: "left", mapAction: "button" },
  footer: { presentation: "minimal", divider: "solid" }, cards: { style: "soft", radius: "rounded" }, responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "content-first", mobileMenuColumns: 1 },
} satisfies GeneratedTemplateDesignConfig;
const metadata = { provider: "gemini", model: "gemini-3.8-flash", compatibilityInstructionsVersion: "1.0.0", promptSha256: "a".repeat(64), generatedAt: "2026-11-19T00:00:00.000Z" } as const;
const draft: GeneratedTemplate = { templateId: "generated-test-design-1234", category: "cafe-bakery", displayName: "Warm Cafe", description: "Warm temporary design", designConfig: config, configSchemaVersion: 1, compatibility: { templateId: "cafe", templateVersion: "3", supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "custom"] }, status: "draft", isVisible: true, createdAt: "2026-11-19T00:00:00.000Z", generationMetadata: metadata };

test("generation API sends prompt through authenticated client and parses the returned draft", async () => {
  const stub = mock.method(apiClient, "post", async (url: string, body: unknown) => {
    assert.equal(url, "/admin/generated-templates/generate");
    assert.deepEqual(body, { prompt: "Create a warm cafÃ©" });
    return { data: { success: true, data: draft } } as never;
  });
  try { assert.deepEqual(await generateAdminCafeTemplate("Create a warm cafÃ©"), draft); }
  finally { stub.mock.restore(); }
});

test("refinement API validates current config and sends the backend request contract", async () => {
  const stub = mock.method(apiClient, "post", async (url: string, body: unknown) => {
    assert.equal(url, "/admin/generated-templates/refine");
    assert.deepEqual(body, { currentConfig: config, prompt: "Use softer colors" });
    return { data: { success: true, data: { designConfig: config, generationMetadata: metadata } } } as never;
  });
  try { assert.deepEqual(await refineAdminCafeTemplate(config, "Use softer colors"), { designConfig: config, generationMetadata: metadata }); }
  finally { stub.mock.restore(); }
});

test("generation rejects an API response that does not satisfy the generated template contract", async () => {
  const stub = mock.method(apiClient, "post", async () => ({ data: { success: true, data: { ...draft, designConfig: { script: "not allowed" } } } }) as never);
  try { await assert.rejects(generateAdminCafeTemplate("Create a warm cafÃ©")); }
  finally { stub.mock.restore(); }
});

test("refinement rejects invalid current configuration before sending a request", async () => {
  let calls = 0;
  const stub = mock.method(apiClient, "post", async () => { calls += 1; return { data: { success: true, data: { designConfig: config, generationMetadata: metadata } } } as never; });
  try { await assert.rejects(refineAdminCafeTemplate({} as never, "Use softer colors")); assert.equal(calls, 0); }
  finally { stub.mock.restore(); }
});

test("failed refinement keeps the existing draft and does not change the selected model", async () => {
  const original = structuredClone(draft);
  const stub = mock.method(apiClient, "post", async (url: string, body: unknown, options?: { timeout?: number }) => {
    assert.equal(url, "/admin/generated-templates/refine");
    assert.deepEqual(body, { currentConfig: config, prompt: "Make it warmer", model: "gemini-3.1-pro-preview" });
    assert.equal(options?.timeout, GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS);
    throw new Error("temporary model failure");
  });
  try {
    await assert.rejects(refineAdminCafeTemplateDraft(draft, "Make it warmer", "gemini-3.1-pro-preview"), /temporary model failure/u);
    assert.deepEqual(draft, original);
  } finally { stub.mock.restore(); }
});

test("generation and refinement send the selected model while omitted model preserves backend default behavior", async () => {
  const calls: Array<{ url: string; body: unknown }> = [];
  const timeouts: number[] = [];
  const stub = mock.method(apiClient, "post", async (url: string, body: unknown, options?: { timeout?: number }) => {
    calls.push({ url, body });
    if (url.endsWith("/generate") || url.endsWith("/refine")) timeouts.push(options?.timeout ?? 0);
    if (url.endsWith("/generate")) return { data: { success: true, data: draft } } as never;
    return { data: { success: true, data: { designConfig: config, generationMetadata: metadata } } } as never;
  });
  try {
    await generateAdminCafeTemplate("Create a warm cafÃ©");
    await generateAdminCafeTemplate("Create a refined cafÃ©", "gemini-3.1-pro-preview");
    await refineAdminCafeTemplate(config, "Make it warmer", "gemini-3.1-flash-lite");
    assert.deepEqual(calls.map((call) => call.body), [
      { prompt: "Create a warm cafÃ©" },
      { prompt: "Create a refined cafÃ©", model: "gemini-3.1-pro-preview" },
      { currentConfig: config, prompt: "Make it warmer", model: "gemini-3.1-flash-lite" },
    ]);
    assert.deepEqual(timeouts, [GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS, GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS, GENERATED_TEMPLATE_FRONTEND_TIMEOUT_MS]);
  } finally { stub.mock.restore(); }
});

test("generation and refinement include the explicit visual controls in the server request", async () => {
  const controls = defaultGeneratedDesignControls();
  const calls: unknown[] = [];
  const stub = mock.method(apiClient, "post", async (_url: string, body: unknown) => {
    calls.push(body);
    if ("prompt" in (body as object) && !("currentConfig" in (body as object))) return { data: { success: true, data: draft } } as never;
    return { data: { success: true, data: { designConfig: config, generationMetadata: metadata } } } as never;
  });
  try {
    await generateAdminCafeTemplate("Create an editorial cafe", "gemini-3.8-flash", controls);
    await refineAdminCafeTemplate(config, "Keep the current palette", "gemini-3.8-flash", controls);
    assert.deepEqual((calls[0] as { designControls: unknown }).designControls, controls);
    assert.deepEqual((calls[1] as { designControls: unknown }).designControls, controls);
  } finally { stub.mock.restore(); }
});

test("model catalog is parsed from the server registry", async () => {
  const catalog = { models: [{ id: "gemini-3.8-flash", name: "Best Quality", description: "Fast design reasoning.", positioning: "Highest quality Â· Fast", access: "Free tier available", isDefault: true }], defaultModelId: "gemini-3.8-flash" };
  const stub = mock.method(apiClient, "get", async (url: string) => {
    assert.equal(url, "/admin/generated-templates/models");
    return { data: { success: true, data: catalog } } as never;
  });
  try { assert.deepEqual(await fetchGeneratedTemplateModelCatalog(), catalog); }
  finally { stub.mock.restore(); }
});

test("save reuses the generated ID and validates the saved draft response", async () => {
  const stub = mock.method(apiClient, "post", async (url: string, body: unknown) => {
    assert.equal(url, "/admin/generated-templates/save");
    assert.deepEqual(body, draft);
    return { data: { success: true, data: { ...draft, status: "draft" } } } as never;
  });
  try { assert.deepEqual(await saveAdminCafeTemplate(draft), draft); }
  finally { stub.mock.restore(); }
});

test("list and get APIs parse persisted generated templates", async () => {
  const listStub = mock.method(apiClient, "get", async (url: string, options?: { params?: unknown }) => {
    assert.equal(url, "/admin/generated-templates");
    assert.deepEqual(options?.params, { limit: 12, offset: 24 });
    return { data: { success: true, data: { templates: [draft], limit: 12, offset: 24, total: 25 } } } as never;
  });
  try { assert.deepEqual(await fetchAdminCafeTemplates({ limit: 12, offset: 24 }), { templates: [draft], limit: 12, offset: 24, total: 25 }); }
  finally { listStub.mock.restore(); }

  const getStub = mock.method(apiClient, "get", async (url: string) => {
    assert.equal(url, "/admin/generated-templates/generated-test-design-1234");
    return { data: { success: true, data: draft } } as never;
  });
  try { assert.deepEqual(await fetchAdminCafeTemplate(draft.templateId), draft); }
  finally { getStub.mock.restore(); }
});

test("generated defaults API loads the requested record and saves only its validated design configuration", async () => {
  const updated = { ...draft, designConfig: { ...config, palette: { ...config.palette, primary: "#aa2211" } } };
  const stub = mock.method(apiClient, "put", async (url: string, body: unknown) => {
    assert.equal(url, `/admin/generated-templates/${draft.templateId}/design-config`);
    assert.deepEqual(body, { designConfig: updated.designConfig });
    return { data: { success: true, data: updated } } as never;
  });
  try { assert.deepEqual(await updateAdminCafeTemplateDesignConfig(draft.templateId, updated.designConfig), updated); }
  finally { stub.mock.restore(); }
});

test("shared generated defaults API saves the existing v3 content and design together", async () => {
  const contentConfig = createInitialCafeTemplateDefaults("modern-editorial");
  contentConfig.menu!.title = "Saved menu";
  const saved = { ...draft, contentConfig, contentRevision: 2 };
  const stub = mock.method(apiClient, "put", async (url: string, body: unknown) => {
    assert.equal(url, `/admin/generated-templates/${draft.templateId}/defaults`);
    assert.deepEqual(body, { expectedRevision: 1, designConfig: config, contentConfig });
    return { data: { success: true, data: saved } } as never;
  });
  try {
    const result = await updateAdminCafeTemplateDefaults(draft.templateId, { expectedRevision: 1, designConfig: config, contentConfig });
    assert.deepEqual(result.contentConfig, contentConfig);
    assert.equal(result.contentRevision, 2);
    assert.equal(result.templateId, draft.templateId);
    assert.deepEqual(result.generationMetadata, draft.generationMetadata);
  } finally { stub.mock.restore(); }
});

test("visibility API returns hidden records and listing keeps hidden templates in the library", async () => {
  const hidden = { ...draft, isVisible: false };
  const visibilityStub = mock.method(apiClient, "patch", async (url: string, body: unknown) => {
    assert.equal(url, `/admin/template-visibility/${draft.templateId}`);
    assert.deepEqual(body, { isVisible: false });
    return { data: { success: true, data: { templateId: draft.templateId, isVisible: false } } } as never;
  });
  const savedStub = mock.method(apiClient, "get", async (url: string) => {
    assert.equal(url, `/admin/generated-templates/${draft.templateId}`);
    return { data: { success: true, data: hidden } } as never;
  });
  try { assert.deepEqual(await setAdminCafeTemplateVisibility(draft.templateId, false), hidden); }
  finally { visibilityStub.mock.restore(); savedStub.mock.restore(); }

  const listStub = mock.method(apiClient, "get", async (url: string) => {
    assert.equal(url, "/admin/generated-templates");
    return { data: { success: true, data: { templates: [hidden], limit: 20, offset: 0, total: 1 } } } as never;
  });
  try { assert.equal((await fetchAdminCafeTemplates()).templates[0]?.isVisible, false); }
  finally { listStub.mock.restore(); }
});
