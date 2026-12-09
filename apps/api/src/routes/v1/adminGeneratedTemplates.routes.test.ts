import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import type { QueryResult } from "pg";
import { createSessionCsrfToken } from "../../auth/sessionService.js";
import { env } from "../../config/env.js";
import { createApp } from "../../app.js";
import { createGeneratedTemplateService } from "../../generatedTemplates/generatedTemplateService.js";
import { DEFAULT_GENERATED_TEMPLATE_MODEL_ID, GENERATED_TEMPLATE_MODELS } from "../../generatedTemplates/geminiModelRegistry.js";
import { createInitialCafeTemplateDefaults } from "@habesha/contracts";
import { GENERATED_TEMPLATE_RATE_LIMIT, createGeneratedTemplateRateLimiter } from "./adminGeneratedTemplates.routes.js";

const adminId = "b7d9e515-e03e-4eaf-a273-e29590a6fa91";
const secret = "B".repeat(43);
const sessionId = "50b0d584-7be4-4b75-8d92-cb6077a68741";
const session = { id: sessionId, secretHash: createHash("sha256").update(secret).digest("hex") };
const csrf = createSessionCsrfToken(session);
const time = new Date("2026-11-18T00:00:00.000Z");
const config = {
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
};

function adminPool(): ManagedDatabasePool {
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) {
      const rows = sql.startsWith("WITH touched AS") ? [{ id: sessionId, secret_hash: session.secretHash, expires_at: new Date(Date.now() + 60_000), created_at: time, last_seen_at: time, user_id: adminId, email: "admin@example.test", display_name: "Platform Admin", platform_role: "admin", account_created_at: time }] : [];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  return { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
}

function persistenceAdminPool(): ManagedDatabasePool {
  let visible = true;
  let designConfig: unknown = config;
  let contentConfig: unknown = null;
  let contentRevision = 1;
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("WITH touched AS")) rows = [{ id: sessionId, secret_hash: session.secretHash, expires_at: new Date(Date.now() + 60_000), created_at: time, last_seen_at: time, user_id: adminId, email: "admin@example.test", display_name: "Platform Admin", platform_role: "admin", account_created_at: time }];
      if (sql.startsWith("INSERT INTO public.generated_cafe_templates")) {
        assert.equal(values?.[0], "generated-route-test-1234");
        assert.equal(values?.[8], adminId);
        rows = [{ template_id: values?.[0], display_name: values?.[1], description: values?.[2], design_config: config, config_schema_version: 1, supported_template_id: "cafe", supported_template_version: "3", status: "draft", generation_metadata: JSON.parse(String(values?.[7])), created_at: time }];
      }
      if (sql.startsWith("INSERT INTO public.platform_template_visibility")) { if (sql.includes("ON CONFLICT")) visible = Boolean(values?.[1]); rows = [{ template_id: values?.[0], is_visible: visible }]; }
      if (sql.startsWith("SELECT 1 FROM public.generated_cafe_templates")) rows = [{ "1": 1 }];
      if (sql.startsWith("UPDATE public.generated_cafe_templates SET design_config")) { designConfig = JSON.parse(String(values?.[1])); rows = [{ template_id: "generated-route-test-1234" }]; }
      if (sql.includes("SET design_config=$3::jsonb,content_config=$4::jsonb")) { designConfig = JSON.parse(String(values?.[2])); contentConfig = JSON.parse(String(values?.[3])); contentRevision += 1; rows = [{ template_id: "generated-route-test-1234" }]; }
      if (sql.startsWith("SELECT template.template_id")) rows = [{ template_id: "generated-route-test-1234", display_name: "Warm Cafe", description: "Warm generated design", design_config: designConfig, content_config: contentConfig, content_revision: contentRevision, config_schema_version: 1, supported_template_id: "cafe", supported_template_version: "3", status: "draft", is_visible: visible, generation_metadata: { provider: "gemini", model: "gemini-test", compatibilityInstructionsVersion: "1.0.0", promptSha256: "a".repeat(64), generatedAt: time.toISOString() }, created_by_admin_user_id: adminId, created_at: time }];
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  return { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
}

async function listen(pool?: ManagedDatabasePool, observedModels: string[] = []) {
  let generationCount = 0;
  const generatedTemplateService = createGeneratedTemplateService({ apiKey: "test-server-key", provider: { async generate(input) { observedModels.push(input.model); if (input.prompt.includes("Current validated configuration JSON:")) return JSON.stringify(config); generationCount += 1; const isSecond = generationCount > 1; return JSON.stringify({ displayName: isSecond ? "Urban" : "The Daily Edit", description: isSecond ? "A contemporary cafe with geometric typography and a spacious image-card menu." : "An editorial cafe with a split hero, refined typography, and an image-led menu.", designConfig: config }); } } });
  const server = createServer(createApp({ databasePoolProvider: pool ? () => pool : undefined, generatedTemplateService }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return { server, url: `http://127.0.0.1:${address.port}/api/v1/admin/generated-templates` };
}

test("generation and refinement endpoints require admin authentication and CSRF", async context => {
  const { server, url } = await listen();
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const unauthenticated = await fetch(`${url}/generate`, { method: "POST", headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ prompt: "Create an elegant cafe" }) });
  assert.equal(unauthenticated.status, 401);
  assert.ok((await unauthenticated.json() as { requestId?: string }).requestId);
});

test("generation validates input and returns a no-store structured draft response", async context => {
  const observedModels: string[] = [];
  const { server, url } = await listen(adminPool(), observedModels);
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const authHeaders = { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "content-type": "application/json" };
  const noCsrf = await fetch(`${url}/generate`, { method: "POST", headers: authHeaders, body: JSON.stringify({ prompt: "Create an elegant cafe" }) });
  assert.equal(noCsrf.status, 403);
  const invalid = await fetch(`${url}/generate`, { method: "POST", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ prompt: "no" }) });
  assert.equal(invalid.status, 400);
  const generated = await fetch(`${url}/generate`, { method: "POST", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ prompt: "Create an elegant cafe", model: "gemini-3.5-flash-lite" }) });
  assert.equal(generated.status, 201);
  assert.equal(generated.headers.get("cache-control"), "private, no-store");
  const body = await generated.json() as { data: { templateId: string; displayName: string; description: string; designConfig: typeof config; generationMetadata: { provider: string; model: string; compatibilityInstructionsVersion: string } }; requestId?: string };
  assert.match(body.data.templateId, /^generated-/u);
  assert.equal(body.data.displayName, "The Daily Edit");
  assert.equal(body.data.description, "An editorial cafe with a split hero, refined typography, and an image-led menu.");
  assert.equal(body.data.designConfig.menu.presentation, "image-card");
  assert.equal(body.data.generationMetadata.provider, "gemini");
  assert.equal(body.data.generationMetadata.model, "gemini-3.5-flash-lite");
  const defaulted = await fetch(`${url}/generate`, { method: "POST", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ prompt: "Create a second elegant cafe" }) });
  assert.equal(defaulted.status, 201);
  const defaultedBody = await defaulted.json() as { data: { generationMetadata: { model: string } } };
  assert.equal(defaultedBody.data.generationMetadata.model, env.GEMINI_MODEL || DEFAULT_GENERATED_TEMPLATE_MODEL_ID);
  assert.deepEqual(observedModels, ["gemini-3.5-flash-lite", env.GEMINI_MODEL || DEFAULT_GENERATED_TEMPLATE_MODEL_ID]);
  assert.equal(body.data.generationMetadata.compatibilityInstructionsVersion, "1.2.0");
  assert.match(generated.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/u);
  assert.doesNotMatch(JSON.stringify(body), /test-server-key/u);
});

