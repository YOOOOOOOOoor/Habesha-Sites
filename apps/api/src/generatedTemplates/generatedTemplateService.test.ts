import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { GeneratedTemplateDesignConfigSchema, GeneratedTemplateDesignControlsSchema } from "@habesha/contracts";
import { ApiError } from "../errors/apiError.js";
import { DEFAULT_GENERATED_TEMPLATE_MODEL_ID, GENERATED_TEMPLATE_MODELS, getDefaultGeneratedTemplateModelId, resolveGeneratedTemplateModel } from "./geminiModelRegistry.js";
import { createGeneratedTemplateService, createProviderFailureDiagnostic, GENERATED_TEMPLATE_COMPATIBILITY_INSTRUCTIONS_PATH, GENERATED_TEMPLATE_DESIGN_JSON_SCHEMA, GENERATED_TEMPLATE_GENERATION_JSON_SCHEMA, GENERATED_TEMPLATE_MAX_OUTPUT_TOKENS, GENERATED_TEMPLATE_PROVIDER_TIMEOUT_MS, loadGeneratedTemplateCompatibilityInstructions, logGeneratedTemplateProviderDiagnostic, type GeneratedDesignProvider } from "./generatedTemplateService.js";

const validConfig = GeneratedTemplateDesignConfigSchema.parse({
  palette: { primary: "#1e3a2f", secondary: "#9a6b3b", background: "#faf9f6", surface: "#ffffff", text: "#1c1b18", mutedText: "#66665c", accent: "#b8834a", border: "#ded8ce" },
  typography: { preset: "editorial-serif", scale: "balanced", headingWeight: "medium" },
  globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
  header: { alignment: "left", surface: "solid", navigationStyle: "underline" },
  hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "soft" },
  menu: { presentation: "image-card", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" },
  about: { layout: "split", imagePosition: "left", textAlignment: "left" },
  gallery: { presentation: "grid", columns: 3, imageShape: "landscape" },
  contact: { layout: "split", alignment: "left", mapAction: "button" },
  footer: { presentation: "minimal", divider: "solid" },
  cards: { style: "soft", radius: "rounded" },
  responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "content-first", mobileMenuColumns: 1 },
});
const designControls = GeneratedTemplateDesignControlsSchema.parse({
  palette: { primary: "#234638", secondary: "#79532f", background: "#f7f5ec", surface: "#ffffff", text: "#1d2922", mutedText: "#4e594f", accent: "#8c602f", border: "#d8ddd4" },
  typography: { preset: "refined-heritage", scale: "expressive", headingWeight: "bold" },
  globalStyle: { mode: "light", tone: "heritage", density: "spacious", sectionSpacing: "spacious", contentWidth: "wide" },
  menu: { presentation: "editorial", columns: 2, priceAlignment: "trailing", imagePlacement: "left", categoryNavigation: "headings" },
  cards: { style: "elevated", radius: "soft" },
});
const generatedResponse = (displayName = "The Daily Edit", description = "An editorial cafe with a split hero, refined typography, and an image-led menu.", designConfig = validConfig) => ({ displayName, description, designConfig });
const fixedTime = () => new Date("2026-11-18T12:00:00.000Z");
function providerWith(response: string | Error, observe?: (input: Parameters<GeneratedDesignProvider["generate"]>[0]) => void): GeneratedDesignProvider {
  return { async generate(input) { observe?.(input); if (response instanceof Error) throw response; return response; } };
}

test("missing Gemini API key fails safely without invoking the provider", async () => {
  let called = false;
  const service = createGeneratedTemplateService({ apiKey: "", provider: { async generate() { called = true; return "{}"; } } });
  await assert.rejects(service.createDraft("Create an elegant modern cafe"), (error: unknown) => error instanceof ApiError && error.code === "GEMINI_NOT_CONFIGURED" && error.statusCode === 503);
  assert.equal(called, false);
});

