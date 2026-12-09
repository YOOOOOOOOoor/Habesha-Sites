import axios, { type AxiosError } from "axios";
import {
  ApiErrorResponseSchema,
  type ApiErrorResponse,
  type ApiValidationDetail,
} from "@habesha/contracts";

interface ApiErrorOptions {
  status?: number;
  code?: string;
  details?: ApiValidationDetail[];
  requestId?: string;
}

export class ApiError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly details?: ApiValidationDetail[];
  readonly requestId?: string;

  constructor(message: string, options: ApiErrorOptions = {}) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
  }
}

const csrfTokens: { admin?: string; customer?: string } = {};
let activeCsrfPrincipal: "admin" | "customer" = "admin";

/** Kept only in this module's memory; never persisted to browser storage. */
export function setApiCsrfToken(token: string | undefined, principal: "admin" | "customer" = "admin"): void {
  csrfTokens[principal] = token;
  if (token) activeCsrfPrincipal = principal;
  else if (activeCsrfPrincipal === principal) activeCsrfPrincipal = "admin";
}

export const apiClient = axios.create({
  baseURL: import.meta.env?.VITE_API_BASE_URL || "/api/v1",
  withCredentials: true,
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<unknown>) => {
    if (axios.isCancel(error)) {
      return Promise.reject(error);
    }

    const status = error.response?.status;
    const parsedBody = ApiErrorResponseSchema.safeParse(error.response?.data);
    const body: ApiErrorResponse | undefined = parsedBody.success ? parsedBody.data : undefined;
    const apiError = new ApiError(body?.message ?? (status === undefined
      ? "Unable to reach the server. Check your connection and try again."
      : status >= 500
        ? "The server could not complete the request."
        : "The request could not be completed."), {
      status,
      code: body?.code ?? (status === undefined ? "NETWORK_ERROR" : "HTTP_ERROR"),
      details: body?.details,
      requestId: body?.requestId,
    });

    return Promise.reject(apiError);
  },
);

apiClient.interceptors.request.use((config) => {
  const method = (config.method ?? "get").toUpperCase();
  const principal = config.url?.replace(/^\//u, "").startsWith("customer/") ? "customer" : activeCsrfPrincipal;
  const csrfToken = csrfTokens[principal];
  if (csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    config.headers.set("X-CSRF-Token", csrfToken);
  }
  return config;
});
