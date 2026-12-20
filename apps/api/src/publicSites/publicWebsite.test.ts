import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import express, { type Express } from "express";
import { createServer as createViteServer, loadConfigFromFile } from "vite";
import {
  ApiErrorResponseSchema,
  PaginationQuerySchema,
  PublicWebsiteDataSchema,
  PublicWebsiteSlugParamsSchema,
  createApiSuccessResponseSchema,
  makeApiSuccessResponse,
  createInitialCafeWebsiteContent,
  GeneratedTemplateDesignConfigSchema,
  upgradeCafeWebsiteContent,
  upgradeCafeWebsiteContentV2,
} from "@habesha/contracts";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { ApiError } from "../errors/apiError.js";
import { errorHandler, attachRequestId } from "../middleware/errorHandler.js";
import { notFound } from "../middleware/notFound.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { createSsrRuntime } from "./ssrRuntime.js";
import { createPublicDiscoveryRouter } from "./publicWebsite.routes.js";
import type { PublicWebsiteData } from "@habesha/contracts";
import type { PublicWebsiteResolution, PublicWebsiteService } from "./publicWebsiteService.js";

const testWebsite: PublicWebsiteData = {
  templateId: "cafe",
  templateVersion: "1",
  slug: "test-business",
  businessName: "Test Business Cafe",
  description: "Temporary Express SSR integration content.",
  seo: {
    title: "Test Business Cafe | Habesha Sites",
    description: "Temporary SEO description for integration testing.",
    canonicalUrl: "https://example.test/site/test-business",
    openGraphImageUrl: "https://example.test/test-business.jpg",
  },
  platformBrandingEnabled: true,
  hero: { title: "Test Business Cafe", description: "Temporary Express SSR integration content." },
  menu: { title: "Our menu", intro: "A few favorites from the kitchen.", categories: [{ id: "coffee", name: "Coffee", items: [{ id: "espresso", name: "Espresso", description: "A short, rich coffee.", price: { amount: 120, currency: "ETB" }, featured: true }] }] },
  about: { title: "Our story", story: "A neighborhood table for good coffee." },
  gallery: { title: "From our cafe", images: [{ id: "room", imageUrl: "https://example.test/cafe.jpg", alt: "Sunlit cafe tables" }] },
  contact: { phone: "+251911000000", email: "hello@example.test", address: { locality: "Addis Ababa" }, openingHours: [{ day: "monday", closed: true }], socialLinks: [{ label: "Instagram", url: "https://instagram.com/example" }] },
  presentation: { visibleSections: { hero: true, menu: true, about: true, gallery: true, contact: true }, theme: "forest-cream" },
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
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(resolvedSlug, "test-business");
      assert.equal(renderedUrl, "/site/test-business");
      assert.deepEqual(renderedData, PublicWebsiteDataSchema.parse(testWebsite));
      assert.match(html, /<title>Test Business Cafe \| Habesha Sites<\/title>/);
      assert.match(html, /Temporary Express SSR integration content\./);
      assert.match(html, /Our menu/);
      assert.match(html, /Espresso/);
      assert.match(html, /Our story/);
      assert.match(html, /Sunlit cafe tables/);
      assert.match(html, /Opening hours/);
      assert.match(html, /data-ssr="true"/);
      assert.match(html, /<style id="public-site-loader-critical">/u);
      assert.match(html, /body class="public-site-loading"/u);
      assert.match(html, /id="public-site-loader" role="status" aria-live="polite"/u);
      assert.match(html, /Loading website\.\.\./u);
      assert.match(html, /data-public-site-loading="true"/u);
      assert.match(html, /public-site-root-fallback 0s linear 2s/u);
      assert.match(html, /name="description" content="Temporary SEO description for integration testing\."/);
      assert.match(html, /property="og:title" content="Test Business Cafe \| Habesha Sites"/);
      assert.match(html, /property="og:type" content="website"/);
      assert.match(html, /name="twitter:card" content="summary_large_image"/);
      assert.match(html, /name="twitter:description" content="Temporary SEO description for integration testing\."/);
      assert.match(html, /application\/ld\+json/);
      assert.equal([...html.matchAll(/name="description"/gu)].length, 1);
      if (process.env.PUBLIC_SITE_ORIGIN) {
        assert.match(html, new RegExp(`property="og:url" content="${process.env.PUBLIC_SITE_ORIGIN.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\/site\/test-business"`));
        assert.equal([...html.matchAll(/rel="canonical"/gu)].length, 1);
      }
      const stylesheet = html.match(/<link rel="stylesheet" crossorigin href="([^"]+\.css)">/)?.[1];
      assert.ok(stylesheet, "production SSR should link the manifest CSS asset");
      const css = await fetch(new URL(stylesheet, baseUrl));
      assert.equal(css.status, 200);
      assert.match(css.headers.get("content-type") ?? "", /text\/css/);
      const cssText = await css.text();
      assert.match(cssText, /\.cafe-site/);
      assert.match(cssText, /--habesha-global-css-ready/u);
      assert.match(cssText, /--habesha-cafe-css-ready/u);
      assert.match(html, /<link rel="icon" href="data:,">/);
    },
  );
});