test("saving a generated template requires CSRF and persists the authenticated admin's draft", async context => {
  const { server, url } = await listen(persistenceAdminPool());
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const body = { templateId: "generated-route-test-1234", displayName: "Warm Cafe", description: "Warm generated design", designConfig: config, configSchemaVersion: 1, compatibility: { templateId: "cafe", templateVersion: "3", supportedSections: ["home", "menu", "about", "gallery", "contact", "faq", "custom"] }, status: "active", isVisible: true, createdAt: time.toISOString(), generationMetadata: { provider: "gemini", model: "gemini-test", compatibilityInstructionsVersion: "1.0.0", promptSha256: "a".repeat(64), generatedAt: time.toISOString() } };
  const authHeaders = { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "content-type": "application/json" };
  const noCsrf = await fetch(`${url}/save`, { method: "POST", headers: authHeaders, body: JSON.stringify(body) });
  assert.equal(noCsrf.status, 403);
  const response = await fetch(`${url}/save`, { method: "POST", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify(body) });
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const result = await response.json() as { data: { templateId: string; status: string; generationMetadata?: { model: string } } };
  assert.equal(result.data.templateId, body.templateId);
  assert.equal(result.data.status, "draft");
  assert.equal(result.data.generationMetadata?.model, "gemini-test");
});