test("generation returns Gemini's name and description with validated draft metadata", async () => {
  let request: Parameters<GeneratedDesignProvider["generate"]>[0] | undefined;
  const service = createGeneratedTemplateService({ apiKey: "secret-for-test", provider: providerWith(JSON.stringify(generatedResponse()), input => { request = input; }), now: fixedTime });
  const draft = await service.createDraft("Create an elegant modern cafe", "gemini-3.5-flash-lite");
  assert.equal(GeneratedTemplateDesignConfigSchema.safeParse(draft.designConfig).success, true);
  assert.equal(draft.displayName, "The Daily Edit");
  assert.equal(draft.description, "An editorial cafe with a split hero, refined typography, and an image-led menu.");
  assert.match(draft.templateId, /^generated-[a-f0-9]{32}$/u);
  assert.equal(draft.status, "draft");
  assert.equal(draft.generationMetadata?.provider, "gemini");
  assert.equal(draft.generationMetadata?.model, "gemini-3.5-flash-lite");
  assert.equal(draft.generationMetadata?.compatibilityInstructionsVersion, "1.2.0");
  assert.equal(draft.generationMetadata?.promptSha256.length, 64);
  assert.equal(draft.createdAt, "2026-11-18T12:00:00.000Z");
  assert.equal(request?.apiKey, "secret-for-test");
  assert.equal(request?.timeoutMs, GENERATED_TEMPLATE_PROVIDER_TIMEOUT_MS);
  assert.equal(request?.maxOutputTokens, GENERATED_TEMPLATE_MAX_OUTPUT_TOKENS);
  assert.equal(request?.model, "gemini-3.5-flash-lite");
  assert.match(request?.systemInstruction ?? "", /permanent compatibility instructions above are higher priority/u);
  assert.match(request?.prompt ?? "", /short, distinctive professional template name/u);
  assert.match(request?.prompt ?? "", /concise, natural sentence describing concrete visual choices/u);
  assert.match(request?.prompt ?? "", /"additionalProperties":false/u);
  assert.deepEqual(request?.responseJsonSchema, GENERATED_TEMPLATE_GENERATION_JSON_SCHEMA);
  assert.equal(JSON.stringify(request).includes("secret-for-test"), true);
  assert.equal(JSON.stringify(draft).includes("secret-for-test"), false);
});

test("different generations retain distinct metadata and older config-only responses receive safe design-based metadata", async () => {
  const responses = [
    generatedResponse("Artisan", "A warm heritage cafe with expressive serif headings and a split menu layout.", { ...validConfig, globalStyle: { ...validConfig.globalStyle, tone: "warm" } }),
    generatedResponse("Urban", "A bold contemporary cafe with geometric typography and a spacious image-card menu.", { ...validConfig, globalStyle: { ...validConfig.globalStyle, tone: "bold" } }),
  ];
  const service = createGeneratedTemplateService({ apiKey: "test", provider: { async generate() { return JSON.stringify(responses.shift()); } } });
  const artisan = await service.createDraft("Design a warm cafe");
  const urban = await service.createDraft("Design a contemporary cafe");
  assert.equal(artisan.displayName, "Artisan");
  assert.equal(urban.displayName, "Urban");
  assert.notEqual(artisan.description, urban.description);

  const legacy = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(JSON.stringify(validConfig)) });
  const compatible = await legacy.createDraft("Design a welcoming cafe");
  assert.equal(compatible.displayName, "The Daily Edit");
  assert.match(compatible.description, /editorial café identity/u);
  assert.doesNotMatch(compatible.displayName, /Generated Cafe Design|New Template/u);

  const invalidMetadata = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(JSON.stringify(generatedResponse("New Template", "A temporary cafe design generated from an administrator brief."))) });
  const safe = await invalidMetadata.createDraft("Design a cafe");
  assert.equal(safe.displayName, "The Daily Edit");
  assert.match(safe.description, /editorial café identity/u);
});

test("generation applies administrator design controls over contradictory Gemini output", async () => {
  const contradictory = { ...validConfig, palette: { ...validConfig.palette, primary: "#123456" }, typography: { ...validConfig.typography, preset: "modern-geometric" as const }, menu: { ...validConfig.menu, presentation: "minimal-list" as const } };
  let request: Parameters<GeneratedDesignProvider["generate"]>[0] | undefined;
  const service = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(JSON.stringify(generatedResponse("Heritage", "A heritage cafe with a restrained menu.", contradictory)), input => { request = input; }) });
  const draft = await service.createDraft("Create a heritage cafe", undefined, designControls);
  assert.deepEqual(draft.designConfig.palette, designControls.palette);
  assert.equal(draft.designConfig.typography.preset, "refined-heritage");
  assert.deepEqual(draft.designConfig.globalStyle, designControls.globalStyle);
  assert.deepEqual(draft.designConfig.cards, designControls.cards);
  assert.deepEqual(draft.designConfig.menu, designControls.menu);
  assert.match(request?.prompt ?? "", /Administrator-selected design controls \(these exact values are authoritative\)/u);
  assert.match(request?.prompt ?? "", /"imagePlacement":"left"/u);
});

