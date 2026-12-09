import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { ApiError } from "../errors/apiError.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function getRequestOrigin(request: Parameters<RequestHandler>[0]): string | undefined {
  const origin = request.get("origin");
  if (origin !== undefined) {
    try {
      const parsed = new URL(origin);
      return parsed.origin === origin ? parsed.origin : undefined;
    } catch {
      return undefined;
    }
  }

  const referer = request.get("referer");
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}

export const validateUnsafeRequestOrigin: RequestHandler = (request, _response, next) => {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    next();
    return;
  }
  if (getRequestOrigin(request) !== env.CORS_ORIGIN) {
    next(new ApiError(403, "ORIGIN_REJECTED", "The request origin is not allowed."));
    return;
  }
  next();
};

export function createRequireHttps(environment: "development" | "test" | "production" = env.NODE_ENV): RequestHandler {
  return (request, _response, next) => {
    if (environment === "production" && !request.secure) {
      next(new ApiError(400, "HTTPS_REQUIRED", "HTTPS is required for authentication."));
      return;
    }
    next();
  };
}

export const requireHttpsInProduction = createRequireHttps();