test("published websites with different slugs render with the runtime branding entitlement", async () => {
  const slugs = ["published-cafe-one", "published-cafe-two"];
  const service: PublicWebsiteService = {
    async resolveBySlug(slug) {
      if (!slugs.includes(slug)) return { state: "not-found" };
      return { state: "published", data: { ...testWebsite, slug, platformBrandingEnabled: false } };
    },
  };

  await withServer(service, productionRuntime.renderer, async (baseUrl) => {
    for (const slug of slugs) {
      const response = await fetch(`${baseUrl}/site/${slug}`);
      const html = await response.text();
      assert.equal(response.status, 200, `${slug} should render successfully`);
      assert.match(html, new RegExp(`data-website="[^"]*${slug}`));
      assert.doesNotMatch(html, /Powered by Habesha Sites/u);
    }
  });
});

test("public discovery endpoints produce escaped sitemap XML and exclude private crawl areas", async () => {
  const app = express();
  app.use(createPublicDiscoveryRouter(async () => ["/site/cafe", "/site/cafe/menu"], "https://public.example"));
  await withAppServer(app, async (baseUrl) => {
    const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get("content-type") ?? "", /application\/xml/);
    assert.match(await sitemap.text(), /https:\/\/public\.example\/site\/cafe/);
    const robots = await fetch(`${baseUrl}/robots.txt`);
    const policy = await robots.text();
    assert.match(policy, /Allow: \/site\//);
    assert.match(policy, /Disallow: \/customer/);
    assert.match(policy, /Disallow: \/api\//);
    assert.match(policy, /Sitemap: https:\/\/public\.example\/sitemap\.xml/);
  });
});

test("published v3 menu and composite item routes SSR successfully and reject missing items", async () => {
  const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "route-cafe", businessName: "Route Cafe", description: "Menu routes." })));
  content.pages.push({ id: "about-us", slug: "about-us", title: "About", navLabel: "About", visibleInNavigation: true, publiclyAccessible: true, sections: [], seo: { title: "About Route Cafe", description: "A page-specific search summary.", socialTitle: "Meet Route Cafe", socialDescription: "A page-specific social summary." } });
  content.menu = { title: "Published menu", categories: [
    { id: "coffee", name: "Coffee", items: [{ id: "shared", name: "Espresso", price: { amount: 80, currency: "ETB" }, featured: true }] },
    { id: "food", name: "Food", items: [{ id: "shared", name: "Toast", price: { amount: 100, currency: "ETB" }, featured: false }] },
  ] };
  const published = content as PublicWebsiteData;
  await withServer(serviceReturning({ state: "published", data: published }), productionRuntime.renderer, async (baseUrl) => {
    const about = await fetch(`${baseUrl}/site/route-cafe/about-us`);
    const aboutHtml = await about.text();
    assert.match(aboutHtml, /<title>About Route Cafe<\/title>/u);
    assert.match(aboutHtml, /name="description" content="A page-specific search summary\."/u);
    assert.match(aboutHtml, /property="og:title" content="Meet Route Cafe"/u);
    assert.match(aboutHtml, /name="twitter:description" content="A page-specific social summary\."/u);
    const menu = await fetch(`${baseUrl}/site/route-cafe/menu`);
    assert.equal(menu.status, 200);
    const menuHtml = await menu.text();
    assert.match(menuHtml, /Published menu/u);
    const key = encodeURIComponent(JSON.stringify(["food", "shared"]));
    const detail = await fetch(`${baseUrl}/site/route-cafe/menu/${key}`);
    assert.equal(detail.status, 200);
    const detailHtml = await detail.text();
    assert.match(detailHtml, /Toast/u);
    for (const [route, html] of [["menu", menuHtml], ["detail", detailHtml]] as const) {
      const stylesheet = html.match(/<link rel="stylesheet" crossorigin href="([^"]+\.css)">/)?.[1];
      const script = html.match(/<script type="module" crossorigin src="([^"]+\.js)"><\/script>/)?.[1];
      assert.ok(stylesheet, `${route} SSR should link its stylesheet`);
      assert.ok(script, `${route} SSR should link its client bundle`);
      assert.ok(stylesheet.startsWith("/"), `${route} stylesheet URL should be root-relative`);
      assert.ok(script.startsWith("/"), `${route} script URL should be root-relative`);
      assert.doesNotMatch(stylesheet, /^\/site\/route-cafe\/menu\//u);
      assert.doesNotMatch(script, /^\/site\/route-cafe\/menu\//u);
      assert.equal((await fetch(new URL(stylesheet, baseUrl))).status, 200, `${route} stylesheet should load on a direct route request`);
      assert.equal((await fetch(new URL(script, baseUrl))).status, 200, `${route} script should load on a direct route request`);
    }
    const missingKey = encodeURIComponent(JSON.stringify(["food", "removed"]));
    const missing = await fetch(`${baseUrl}/site/route-cafe/menu/${missingKey}`);
    assert.equal(missing.status, 404);
  });
});

