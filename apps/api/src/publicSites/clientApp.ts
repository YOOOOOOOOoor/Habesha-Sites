import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import express, { Router } from "express";

/**
 * Paths owned by other handlers. The client application fallback never answers
 * these, so API errors, public websites, media and hashed assets keep their own
 * status codes and content types.
 */
const RESERVED_PREFIXES = ["/api", "/site", "/media", "/assets"] as const;

function isReservedPath(path: string): boolean {
  return RESERVED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * Serves the built admin/customer single-page application in production:
 * root files copied from apps/web/public (for example /theme-init.js) and
 * index.html for browser navigations to client-side routes.
 */
export async function createClientAppRouter(clientRootDirectory: string) {
  const indexHtml = await readFile(resolve(clientRootDirectory, "index.html"), "utf8");
  const router = Router();
  const staticFiles = express.static(clientRootDirectory, {
    index: false,
    dotfiles: "deny",
    fallthrough: true,
    setHeaders: (response) => response.set("Cache-Control", "no-cache"),
  });

  router.use((request, response, next) => {
    if (isReservedPath(request.path)) {
      next();
      return;
    }
    staticFiles(request, response, next);
  });

  router.use((request, response, next) => {
    if ((request.method !== "GET" && request.method !== "HEAD") || isReservedPath(request.path)) {
      next();
      return;
    }
    if (!request.accepts("html")) {
      next();
      return;
    }
    // An earlier handler may mark the page as not found (the app then renders its not-found page).
    const status = response.locals.clientAppStatus === 404 ? 404 : 200;
    response.status(status).type("html").set("Cache-Control", "no-cache").send(indexHtml);
  });

  return router;
}
