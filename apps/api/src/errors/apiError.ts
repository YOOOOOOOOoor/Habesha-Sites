import type { ApiValidationDetail } from "@habesha/contracts";

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: ApiValidationDetail[];

  constructor(
    statusCode: number,
    code: string,
    message: string,
    options?: { cause?: unknown; details?: ApiValidationDetail[] },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = options?.details;
  }
}
