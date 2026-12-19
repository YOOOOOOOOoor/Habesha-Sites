import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { RequestHandler } from "express";
import { env } from "./config/env.js";
import { attachRequestId, errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { createProxyDebugLog, trustProxySetting } from "./middleware/proxyTrust.js";
import { createV1Router } from "./routes/v1/index.js";
import type { DatabasePoolProvider } from "./routes/v1/health.routes.js";
import { createPublicDiscoveryRouter, createPublicWebsiteRouter } from "./publicSites/publicWebsite.routes.js";
import type { PublicWebsiteRenderer, PublicWebsiteService } from "./publicSites/publicWebsiteService.js";
import { createDatabasePublicWebsiteService, listPublishedWebsitePaths } from "./publicSites/databasePublicWebsiteService.js";
import type { LoginAttemptLimiter } from "./auth/loginRateLimiter.js";
import type { MediaStorage } from "./media/mediaStorage.js";
import { createConfiguredMediaStorage } from "./media/configuredMediaStorage.js";
import { readPublishedWebsiteMedia } from "./media/mediaService.js";
import { requestedWidth, sendImage } from "./media/publicImages.js";
import { readTemplateDefaultMedia } from "./settings/templateDefaults.js";
import { readHomepageExampleMedia } from "./routes/v1/homepage.routes.js";
import { serveHomepageMedia } from "./routes/v1/homepageEditor.js";
import { getApiDatabasePool } from "./database/pool.js";
import { ApiError } from "./errors/apiError.js";
import { z } from "zod";
import type { CustomerPasswordRecoveryMailer } from "./auth/passwordRecoveryMailer.js";
import type { GeneratedTemplateService } from "./generatedTemplates/generatedTemplateService.js";
import type { GoogleSignInOptions } from "./routes/v1/googleAuth.routes.js";
import type { ManagedDatabasePool } from "./database/pool.js";
import { readSessionCookie } from "./auth/sessionCookie.js";
import { resolveUserSession } from "./auth/sessionService.js";

interface CreateAppOptions {
  publicWebsiteService?: PublicWebsiteService;
  publicWebsiteRenderer?: PublicWebsiteRenderer;
  clientAssetsDirectory?: string;
  /** Production admin/customer SPA handler; mounted after every server-owned route. */
  clientAppRouter?: RequestHandler;
  devMiddleware?: RequestHandler;
  databasePoolProvider?: DatabasePoolProvider;
  loginAttemptLimiter?: LoginAttemptLimiter;
  /** Trusted proxy addresses; with trustedProxyHops, replaces the TRUSTED_PROXY_* environment. */
  trustedProxyCidrs?: string[];
  /** Trusted proxy hop count; with trustedProxyCidrs, replaces the TRUSTED_PROXY_* environment. */
  trustedProxyHops?: number;
  /** Logs proxy addressing for admin login requests; defaults to DEBUG_LOGIN_PROXY_HEADERS. */
  debugLoginProxyHeaders?: boolean;
  mediaStorage?: MediaStorage;
  templateMediaStorage?: MediaStorage;
  customerRecoveryMailer?: CustomerPasswordRecoveryMailer;
  generatedTemplateService?: GeneratedTemplateService;
  /** Customer Google sign-in; defaults to GOOGLE_OAUTH_* from the environment. */
  googleSignIn?: GoogleSignInOptions;
}

/** Old customer sign-in URLs (still in emails already sent) and their new paths. */
const MOVED_CUSTOMER_AUTH_PATHS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/customer\/login\/?$/u, "/login"],
  [/^\/customer\/register\/?$/u, "/register"],
];

