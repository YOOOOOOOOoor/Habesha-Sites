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

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api/v1",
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
