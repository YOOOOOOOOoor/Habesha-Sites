import type { Request, RequestHandler } from "express";
import { getApiDatabasePool, type ManagedDatabasePool } from "../database/pool.js";
import { ApiError } from "../errors/apiError.js";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "./sessionCookie.js";
import { isValidSessionCsrfToken, resolveUserSession, type UserSession } from "./sessionService.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  platformRole: "admin" | "staff" | "client";
  createdAt?: string;
}

declare global {
  namespace Express {
    interface Request {
      authenticatedUser?: AuthenticatedUser;
    }
  }
}

declare module "express-serve-static-core" {
  interface Locals {
  adminSession?: UserSession;
  }
}

function unauthorized(): ApiError {
  return new ApiError(401, "UNAUTHENTICATED", "Authentication is required.");
}

export function requireAuthenticatedUser(
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): RequestHandler {
  return async (request, response, next) => {
    const secret = readSessionCookie(request.headers.cookie);
    if (!secret) {
      if (request.headers.cookie?.split(";").some((part) => part.trim().startsWith("habesha_session=")
        || part.trim().startsWith("__Host-habesha_session="))) {
        clearSessionCookie(response);
      }
      next(unauthorized());
      return;
    }
    try {
      const session = await resolveUserSession(secret, getPool);
      if (!session) {
        clearSessionCookie(response);
        next(unauthorized());
        return;
      }
      request.authenticatedUser = session.user;
      response.locals.adminSession = session;
      setSessionCookie(response, secret, session.expiresAt);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export const requirePlatformAdmin: RequestHandler = (request, _response, next) => {
  if (!request.authenticatedUser) {
    next(unauthorized());
    return;
  }
  if (request.authenticatedUser.platformRole !== "admin") {
    next(new ApiError(403, "FORBIDDEN", "You are not allowed to perform this action."));
    return;
  }
  next();
};

export function requireAuthenticatedAdmin(
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): RequestHandler {
  const resolveUser = requireAuthenticatedUser(getPool);
  return (request, response, next) => resolveUser(request, response, (authError?: unknown) => {
    if (authError) {
      next(authError);
      return;
    }
    requirePlatformAdmin(request, response, next);
  });
}

export const requireSessionCsrf: RequestHandler = (request: Request, response, next) => {
  const session = response.locals.adminSession;
  if (!session || !isValidSessionCsrfToken(session, request.get("x-csrf-token"))) {
    next(new ApiError(403, "CSRF_REJECTED", "The request could not be verified."));
    return;
  }
  next();
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ROUTES_WITH_EXPLICIT_CSRF_HANDLING = new Set([
  "/auth/login", "/auth/logout", "/customer/login", "/customer/register", "/customer/logout",
  "/customer/password-reset/request", "/customer/password-reset/confirm",
]);

/** Default deny for future cookie-authenticated API mutations unless their route has an explicit policy. */
export function protectUnsafeApiRequests(
  getPool: () => Pick<ManagedDatabasePool, "connect"> = getApiDatabasePool,
): RequestHandler {
  const requireAdmin = requireAuthenticatedAdmin(getPool);
  return (request, response, next) => {
    if (SAFE_METHODS.has(request.method.toUpperCase())
      || ROUTES_WITH_EXPLICIT_CSRF_HANDLING.has(request.path)) {
      next();
      return;
    }
    requireAdmin(request, response, (authError?: unknown) => {
      if (authError) {
        next(authError);
        return;
      }
      requireSessionCsrf(request, response, next);
    });
  };
}