test("Vite proxies public routes and development SSR renders /site/ccafe from published cafe data", async () => {
  const webDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../../../web");
  const loadedViteConfig = await loadConfigFromFile(
    { command: "serve", mode: "development" },
    resolve(webDirectory, "vite.config.ts"),
  );
  assert.ok(loadedViteConfig);
  const proxy = loadedViteConfig.config.server?.proxy as Record<string, { target?: string }>;
  assert.equal(proxy["/site"]?.target, "http://127.0.0.1:3001");
  assert.equal(proxy["/media"]?.target, "http://127.0.0.1:3001");

  const publishedCafe: PublicWebsiteData = {
    ...testWebsite,
    slug: "ccafe",
    businessName: "C Cafe",
    seo: { ...testWebsite.seo, title: "C Cafe | Habesha Sites", description: "Published C Cafe content." },
    hero: { ...testWebsite.hero, title: "C Cafe", description: "Published C Cafe content." },
  };
  let resolvedSlug = "";
  const app = createApp({
    publicWebsiteService: serviceReturning({ state: "published", data: publishedCafe }, (slug) => { resolvedSlug = slug; }),
    publicWebsiteRenderer: productionRuntime.renderer,
    clientAssetsDirectory: productionRuntime.clientAssetsDirectory,
  });
  try {
    await developmentRuntime.close?.();
    await withAppServer(app, async (apiUrl) => {
      const vite = await createViteServer({
        configFile: resolve(webDirectory, "vite.config.ts"),
        root: webDirectory,
        server: {
          host: "127.0.0.1",
          port: 0,
          hmr: false,
          proxy: {
            "/site": { target: apiUrl, changeOrigin: false },
            "/media": { target: apiUrl, changeOrigin: false },
          },
        },
      });
      try {
        await vite.listen();
        assert.ok(vite.httpServer);
        const address = vite.httpServer.address();
        assert.ok(address && typeof address === "object");
        const response = await fetch(`http://127.0.0.1:${address.port}/site/ccafe`);
        const html = await response.text();
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(resolvedSlug, "ccafe");
        assert.match(html, /C Cafe \| Habesha Sites/u);
        assert.match(html, /Published C Cafe content\./u);
        assert.match(html, /data-ssr="true"/u);
        assert.match(html, /data-website=/u);
        assert.doesNotMatch(html, /Website placeholder|rendered from its published content later/u);
      } finally {
        await vite.close();
      }
    });
  } finally {
    developmentRuntime = await createSsrRuntime("development");
  }
});

