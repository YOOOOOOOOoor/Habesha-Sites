import { Router } from "express";
import { makeApiErrorResponse, parsePublicWebsiteData, PersonalWebsiteContentV1Schema, PublicWebsiteSlugParamsSchema } from "@habesha/contracts";
import { parseMenuItemRouteKey } from "@habesha/contracts";
import { validateRequest } from "../middleware/validateRequest.js";
import type { PublicWebsiteRenderer, PublicWebsiteService } from "./publicWebsiteService.js";

interface PublicWebsiteRouteOptions {
  service: PublicWebsiteService;
  renderer: PublicWebsiteRenderer;
  listSitemapPaths?: () => Promise<string[]>;
  publicOrigin?: string;
}

const PUBLIC_STATUS = {
  "not-found": 404,
  unpublished: 404,
  suspended: 503,
  expired: 503,
} as const;

function unavailablePage(reason: "suspended" | "expired"): string {
  const detail = reason === "expired" ? "This website is not available right now." : "This website is temporarily unavailable.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#183b2e"><title>Website unavailable · Habesha Sites</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#f5f3ec;color:#202a24;font:16px/1.6 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:grid;place-items:center;padding:24px}.card{width:min(100%,560px);padding:clamp(28px,7vw,56px);border:1px solid #d9ded5;border-radius:24px;background:#fff;box-shadow:0 18px 60px #183b2e12}.brand{color:#315a46;font-size:.8rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase}h1{margin:22px 0 10px;font-size:clamp(2rem,7vw,3rem);line-height:1.1;letter-spacing:-.04em}p{margin:0;color:#526057}.rule{width:48px;height:3px;margin:24px 0;background:#b78047;border-radius:2px}</style></head><body><main class="card"><div class="brand">Habesha Sites</div><div class="rule" aria-hidden="true"></div><h1>Website unavailable</h1><p>${detail}</p></main></body></html>`;
}

