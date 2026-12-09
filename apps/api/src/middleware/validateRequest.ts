import type { RequestHandler } from "express";
import { makeApiErrorResponse } from "@habesha/contracts";

type ValidationSource = "body" | "params" | "query";

interface ZodIssueLike {
  path: PropertyKey[];
  code: string;
  message: string;
}

interface SafeParseResult {
  success: boolean;
  data?: unknown;
  error?: { issues: ZodIssueLike[] };
}

interface RequestSchema {
  safeParseAsync(value: unknown): Promise<SafeParseResult>;
}

type RequestSchemas = Partial<Record<ValidationSource, RequestSchema>>;

export const validateRequest = (schemas: RequestSchemas): RequestHandler => async (request, response, next) => {
  const sources: Record<ValidationSource, unknown> = {
    body: request.body,
    params: request.params,
    query: request.query,
  };
  const validated: Partial<Record<ValidationSource, unknown>> = {};
  const details: Array<{
    source: ValidationSource;
    path: string[];
    code: string;
    message: string;
  }> = [];

  for (const source of ["body", "params", "query"] as const) {
    const schema = schemas[source];
    if (!schema) continue;

    const result = await schema.safeParseAsync(sources[source]);
    if (result.success) {
      validated[source] = result.data;
    } else {
      for (const issue of result.error?.issues ?? []) {
        details.push({
          source,
          path: issue.path.map(String),
          code: issue.code,
          message: issue.message,
        });
      }
    }
  }

  if (details.length > 0) {
    console.warn(JSON.stringify({ requestId: response.locals.requestId, operation: "request_validation", method: request.method, route: request.originalUrl, details }));
    response.status(400).json(
      makeApiErrorResponse({
        code: "VALIDATION_FAILED",
        message: "Check the submitted fields.",
        details,
        requestId: response.locals.requestId,
      }),
    );
    return;
  }

  response.locals.validated = validated;
  next();
};