test("published content with an unsupported template version fails safely before rendering", async () => {
  let renderCount = 0;
  await withServer(
    serviceReturning({ state: "published", data: { ...testWebsite, templateVersion: "99" } }),
    { render() { renderCount += 1; return "must not render"; } },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/site/test-business`);
      assert.equal(response.status, 500);
      assert.equal(renderCount, 0);
      const body = await response.text();
      assert.doesNotMatch(body, /Test Business Cafe|Temporary Express/u);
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
      assert.match(html, /<style id="public-site-loader-critical">/u);
      assert.match(html, /id="public-site-loader" role="status"/u);
      assert.match(html, /data-public-site-loading="true"/u);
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

test("malformed encoded slugs receive a controlled 400 without resolving a website", async () => {
  let resolverCalled = false;
  await withServer(serviceReturning({ state: "not-found" }, () => { resolverCalled = true; }), productionRuntime.renderer, async (baseUrl) => {
    for (const path of ["%E0%A4%A", "%ZZ"]) {
      const response = await fetch(`${baseUrl}/site/${path}`);
      assert.equal(response.status, 400);
      assert.equal((await response.json() as { code: string }).code, "VALIDATION_FAILED");
    }
  });
  assert.equal(resolverCalled, false);
});

test("malformed nested paths are rejected after website status resolution", async () => {
  let resolveCount = 0;
  let renderCount = 0;
  const renderer = { render() { renderCount += 1; return "must not render"; } };
  await withServer(serviceReturning({ state: "published", data: testWebsite }, () => { resolveCount += 1; }), renderer, async (baseUrl) => {
    const malformed = await fetch(`${baseUrl}/site/test-business/products/%E0%A4%A`);
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json() as { code: string }).code, "VALIDATION_FAILED");
    const emptySegment = await fetch(`${baseUrl}/site/test-business/menu//espresso`);
    assert.equal(emptySegment.status, 400);
    assert.equal(renderCount, 0);
  });
  assert.equal(resolveCount, 2);
  await withServer(serviceReturning({ state: "suspended" }), renderer, async (baseUrl) => {
    const suspended = await fetch(`${baseUrl}/site/test-business/products/%ZZ`);
    assert.equal(suspended.status, 503);
    assert.match(await suspended.text(), /temporarily unavailable/u);
  });
  assert.equal(renderCount, 0);
});