test("refinement requests and validates only design configuration and preserves selected controls", async () => {
  let request: Parameters<GeneratedDesignProvider["generate"]>[0] | undefined;
  const service = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(JSON.stringify(validConfig), input => { request = input; }), now: fixedTime });
  const result = await service.refineDesign(validConfig, "Make the header more elegant", "gemini-3.1-pro-preview", designControls);
  assert.deepEqual(result.designConfig.palette, designControls.palette);
  assert.equal(result.designConfig.menu.presentation, "editorial");
  assert.equal(result.generationMetadata?.compatibilityInstructionsVersion, "1.2.0");
  assert.equal(request?.responseJsonSchema, GENERATED_TEMPLATE_DESIGN_JSON_SCHEMA);
  assert.match(request?.prompt ?? "", /Current validated configuration JSON:/u);
  assert.match(request?.prompt ?? "", /Administrator refinement JSON string:\n"Make the header more elegant"/u);
  const explicitMenu = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(JSON.stringify(validConfig)) });
  const menuChange = await explicitMenu.refineDesign(validConfig, "Change the menu to image cards", "gemini-3.1-pro-preview", designControls);
  assert.equal(menuChange.designConfig.menu.presentation, "image-card");
  assert.equal(menuChange.designConfig.menu.imagePlacement, "left");
  const invalid = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(JSON.stringify({ palette: {} })) });
  await assert.rejects(invalid.refineDesign(validConfig, "Make it warmer"), (error: unknown) => error instanceof ApiError && error.code === "GEMINI_INVALID_CONFIGURATION");
});

test("malformed JSON and invalid design configurations return safe provider errors", async () => {
  const malformed = createGeneratedTemplateService({ apiKey: "test", provider: providerWith("not json") });
  await assert.rejects(malformed.createDraft("Create a welcoming cafe"), (error: unknown) => error instanceof ApiError && error.code === "GEMINI_INVALID_RESPONSE" && !error.message.includes("not json"));
  const invalid = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(JSON.stringify({ designConfig: { ...validConfig, unsupported: "script" } })) });
  await assert.rejects(invalid.createDraft("Create a welcoming cafe"), (error: unknown) => error instanceof ApiError && error.code === "GEMINI_INVALID_CONFIGURATION");
});

test("transient provider failures retry within the deadline and report safe terminal errors", async () => {
  let calls = 0; const delays: number[] = [];
  const service = createGeneratedTemplateService({ apiKey: "test", random: () => 0.5, sleep: async ms => { delays.push(ms); }, provider: { async generate() { calls += 1; if (calls < 3) throw Object.assign(new Error("private busy response"), { status: 503, code: "UNAVAILABLE" }); return JSON.stringify(generatedResponse()); } } });
  assert.equal((await service.createDraft("Design a modern cafe")).status, "draft");
  assert.equal(calls, 3); assert.deepEqual(delays, [375, 750]);
  const failed = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(Object.assign(new Error("private provider response"), { status: 403, code: "PERMISSION_DENIED" })) });
  await assert.rejects(failed.createDraft("Design a cafe"), (error: unknown) => error instanceof ApiError && error.code === "MODEL_CONFIGURATION_ERROR" && !error.message.includes("private provider"));
});

test("request deadlines shrink across retries and skip a retry when backoff exceeds the deadline", async () => {
  const observed: number[] = []; let clock = 1_000;
  const service = createGeneratedTemplateService({ apiKey: "test", timeoutMs: 20_000, nowMs: () => clock, sleep: async ms => { clock += ms; }, random: () => 1, provider: { async generate(input) { observed.push(input.timeoutMs); clock += 15_000; if (observed.length === 1) throw Object.assign(new Error("busy"), { status: 503, code: "UNAVAILABLE" }); return JSON.stringify(generatedResponse()); } } });
  assert.equal((await service.createDraft("Design a modern cafe")).status, "draft");
  assert.deepEqual(observed, [20_000, 4_500]);

  let calls = 0; let now = 0;
  const tooLate = createGeneratedTemplateService({ apiKey: "test", timeoutMs: 5_000, nowMs: () => now, random: () => 1, sleep: async ms => { now += ms; }, provider: { async generate() { calls += 1; now += 4_600; throw Object.assign(new Error("busy"), { status: 503, code: "UNAVAILABLE" }); } } });
  await assert.rejects(tooLate.createDraft("Design a cafe"), (error: unknown) => error instanceof ApiError && error.code === "MODEL_TEMPORARILY_UNAVAILABLE");
  assert.equal(calls, 1);
});

