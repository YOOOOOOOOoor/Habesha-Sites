import type { Response } from "express";
import { env } from "../config/env.js";
import { isSessionSecret } from "./sessionService.js";

export const SESSION_COOKIE_NAME = env.NODE_ENV === "production"
  ? "__Host-habesha_session"
  : "habesha_session";

export interface SessionCookieSettings {
  name: string;
  secure: boolean;
  sameSite: "lax" | "none";
}

export function sessionCookieSettings(): SessionCookieSettings {
  return {
    name: SESSION_COOKIE_NAME,
    secure: env.NODE_ENV === "production",
    sameSite: env.AUTH_COOKIE_SAME_SITE,
  };
}

export function readSessionCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;
  const matches = cookieHeader.split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (matches.length !== 1) return undefined;
  const value = matches[0].slice(SESSION_COOKIE_NAME.length + 1);
  return isSessionSecret(value) ? value : undefined;
}

export function serializeSessionCookie(secret: string, expiresAt: Date, settings = sessionCookieSettings(), now = new Date()): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return [
    `${settings.name}=${secret}`,
    "Path=/",
    "HttpOnly",
    `SameSite=${settings.sameSite === "none" ? "None" : "Lax"}`,
    `Max-Age=${maxAge}`,
    `Expires=${expiresAt.toUTCString()}`,
    ...(settings.secure ? ["Secure"] : []),
  ].join("; ");
}

export function setSessionCookie(response: Response, secret: string, expiresAt: Date): void {
  response.append("Set-Cookie", serializeSessionCookie(secret, expiresAt));
}

export function clearSessionCookie(response: Response, settings = sessionCookieSettings()): void {
  const past = new Date(0);
  response.append("Set-Cookie", [
    `${settings.name}=`,
    "Path=/",
    "HttpOnly",
    `SameSite=${settings.sameSite === "none" ? "None" : "Lax"}`,
    "Max-Age=0",
    `Expires=${past.toUTCString()}`,
    ...(settings.secure ? ["Secure"] : []),
  ].join("; "));
}