test("valid percent-encoded nested paths are normalized and keep published menu access", async () => {
  let renderedUrl = "";
  const renderer = { render(url: string) { renderedUrl = url; return "valid menu route"; } };
  await withServer(serviceReturning({ state: "published", data: testWebsite }), renderer, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/site/test-business/menu/%63offee/espresso`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "valid menu route");
    assert.equal(renderedUrl, "/site/test-business/menu/coffee/espresso");
  });
});

test("SSR product metadata uses the selected published product and generated public URLs", async () => {
  const publicOrigin = process.env.PUBLIC_SITE_ORIGIN?.trim() || env.CORS_ORIGIN;
  const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "test-business", businessName: "Test Business Cafe", description: "Business-level description." })));
  const productId = "4eb21738-0de5-4982-93a0-76db3134f2a1";
  const imageId = "6a286ad1-71a6-41ec-b29c-18b264570bdd";
  content.seo.title = "Test Business Cafe | Habesha Sites";
  content.seo.description = "Business-level description.";
  content.seo.openGraphImageUrl = undefined;
  content.productCatalog.products = [{
    id: productId, slug: "wild-forest-coffee", name: "Wild Forest Coffee", shortDescription: "Whole beans from Sidama.", description: "Whole beans from the Sidama highlands.", price: "28.00", categoryId: null,
    images: [{ id: imageId, imageUrl: `/media/${imageId}`, alt: "Coffee beans in a bowl" }], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "published", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  }];
  const generatedDesignConfig = GeneratedTemplateDesignConfigSchema.parse({
    palette: { primary: "#1e3a2f", secondary: "#9a6b3b", background: "#faf9f6", surface: "#ffffff", text: "#1c1b18", mutedText: "#66665c", accent: "#b8834a", border: "#ded8ce" },
    typography: { preset: "editorial-serif", scale: "balanced", headingWeight: "medium" }, globalStyle: { mode: "light", tone: "editorial", density: "balanced", sectionSpacing: "comfortable", contentWidth: "standard" },
    header: { alignment: "left", surface: "solid", navigationStyle: "underline" }, hero: { layout: "split", imagePosition: "right", textAlignment: "left", overlay: "soft" },
    menu: { presentation: "editorial", columns: 2, priceAlignment: "trailing", imagePlacement: "top", categoryNavigation: "tabs" }, about: { layout: "split", imagePosition: "left", textAlignment: "left" },
    gallery: { presentation: "grid", columns: 3, imageShape: "landscape" }, contact: { layout: "split", alignment: "left", mapAction: "button" }, footer: { presentation: "minimal", divider: "solid" },
    cards: { style: "soft", radius: "rounded" }, responsive: { breakpoint: "standard", mobileNavigation: "drawer", mobileHeroOrder: "content-first", mobileMenuColumns: 1 },
  });
  const websiteData = { ...content, platformBrandingEnabled: true, generatedDesignConfig };

  await withServer(serviceReturning({ state: "published", data: websiteData }), productionRuntime.renderer, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/site/test-business/products/wild-forest-coffee`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /<title>Wild Forest Coffee \| Test Business Cafe<\/title>/u);
    assert.match(html, /name="description" content="Whole beans from the Sidama highlands\."/u);
    assert.match(html, /property="og:title" content="Wild Forest Coffee \| Test Business Cafe"/u);
    assert.match(html, /property="og:description" content="Whole beans from the Sidama highlands\."/u);
    assert.match(html, /property="og:image:alt" content="Coffee beans in a bowl"/u);
    assert.match(html, new RegExp(`property="og:image" content="${publicOrigin.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\/media\/${imageId}"`, "u"));
    assert.match(html, /name="twitter:title" content="Wild Forest Coffee \| Test Business Cafe"/u);
    const escapedOrigin = publicOrigin.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    assert.match(html, new RegExp(`rel="canonical" href="${escapedOrigin}\/site\/test-business\/products\/wild-forest-coffee"`, "u"));
    assert.match(html, new RegExp(`property="og:url" content="${escapedOrigin}\/site\/test-business\/products\/wild-forest-coffee"`, "u"));
    assert.match(html, /data-generated="true"/u);
    assert.doesNotMatch(html, /private draft wording/u);
  });
});