test("timeouts and non-transient provider failures return safe errors without unnecessary retries", async () => {
  const timeout = createGeneratedTemplateService({ apiKey: "test", provider: providerWith(new Error("request timed out")) });
  await assert.rejects(timeout.createDraft("Create a cafe"), (error: unknown) => error instanceof ApiError && error.code === "MODEL_REQUEST_TIMEOUT" && error.statusCode === 504);
  for (const [status, code] of [[400, "INVALID_ARGUMENT"], [401, "UNAUTHENTICATED"], [403, "PERMISSION_DENIED"]] as const) {
    let calls = 0;
    const service = createGeneratedTemplateService({ apiKey: "test", provider: { async generate() { calls += 1; throw Object.assign(new Error("private details"), { status, code }); } } });
    await assert.rejects(service.createDraft("Design a cafe"), (error: unknown) => error instanceof ApiError && error.code === "MODEL_CONFIGURATION_ERROR" && !error.message.includes("private details"));
    assert.equal(calls, 1);
  }
});

test("provider failure diagnostics redact credentials and request content", () => {
  const apiKey = "AIzaSyPrivateProviderKey000000000000000";
  const prompt = "confidential cafe brief: open at 7am";
  const error = Object.assign(new Error(`Invalid credential ${apiKey}; ${prompt}`), { status: 403, code: "PERMISSION_DENIED" });
  const diagnostic = createProviderFailureDiagnostic(error, { apiKey, prompt });
  assert.equal(diagnostic.status, 403);
  assert.equal(diagnostic.code, "PERMISSION_DENIED");
  assert.doesNotMatch(JSON.stringify(diagnostic), /AIzaSyPrivate|confidential cafe brief|open at 7am/u);
  const entries: string[] = [];
  logGeneratedTemplateProviderDiagnostic(error, { apiKey, prompt }, "development", entry => entries.push(entry));
  assert.equal(entries.length, 1);
  assert.doesNotMatch(entries[0]!, /AIzaSyPrivate|confidential cafe brief/u);
  logGeneratedTemplateProviderDiagnostic(error, { apiKey, prompt }, "production", entry => entries.push(entry));
  assert.equal(entries.length, 1);
});

test("model registry and Gemini JSON schemas remain supported", async () => {
  assert.deepEqual(GENERATED_TEMPLATE_MODELS.map(option => option.id), ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
  assert.equal(DEFAULT_GENERATED_TEMPLATE_MODEL_ID, "gemini-3.8-flash");
  assert.equal(resolveGeneratedTemplateModel(), DEFAULT_GENERATED_TEMPLATE_MODEL_ID);
  assert.equal(getDefaultGeneratedTemplateModelId("gemini-3.1-pro-preview"), DEFAULT_GENERATED_TEMPLATE_MODEL_ID);
  assert.throws(() => resolveGeneratedTemplateModel("gemini-3.1-pro-preview"), (error: unknown) => error instanceof ApiError && error.code === "GEMINI_MODEL_UNSUPPORTED");
  assert.throws(() => resolveGeneratedTemplateModel("made-up-model"), (error: unknown) => error instanceof ApiError && error.code === "GEMINI_MODEL_UNSUPPORTED");
  const supported = new Set(["type", "properties", "required", "additionalProperties", "enum", "anyOf", "oneOf", "items", "minimum", "maximum", "format", "title", "description", "nullable", "$defs", "$ref", "$id", "$anchor", "propertyOrdering"]);
  const keywords = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) { keywords.add(key); if (key === "properties" && child && typeof child === "object" && !Array.isArray(child)) Object.values(child).forEach(visit); else if (key !== "required" && key !== "enum") visit(child); }
  };
  visit(GENERATED_TEMPLATE_DESIGN_JSON_SCHEMA); visit(GENERATED_TEMPLATE_GENERATION_JSON_SCHEMA);
  assert.deepEqual([...keywords].filter(key => !supported.has(key)), []);
  assert.deepEqual((GENERATED_TEMPLATE_GENERATION_JSON_SCHEMA as { required: string[] }).required.sort(), ["description", "designConfig", "displayName"]);
  const instructions = await loadGeneratedTemplateCompatibilityInstructions();
  assert.equal(instructions.version, "1.2.0");
  assert.equal(instructions.text, (await readFile(GENERATED_TEMPLATE_COMPATIBILITY_INSTRUCTIONS_PATH, "utf8")).trim());
});
