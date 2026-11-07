import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { RequestHandler } from "express";
import { env } from "./config/env.js";
import { attachRequestId, errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { createV1Router } from "./routes/v1/index.js";
import type { DatabasePoolProvider } from "./routes/v1/health.routes.js";
import { createPublicWebsiteRouter } from "./publicSites/publicWebsite.routes.js";
import { unavailablePublicWebsiteService } from "./publicSites/publicWebsiteService.js";
import type { PublicWebsiteRenderer, PublicWebsiteService } from "./publicSites/publicWebsiteService.js";

interface CreateAppOptions {
  publicWebsiteService?: PublicWebsiteService;
  publicWebsiteRenderer?: PublicWebsiteRenderer;
  clientAssetsDirectory?: string;
  devMiddleware?: RequestHandler;
  databasePoolProvider?: DatabasePoolProvider;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();

  app.disable("x-powered-by");
  app.use(attachRequestId);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "connect-src": ["'self'", ...(env.NODE_ENV === "development" ? ["ws:"] : [])],
        },
      },
    }),
  );
  app.use(
    cors({
      origin: (requestOrigin, callback) =>
        callback(null, requestOrigin === env.CORS_ORIGIN ? env.CORS_ORIGIN : false),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/v1", createV1Router(options.databasePoolProvider));
  if (options.clientAssetsDirectory) {
    app.use(
      "/assets",
      express.static(options.clientAssetsDirectory, {
        immutable: true,
        maxAge: "1y",
        dotfiles: "deny",
        fallthrough: true,
      }),
    );
  }
  if (options.devMiddleware) app.use(options.devMiddleware);
  app.use(
    "/site",
    createPublicWebsiteRouter({
      service: options.publicWebsiteService ?? unavailablePublicWebsiteService,
      renderer:
        options.publicWebsiteRenderer ?? {
          render() {
            throw new Error("The public SSR renderer has not been initialized.");
          },
        },
    }),
  );
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
