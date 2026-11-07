import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import express, { type Express } from "express";
import {
  ApiErrorResponseSchema,
  PaginationQuerySchema,
  PublicWebsiteDataSchema,
  PublicWebsiteSlugParamsSchema,
  createApiSuccessResponseSchema,
  makeApiSuccessResponse,
} from "@habesha/contracts";
import { createApp } from "../app.js";
import { errorHandler, attachRequestId } from "../middleware/errorHandler.js";
import { notFound } from "../middleware/notFound.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { createSsrRuntime } from "./ssrRuntime.js";
import type { PublicWebsiteData } from "@habesha/contracts";
import type { PublicWebsiteResolution, PublicWebsiteService } from "./publicWebsiteService.js";

const testWebsite: PublicWebsiteData = {
  slug: "test-business",
  businessName: "Test Business Cafe",
  description: "Temporary Express SSR integration content.",
  seo: {
    title: "Test Business Cafe | Habesha Sites",
    description: "Temporary SEO description for integration testing.",
    canonicalUrl: "https://example.test/site/test-business",
    openGraphImageUrl: "https://example.test/test-business.jpg",
  },
};

let productionRuntime: Awaited<ReturnType<typeof createSsrRuntime>>;
let developmentRuntime: Awaited<ReturnType<typeof createSsrRuntime>>;

before(async () => {
  productionRuntime = await createSsrRuntime("production");
  developmentRuntime = await createSsrRuntime("development");
});

after(async () => {
  await developmentRuntime.close?.();
});

async function withServer(
  service: PublicWebsiteService,
  renderer = productionRuntime.renderer,
  callback: (baseUrl: string) => Promise<void>,
  runtime = productionRuntime,
) {
  const app = createApp({
    publicWebsiteService: service,
    publicWebsiteRenderer: renderer,
    clientAssetsDirectory: runtime.clientAssetsDirectory,
    devMiddleware: runtime.devMiddleware,
  });
  await withAppServer(app, callback);
}

async function withAppServer(app: Express, callback: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function serviceReturning(result: PublicWebsiteResolution, onResolve?: (slug: string) => void): PublicWebsiteService {
  return {
    async resolveBySlug(slug) {
      onResolve?.(slug);
      return result;
    },
  };
}

test("Express resolves the slug, validates data, and returns production SSR HTML", async () => {
  let resolvedSlug = "";
  let renderedUrl = "";
  let renderedData: PublicWebsiteData | undefined;
  const renderer = {
    async render(url: string, data: PublicWebsiteData) {
      renderedUrl = url;
      renderedData = data;
      return productionRuntime.renderer.render(url, data);
    },
  };

  await withServer(
    serviceReturning({ state: "published", data: testWebsite }, (slug) => (resolvedSlug = slug)),
    renderer,
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/site/test-business`);
      const html = await response.text();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type")?.split(";")[0], "text/html");
      assert.equal(response.headers.get("cache-control"), null);
      assert.equal(resolvedSlug, "test-business");
      assert.equal(renderedUrl, "/site/test-business");
      assert.deepEqual(renderedData, testWebsite);
      assert.match(html, /<title>Test Business Cafe \| Habesha Sites<\/title>/);
      assert.match(html, /Temporary Express SSR integration content\./);
      assert.match(html, /data-ssr="true"/);
      assert.match(html, /name="description" content="Temporary SEO description for integration testing\."/);
    },
  );
});

test("development SSR runs through Vite middleware inside the Express server", async () => {
  await withServer(
    serviceReturning({ state: "published", data: testWebsite }),
    developmentRuntime.renderer,
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/site/test-business`);
      const html = await response.text();
      assert.equal(response.status, 200);
      assert.match(html, /<title>Test Business Cafe \| Habesha Sites<\/title>/);
      assert.match(html, /Temporary Express SSR integration content\./);
      assert.match(html, /src="\/@vite\/client"/);

      const viteClient = await fetch(`${baseUrl}/@vite/client`);
      assert.equal(viteClient.status, 200);
    },
    developmentRuntime,
  );
});

test("missing websites do not render a fixture", async () => {
  let renderCount = 0;
  await withServer(
    serviceReturning({ state: "not-found" }),
    { render() { renderCount += 1; return "fake site"; } },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/site/missing-business`);
      assert.equal(response.status, 404);
      assert.equal(renderCount, 0);
      assert.equal((await response.json()).code, "WEBSITE_NOT_FOUND");
    },
  );
});

test("invalid slugs are rejected before the resolver is called", async () => {
  let resolveCount = 0;
  await withServer(
    serviceReturning({ state: "not-found" }, () => (resolveCount += 1)),
    productionRuntime.renderer,
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/site/Invalid_Slug`);
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.equal(body.success, false);
      assert.equal(body.code, "VALIDATION_FAILED");
      assert.equal(body.details[0].source, "params");
      assert.equal(resolveCount, 0);
    },
  );
});