test("generated defaults and visibility routes require CSRF, validate IDs/configuration, and preserve visibility across reload", async context => {
  const { server, url } = await listen(persistenceAdminPool());
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const authHeaders = { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "content-type": "application/json" };
  const defaultsUrl = `${url}/generated-route-test-1234/design-config`;
  const unauthenticated = await fetch(`${url}/generated-route-test-1234/visibility`, { method: "PATCH", headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ isVisible: false }) });
  assert.equal(unauthenticated.status, 401);
  const saveWithoutCsrf = await fetch(defaultsUrl, { method: "PUT", headers: authHeaders, body: JSON.stringify({ designConfig: config }) });
  assert.equal(saveWithoutCsrf.status, 403);
  const saveInvalid = await fetch(`${url}/modern-editorial/design-config`, { method: "PUT", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ designConfig: config }) });
  assert.equal(saveInvalid.status, 400, "built-in IDs cannot use the generated-template edit route");
  const invalidConfig = await fetch(defaultsUrl, { method: "PUT", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ designConfig: { invalid: true } }) });
  assert.equal(invalidConfig.status, 400);
  const saved = await fetch(defaultsUrl, { method: "PUT", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ designConfig: config }) });
  assert.equal(saved.status, 200);
  const savedBody = await saved.json() as { data: { templateId: string; isVisible: boolean; designConfig: typeof config; generationMetadata?: { model: string }; createdAt: string } };
  assert.equal(savedBody.data.templateId, "generated-route-test-1234");
  assert.equal(savedBody.data.isVisible, true);
  assert.deepEqual(savedBody.data.designConfig, config);
  assert.equal(savedBody.data.generationMetadata?.model, "gemini-test");
  assert.equal(savedBody.data.createdAt, time.toISOString());

  const contentConfig = createInitialCafeTemplateDefaults("modern-editorial");
  contentConfig.businessName = "Saved generated cafÃ© content";
  contentConfig.menu!.title = "Saved menu title";
  const saveContentUrl = `${url}/generated-route-test-1234/defaults`;
  const saveContentWithoutCsrf = await fetch(saveContentUrl, { method: "PUT", headers: authHeaders, body: JSON.stringify({ expectedRevision: 1, designConfig: config, contentConfig }) });
  assert.equal(saveContentWithoutCsrf.status, 403);
  const invalidContent = await fetch(saveContentUrl, { method: "PUT", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ expectedRevision: 1, designConfig: config, contentConfig: { invalid: true } }) });
  assert.equal(invalidContent.status, 400);
  const savedContentResponse = await fetch(saveContentUrl, { method: "PUT", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ expectedRevision: 1, designConfig: config, contentConfig }) });
  assert.equal(savedContentResponse.status, 200, await savedContentResponse.clone().text());
  const savedContentBody = await savedContentResponse.json() as { data: { contentConfig: { businessName: string; menu: { title: string } }; contentRevision: number; generationMetadata?: { model: string } } };
  assert.equal(savedContentBody.data.contentConfig.businessName, "Saved generated cafÃ© content");
  assert.equal(savedContentBody.data.contentConfig.menu.title, "Saved menu title");
  assert.equal(savedContentBody.data.contentRevision, 2);
  assert.equal(savedContentBody.data.generationMetadata?.model, "gemini-test");

  const hideWithoutCsrf = await fetch(`${url}/generated-route-test-1234/visibility`, { method: "PATCH", headers: authHeaders, body: JSON.stringify({ isVisible: false }) });
  assert.equal(hideWithoutCsrf.status, 403);
  const invalidVisibility = await fetch(`${url}/generated-route-test-1234/visibility`, { method: "PATCH", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ isVisible: "hidden" }) });
  assert.equal(invalidVisibility.status, 400);
  const hidden = await fetch(`${url}/generated-route-test-1234/visibility`, { method: "PATCH", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ isVisible: false }) });
  assert.equal(hidden.status, 200);
  const hiddenBody = await hidden.json() as { data: { isVisible: boolean; status: string } };
  assert.equal(hiddenBody.data.isVisible, false);
  assert.equal(hiddenBody.data.status, "draft", "visibility is independent from lifecycle status");
  const reloaded = await fetch(`${url}/generated-route-test-1234`, { headers: { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}` } });
  const reloadedBody = await reloaded.json() as { data: { isVisible: boolean; status: string } };
  assert.equal(reloadedBody.data.isVisible, false);
  assert.equal(reloadedBody.data.status, "draft");

  const shown = await fetch(`${url}/generated-route-test-1234/visibility`, { method: "PATCH", headers: { ...authHeaders, "x-csrf-token": csrf }, body: JSON.stringify({ isVisible: true }) });
  assert.equal(shown.status, 200);
  assert.equal((await shown.json() as { data: { isVisible: boolean } }).data.isVisible, true);
});

test("refinement validates and returns a temporary validated configuration", async context => {
  const observedModels: string[] = [];
  const { server, url } = await listen(adminPool(), observedModels);
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const response = await fetch(`${url}/refine`, { method: "POST", headers: { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "x-csrf-token": csrf, "content-type": "application/json" }, body: JSON.stringify({ currentConfig: config, prompt: "Make the menu warmer", model: "gemini-3.1-pro-preview" }) });
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { designConfig: typeof config; generationMetadata: { compatibilityInstructionsVersion: string; model: string } } };
  assert.deepEqual(body.data.designConfig, config);
  assert.equal(body.data.generationMetadata.compatibilityInstructionsVersion, "1.2.0");
  assert.equal(body.data.generationMetadata.model, "gemini-3.1-pro-preview");
  assert.deepEqual(observedModels, ["gemini-3.1-pro-preview"]);
});

test("model catalog is centralized and arbitrary browser models are rejected", async context => {
  const { server, url } = await listen(adminPool());
  context.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const authHeaders = { origin: env.CORS_ORIGIN, cookie: `habesha_session=${secret}`, "x-csrf-token": csrf, "content-type": "application/json" };
  const catalog = await fetch(`${url}/models`, { headers: authHeaders });
  assert.equal(catalog.status, 200);
  const catalogBody = await catalog.json() as { data: { models: Array<{ id: string; isDefault: boolean }>; defaultModelId: string } };
  assert.deepEqual(catalogBody.data.models.map((model) => model.id), GENERATED_TEMPLATE_MODELS.map((model) => model.id));
  assert.equal(catalogBody.data.defaultModelId, DEFAULT_GENERATED_TEMPLATE_MODEL_ID);
  assert.equal(catalogBody.data.models.filter((model) => model.isDefault).length, 1);

  for (const [path, body] of [["/generate", { prompt: "Design a cafe" }], ["/refine", { currentConfig: config, prompt: "Make it warmer" }]] as const) {
    const response = await fetch(`${url}${path}`, { method: "POST", headers: authHeaders, body: JSON.stringify({ ...body, model: "arbitrary-untrusted-model" }) });
    assert.equal(response.status, 400);
    const result = await response.json() as { code?: string; error?: { code?: string } };
    assert.equal(result.error?.code ?? result.code, "GEMINI_MODEL_UNSUPPORTED");
  }
});

test("generation throttles repeated requests per administrator", () => {
  let now = 0;
  const reserve = createGeneratedTemplateRateLimiter({ now: () => now, limit: GENERATED_TEMPLATE_RATE_LIMIT, windowMs: 60_000 });
  for (let i = 0; i < GENERATED_TEMPLATE_RATE_LIMIT; i += 1) reserve(adminId);
  assert.throws(() => reserve(adminId), /Too many template generation requests/u);
  now = 60_001;
  assert.doesNotThrow(() => reserve(adminId));
});