test("SSR menu item metadata uses published item content and its normalized canonical route", async () => {
  const publicOrigin = process.env.PUBLIC_SITE_ORIGIN?.trim() || env.CORS_ORIGIN;
  await withServer(serviceReturning({ state: "published", data: testWebsite }), productionRuntime.renderer, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/site/test-business/menu/coffee/espresso`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /<title>Espresso \| Test Business Cafe<\/title>/u);
    assert.match(html, /name="description" content="A short, rich coffee\."/u);
    assert.match(html, /property="og:title" content="Espresso \| Test Business Cafe"/u);
    const escapedOrigin = publicOrigin.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    assert.match(html, new RegExp(`rel="canonical" href="${escapedOrigin}\/site\/test-business\/menu\/coffee\/espresso"`, "u"));
  });
});

test("draft products never receive published item metadata or a successful public status", async () => {
  const content = upgradeCafeWebsiteContentV2(upgradeCafeWebsiteContent(createInitialCafeWebsiteContent({ slug: "test-business", businessName: "Test Business Cafe", description: "Business description." })));
  content.productCatalog.products = [{
    id: "4eb21738-0de5-4982-93a0-76db3134f2a1", slug: "private-draft", name: "Private Draft Product", shortDescription: "Private draft wording", description: "private draft wording", price: "28.00", categoryId: null,
    images: [{ id: "6a286ad1-71a6-41ec-b29c-18b264570bdd", imageUrl: "https://example.test/private-draft.jpg", alt: "Private image" }], colors: [], variants: [], specifications: [], availability: "available", featured: false, publicationStatus: "draft", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  }];
  await withServer(serviceReturning({ state: "published", data: content }), productionRuntime.renderer, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/site/test-business/products/private-draft`);
    const html = await response.text();
    assert.equal(response.status, 404);
    const head = html.match(/<head[\s\S]*?<\/head>/u)?.[0] ?? "";
    assert.doesNotMatch(head, /Private Draft Product|private draft wording|private-draft\.jpg/u);
  });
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
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(renderCount, 0);
        if (state === "unpublished") {
          assert.equal(response.headers.get("content-type")?.includes("application/json"), true);
          assert.match(await response.text(), /not publicly available/u);
        } else {
          const html = await response.text();
          assert.match(html, /Habesha Sites/u);
          assert.match(html, /name="robots" content="noindex"/u);
          assert.match(html, /name="viewport"/u);
          assert.match(html, /Website unavailable/u);
          assert.doesNotMatch(html, /suspend|expired|account|billing/i);
          assert.match(html, /temporarily unavailable|not available right now/u);
        }
      },
    );
  }
});

test("public database unavailability returns a generic 503 page without caching", async () => {
  await withServer(
    { async resolveBySlug() { throw new ApiError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable."); } },
    { render() { throw new Error("must not render"); } },
    async (baseUrl) => {
      const response = await fetch(`${baseUrl}/site/test-business`);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.match(await response.text(), /temporarily unavailable/u);
    },
  );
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

test("Amharic and curly punctuation reach the public HTML and its embedded data byte for byte", async () => {
  const amharic = "እንኳን ደህና መጡ";
  const story = `${amharic} — the café’s “first” cup · ጣፋጭ`;
  const website = PublicWebsiteDataSchema.parse({ ...testWebsite, businessName: amharic, description: story, hero: { title: amharic, description: story }, about: { title: "ታሪካችን", story }, seo: { ...testWebsite.seo, title: `${amharic} | ካፌ`, description: story } });
  await withServer(serviceReturning({ state: "published", data: website }), productionRuntime.renderer, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/site/test-business`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /charset=utf-8/iu, "the page says it is UTF-8");
    const html = new TextDecoder("utf-8", { fatal: true }).decode(await response.arrayBuffer());
    assert.match(html, /<meta charset="UTF-8">/iu);
    assert.ok(html.includes(`<title>${amharic} | ካፌ</title>`), "the title keeps the Amharic");
    assert.ok(html.includes(story), "the rendered page keeps every character");
    assert.ok(html.includes("ታሪካችን"));
    assert.doesNotMatch(html, /â€|Ã[\u0080-\u00ff]|\ufffd/u, "nothing was decoded as Windows-1252 on the way");
    // The data the browser hydrates from is the same text, so the page does not change after it loads.
    const embedded = html.match(/data-website="([^"]*)"/u)?.[1];
    assert.ok(embedded, "the page embeds its website data");
    assert.ok(embedded.replaceAll("&quot;", "\"").replaceAll("&amp;", "&").includes(story));
  });
});