function xmlEscape(value: string) { return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;"); }

function normalizePagePath(value: string): string {
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { /* Keep malformed saved values from matching a valid route. */ }
  const parts = decoded.split("/").filter(Boolean);
  return parts.length ? `/${parts.join("/")}` : "/";
}

export function createPublicWebsiteRouter({ service, renderer, listSitemapPaths, publicOrigin }: PublicWebsiteRouteOptions) {
  const router = Router();

  const renderPublishedWebsite = async (request: import("express").Request, response: import("express").Response, next: import("express").NextFunction) => {
    // Match without Express path parameters so malformed percent escapes remain
    // input errors instead of throwing while Express decodes a wildcard param.
    // Parse from the original URL after removing this router's mount point.
    // This keeps the first remaining segment as the website slug for both
    // mounted (/site) and directly mounted router configurations.
    const originalUrl = request.originalUrl;
    const mountPrefix = request.baseUrl;
    const rawUrl = mountPrefix && originalUrl.startsWith(mountPrefix)
      ? originalUrl.slice(mountPrefix.length) || "/"
      : originalUrl;
    const queryIndex = rawUrl.indexOf("?");
    const rawPath = queryIndex < 0 ? rawUrl : rawUrl.slice(0, queryIndex);
    const rawSegments = rawPath.split("/").slice(1);
    const rawSlug = rawSegments.shift() ?? "";
    let decodedSlug: string | undefined;
    try { decodedSlug = decodeURIComponent(rawSlug); } catch { decodedSlug = undefined; }
    const params = PublicWebsiteSlugParamsSchema.safeParse({ slug: decodedSlug });
    if (!params.success) {
      response.status(400).json(makeApiErrorResponse({
        code: "VALIDATION_FAILED",
        message: "Check the submitted fields.",
        details: params.error.issues.map((issue) => ({ source: "params" as const, path: issue.path.map(String), code: issue.code, message: issue.message })),
        requestId: response.locals.requestId,
      }));
      return;
    }
    const { slug } = params.data;
    const trailingSlash = rawSegments.at(-1) === "";
    if (trailingSlash) rawSegments.pop();
    const decodedSegments: string[] = [];
    let malformedPath = false;
    for (const segment of rawSegments) {
      try {
        const decoded = decodeURIComponent(segment);
        if (!decoded) malformedPath = true;
        decodedSegments.push(decoded);
      } catch {
        malformedPath = true;
      }
    }
    response.set("Cache-Control", "no-store");
    try {
      const resolution = await service.resolveBySlug(slug);
      if (resolution.state !== "published") {
        const status = PUBLIC_STATUS[resolution.state];
        if (resolution.state === "suspended" || resolution.state === "expired") {
          response.status(status).type("html").send(unavailablePage(resolution.state));
        } else {
          response.status(status).json(
            makeApiErrorResponse({
              code: resolution.state === "unpublished" ? "WEBSITE_UNPUBLISHED" : "WEBSITE_NOT_FOUND",
              message: "The website is not publicly available.",
              requestId: response.locals.requestId,
            }),
          );
        }
        return;
      }

      if (malformedPath) {
        response.status(400).json(makeApiErrorResponse({
          code: "VALIDATION_FAILED",
          message: "The public website path is malformed.",
          details: [{ source: "params", path: ["path"], code: "invalid_format", message: "Path segments must be valid encoded values." }],
          requestId: response.locals.requestId,
        }));
        return;
      }

      const websiteData = parsePublicWebsiteData(resolution.data, slug);
      const basePath = `/site/${slug}`;
      const relative = decodedSegments.length ? `/${decodedSegments.map(encodeURIComponent).join("/")}` : "/";
      const normalizedUrl = `${basePath}${relative === "/" ? "" : relative}${queryIndex < 0 ? "" : rawUrl.slice(queryIndex)}`;
      let status = 200;
      const personal = "content" in websiteData ? PersonalWebsiteContentV1Schema.safeParse(websiteData.content) : undefined;
      if (personal?.success) {
        const decodedRelative = decodedSegments.length ? `/${decodedSegments.join("/")}` : "/";
        // The Portfolio also serves a detail page for each project at /projects/<project id>.
        const portfolioProject = "catalogTemplateId" in websiteData && websiteData.catalogTemplateId === "personal-portfolio"
          && decodedSegments.length === 2 && decodedSegments[0] === "projects"
          && (personal.data.modules.portfolio?.projects ?? []).some((project) => project.id === decodedSegments[1]);
        status = decodedRelative === "/" || personal.data.pages.some((page) => normalizePagePath(page.path) === normalizePagePath(decodedRelative)) || portfolioProject ? 200 : 404;
      } else if ("content" in websiteData) {
        const shared = websiteData.content;
        if (relative === "/") status = 200;
        else if (shared.pages.some((page) => page.path.replace(/\/$/u, "") === relative.replace(/\/$/u, ""))) status = 200;
        else if (relative === "/menu" && shared.modules.menu) status = 200;
        else if (relative.startsWith("/menu/")) {
          const parts = relative.slice("/menu/".length).split("/").map((part) => { try { return decodeURIComponent(part); } catch { return ""; } });
          const category = shared.modules.menu?.categories.find((item) => item.id === parts[0]);
          status = parts.length === 2 && category?.items.some((item) => item.id === parts[1]) ? 200 : 404;
        } else status = 404;
      } else if (relative !== "/") {
        if (websiteData.templateVersion === "3") {
          if (relative === "/products") status = 200;
          else if (websiteData.catalogTemplateId === "ecommerce-brutalist" && ["/cart", "/checkout", "/order-confirmation"].includes(relative)) status = 200;
          else if (relative === "/menu") status = 200;
          else if (relative.startsWith("/menu/")) {
            const routeKey = relative.slice("/menu/".length);
            const pair = parseMenuItemRouteKey(routeKey);
            status = pair && websiteData.menu?.categories.some((category) => category.id === pair[0] && category.items.some((item) => item.id === pair[1])) ? 200 : 404;
          }
          else if (relative.startsWith("/products/")) {
            const productSlug = relative.slice("/products/".length);
            status = websiteData.productCatalog.products.some((product) => product.slug === productSlug && product.publicationStatus === "published") ? 200 : 404;
          } else {
            const pageSlug = relative.slice(1);
            status = websiteData.pages.some((page) => page.slug === pageSlug && page.publiclyAccessible) ? 200 : 404;
          }
        } else if (websiteData.templateId === "cafe" && relative === "/menu") status = 200;
        else if (websiteData.templateId === "cafe" && relative.startsWith("/menu/")) {
          const routeKey = relative.slice("/menu/".length);
          const pair = parseMenuItemRouteKey(routeKey);
          status = pair && websiteData.menu?.categories.some((category) => category.id === pair[0] && category.items.some((item) => item.id === pair[1])) ? 200 : 404;
        } else status = relative === "/products" && websiteData.templateId === "cafe" ? 200 : 404;
      }
      const html = await renderer.render(normalizedUrl, websiteData);
      response.status(status).type("html").send(html);
    } catch (error) {
      next(error);
    }
  };

  router.get(/^\/[^/]+(?:\/.*)?$/u, renderPublishedWebsite);

  return router;
}

export function createPublicDiscoveryRouter(listSitemapPaths: () => Promise<string[]>, publicOrigin: string) {
  const router = Router();
  router.get("/robots.txt", (_request, response) => response.type("text/plain").set("Cache-Control", "public, max-age=3600").send(`User-agent: *\nAllow: /site/\nDisallow: /admin\nDisallow: /customer\nDisallow: /api/\nDisallow: /auth\nDisallow: /login\nSitemap: ${new URL("/sitemap.xml", publicOrigin).toString()}\n`));
  router.get("/sitemap.xml", async (_request, response, next) => {
    try {
      const paths = await listSitemapPaths();
      const urls = paths.map((path) => `<url><loc>${xmlEscape(new URL(path, publicOrigin).toString())}</loc></url>`).join("");
      response.type("application/xml").set("Cache-Control", "public, max-age=300, stale-while-revalidate=60").send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
    } catch (error) { next(error); }
  });
  return router;
}