/** Pages under /admin answer 404 (the app's not-found page) unless an administrator is signed in, so the admin area is not advertised. */
function hideAdminAreaFromVisitors(getPool: () => Pick<ManagedDatabasePool, "connect">): RequestHandler {
  return async (request, response, next) => {
    if ((request.method !== "GET" && request.method !== "HEAD") || !/^\/admin(\/|$)/u.test(request.path)) { next(); return; }
    // The old admin sign-in path is gone: it is not found for everyone.
    if (/^\/admin\/login\/?$/u.test(request.path)) { response.locals.clientAppStatus = 404; next(); return; }
    try {
      const secret = readSessionCookie(request.headers.cookie);
      const session = secret ? await resolveUserSession(secret, getPool) : undefined;
      if (session?.user.platformRole !== "admin") response.locals.clientAppStatus = 404;
    } catch {
      response.locals.clientAppStatus = 404;
    }
    next();
  };
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();

  app.disable("x-powered-by");
  const proxyOptionsGiven = options.trustedProxyCidrs !== undefined || options.trustedProxyHops !== undefined;
  app.set("trust proxy", proxyOptionsGiven
    ? trustProxySetting(options.trustedProxyCidrs ?? [], options.trustedProxyHops)
    : trustProxySetting(env.TRUSTED_PROXY_CIDRS, env.TRUSTED_PROXY_HOPS));
  app.use(attachRequestId);
  if (options.debugLoginProxyHeaders ?? env.DEBUG_LOGIN_PROXY_HEADERS) {
    // Temporary: shows the hosting proxy's real address. Runs before the HTTPS check so failures are logged too.
    app.post("/api/v1/auth/login", createProxyDebugLog("auth_login_proxy_debug"));
  }
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "connect-src": ["'self'", "https://tiles.openfreemap.org", ...(env.NODE_ENV === "development" ? ["ws:"] : [])],
          // res.cloudinary.com: /media/<id> redirects Cloudinary-hosted website images there.
          "img-src": ["'self'", "data:", "blob:", "https://tiles.openfreemap.org", "https://res.cloudinary.com"],
          "worker-src": ["'self'", "blob:"],
          "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
          "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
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
  const mediaStorage = options.mediaStorage ?? createConfiguredMediaStorage("media");
  const templateMediaStorage = options.templateMediaStorage ?? createConfiguredMediaStorage("template-defaults");
  app.use("/api/v1", createV1Router(options.databasePoolProvider, options.loginAttemptLimiter, mediaStorage, options.customerRecoveryMailer, templateMediaStorage, options.generatedTemplateService, options.googleSignIn));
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
  app.get("/media/:assetId", async (request, response, next) => {
    const id = z.uuid().safeParse(request.params.assetId);
    if (!id.success) {
      next(new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found."));
      return;
    }
    try {
      const image = await readPublishedWebsiteMedia(id.data, mediaStorage, () => (options.databasePoolProvider ?? getApiDatabasePool)());
      sendImage(response, mediaStorage, image, { cacheControl: "no-store", width: requestedWidth(request.query.w) });
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 404 && error.code === "MEDIA_NOT_FOUND") {
        try {
          const image = await readTemplateDefaultMedia(id.data, templateMediaStorage, () => (options.databasePoolProvider ?? getApiDatabasePool)());
          sendImage(response, templateMediaStorage, image, { cacheControl: "no-store", width: requestedWidth(request.query.w) });
        } catch (templateMediaError) {
          if (templateMediaError instanceof ApiError && templateMediaError.statusCode === 404) {
            try { const image=await readHomepageExampleMedia(id.data,templateMediaStorage,()=> (options.databasePoolProvider ?? getApiDatabasePool)());response.type(image.mediaType).set("Cache-Control","public, max-age=60, must-revalidate").set("X-Content-Type-Options","nosniff").set("Content-Disposition","inline").send(image.bytes); }
            catch(homepageMediaError){
              if(!(homepageMediaError instanceof ApiError&&homepageMediaError.statusCode===404)){next(homepageMediaError);return;}
              // Images uploaded in the Home page editor.
              serveHomepageMedia(id.data,request,response,templateMediaStorage,()=> (options.databasePoolProvider ?? getApiDatabasePool)())
                .then((served)=>{if(!served)next(homepageMediaError);}).catch(next);
            }
          } else next(templateMediaError);
        }
        return;
      }
      next(error);
    }
  });
  // The old templates gallery is now the homepage's Templates section. Redirect before the dev server and
  // client app fallback so the retired page never renders; any query string is kept.
  app.get(/^\/templates\/?$/u, (request, response) => {
    const queryStart = request.originalUrl.indexOf("?");
    response.redirect(301, `/${queryStart === -1 ? "" : request.originalUrl.slice(queryStart)}#templates`);
  });
  // Customer sign-in moved to /login and /register; links in emails already sent keep working, query string included.
  for (const [oldPath, newPath] of MOVED_CUSTOMER_AUTH_PATHS) {
    app.get(oldPath, (request, response) => {
      const queryStart = request.originalUrl.indexOf("?");
      response.redirect(301, `${newPath}${queryStart === -1 ? "" : request.originalUrl.slice(queryStart)}`);
    });
  }
  app.use(hideAdminAreaFromVisitors(() => (options.databasePoolProvider ?? getApiDatabasePool)()));
  if (options.devMiddleware) app.use(options.devMiddleware);
  app.use(
    "/site",
    createPublicWebsiteRouter({
      service: options.publicWebsiteService ?? createDatabasePublicWebsiteService(options.databasePoolProvider ?? getApiDatabasePool),
      renderer:
        options.publicWebsiteRenderer ?? {
          render() {
            throw new Error("The public SSR renderer has not been initialized.");
          },
        },
    }),
  );
  app.use(createPublicDiscoveryRouter(() => listPublishedWebsitePaths(options.databasePoolProvider ?? getApiDatabasePool), env.CORS_ORIGIN));
  if (options.clientAppRouter) app.use(options.clientAppRouter);
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
