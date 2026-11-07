import { Router } from "express";
import { makeApiErrorResponse, parsePublicWebsiteData, PublicWebsiteSlugParamsSchema } from "@habesha/contracts";
import { validateRequest } from "../middleware/validateRequest.js";
import type { PublicWebsiteRenderer, PublicWebsiteService } from "./publicWebsiteService.js";

interface PublicWebsiteRouteOptions {
  service: PublicWebsiteService;
  renderer: PublicWebsiteRenderer;
}

// Provisional mapping for this integration; confirm the final public policy separately.
const PROPOSED_STATUS = {
  "not-found": 404,
  unpublished: 404,
  suspended: 503,
  expired: 503,
} as const;

function unavailablePage(reason: "suspended" | "expired"): string {
  const detail = reason === "expired" ? "This website's hosting period has ended." : "This website is temporarily unavailable.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Website unavailable</title></head><body><main><h1>Website unavailable</h1><p>${detail}</p></main></body></html>`;
}

export function createPublicWebsiteRouter({ service, renderer }: PublicWebsiteRouteOptions) {
  const router = Router();

  router.get("/:slug", validateRequest({ params: PublicWebsiteSlugParamsSchema }), async (request, response, next) => {
    const { slug } = response.locals.validated.params as { slug: string };
    try {
      const resolution = await service.resolveBySlug(slug);
      if (resolution.state !== "published") {
        const status = PROPOSED_STATUS[resolution.state];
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

      const websiteData = parsePublicWebsiteData(resolution.data, slug);
      const html = await renderer.render(request.originalUrl, websiteData);
      response.status(200).type("html").send(html);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