test("unpublished, suspended, and expired states are resolved before rendering", async () => {
  for (const [state, expectedStatus] of [["unpublished", 404], ["suspended", 503], ["expired", 503]] as const) {
    let renderCount = 0;
    await withServer(
      serviceReturning({ state }),
      { render() { renderCount += 1; return "must not render"; } },
      async (baseUrl) => {
        const response = await fetch(`${baseUrl}/site/test-business`);
        assert.equal(response.status, expectedStatus);
        assert.equal(renderCount, 0);
        assert.match(await response.text(), /unavailable|not publicly available/i);
      },
    );
  }
});

test("rendering errors use centralized safe handling", async () => {
  await withServer(
    serviceReturning({ state: "published", data: testWebsite }),
    { render() { throw new Error("private renderer internals"); } },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/site/test-business`);
      const html = await response.text();
      assert.equal(response.status, 500);
      assert.match(html, /We could not load this website/);
      assert.ok(!html.includes("private renderer internals"));
    },
  );
});

test("health, API 404, malformed JSON, and client asset serving remain available", async () => {
  await withServer(
    serviceReturning({ state: "not-found" }),
    productionRuntime.renderer,
    async (baseUrl) => {
      const health = await fetch(`${baseUrl}/api/v1/health`);
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { success: true, data: { status: "ok" } });

      const missingApiRoute = await fetch(`${baseUrl}/api/v1/no-such-route`);
      assert.equal(missingApiRoute.status, 404);
      const missingBody = await missingApiRoute.json();
      assert.equal(missingBody.code, "NOT_FOUND");
      assert.equal(ApiErrorResponseSchema.safeParse(missingBody).success, true);

      const malformedJson = await fetch(`${baseUrl}/api/v1/health`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      });
      assert.equal(malformedJson.status, 400);
      assert.equal((await malformedJson.json()).code, "INVALID_JSON");

      const manifestPath = new URL("../../../web/dist/client/.vite/manifest.json", import.meta.url);
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, { file: string }>;
      const asset = await fetch(`${baseUrl}/${manifest["index.html"].file}`);
      assert.equal(asset.status, 200);
      assert.match(asset.headers.get("cache-control") ?? "", /immutable/);
    },
  );
});

test("shared request validation accepts valid body, params, and query and reports field errors", async () => {
  const validationApp = express();
  validationApp.use(attachRequestId, express.json());
  validationApp.post(
    "/validate/:slug",
    validateRequest({
      body: PublicWebsiteDataSchema,
      params: PublicWebsiteSlugParamsSchema,
      query: PaginationQuerySchema,
    }),
    (_request, response) => response.json(makeApiSuccessResponse(response.locals.validated)),
  );
  validationApp.get("/boom", () => { throw new Error("internal test detail"); });
  validationApp.use(notFound, errorHandler);

  await withAppServer(validationApp, async (baseUrl) => {
    const valid = await fetch(`${baseUrl}/validate/test-business?limit=7&cursor=next-page`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(testWebsite),
    });
    assert.equal(valid.status, 200);
    const validBody = await valid.json();
    assert.equal(createApiSuccessResponseSchema(PublicWebsiteDataSchema).safeParse({
      success: true,
      data: validBody.data.body,
    }).success, true);
    assert.equal(validBody.data.params.slug, "test-business");
    assert.deepEqual(validBody.data.query, { limit: 7, cursor: "next-page" });

    const invalid = await fetch(`${baseUrl}/validate/Invalid_Slug?limit=0`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...testWebsite, businessName: "" }),
    });
    assert.equal(invalid.status, 400);
    const invalidBody = await invalid.json();
    assert.equal(ApiErrorResponseSchema.safeParse(invalidBody).success, true);
    assert.equal(invalidBody.success, false);
    assert.equal(invalidBody.code, "VALIDATION_FAILED");
    assert.ok(invalidBody.requestId);
    assert.deepEqual(new Set(invalidBody.details.map((detail: { source: string }) => detail.source)), new Set(["body", "params", "query"]));

    const unexpected = await fetch(`${baseUrl}/boom`);
    assert.equal(unexpected.status, 500);
    const unexpectedBody = await unexpected.json();
    assert.equal(unexpectedBody.success, false);
    assert.equal(unexpectedBody.code, "INTERNAL_ERROR");
    assert.ok(!JSON.stringify(unexpectedBody).includes("internal test detail"));
  });
});
