import { z } from "zod";

export const ApiValidationDetailSchema = z.object({
  source: z.enum(["body", "params", "query"]),
  path: z.array(z.string()),
  code: z.string(),
  message: z.string(),
});

export const ApiErrorResponseSchema = z.object({
  success: z.literal(false),
  message: z.string(),
  code: z.string(),
  details: z.array(ApiValidationDetailSchema).optional(),
  requestId: z.string().optional(),
});

export const ApiSuccessResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
  data: z.unknown(),
});

export type ApiValidationDetail = z.infer<typeof ApiValidationDetailSchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
export type ApiSuccessResponse<TData = unknown> = Omit<z.infer<typeof ApiSuccessResponseSchema>, "data"> & {
  data: TData;
};

export function createApiSuccessResponseSchema<TData extends z.ZodType>(dataSchema: TData) {
  return z.object({
    success: z.literal(true),
    message: z.string().optional(),
    data: dataSchema,
  });
}

export function makeApiSuccessResponse<TData>(data: TData, message?: string): ApiSuccessResponse<TData> {
  return { success: true as const, ...(message ? { message } : {}), data };
}

export function makeApiErrorResponse(
  error: Omit<ApiErrorResponse, "success">,
): ApiErrorResponse {
  return { success: false, ...error };
}
