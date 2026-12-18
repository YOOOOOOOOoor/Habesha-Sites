import type { RequestHandler } from "express";

/**
 * Express `trust proxy` value: a hop count, the listed proxy addresses, or nothing.
 * The two forms are alternatives; env validation rejects configuring both.
 */
export function trustProxySetting(cidrs: readonly string[], hops: number | undefined): number | string[] | false {
  if (hops !== undefined && cidrs.length > 0) throw new Error("Configure trusted proxies by CIDRs or by hop count, not both.");
  if (hops !== undefined) return hops;
  return cidrs.length > 0 ? [...cidrs] : false;
}

/**
 * Temporary diagnostics for finding a hosting provider's proxy address: logs how one request
 * reached the app, and what Express concluded from it. Enabled only by DEBUG_LOGIN_PROXY_HEADERS.
 * It logs network addresses only, never the request body.
 */
export function createProxyDebugLog(event: string, log: (line: string) => void = console.log): RequestHandler {
  return (request, _response, next) => {
    log(JSON.stringify({
      event,
      remoteAddress: request.socket.remoteAddress ?? null,
      xForwardedFor: request.get("x-forwarded-for") ?? null,
      xForwardedProto: request.get("x-forwarded-proto") ?? null,
      ip: request.ip ?? null,
      protocol: request.protocol,
      secure: request.secure,
    }));
    next();
  };
}
