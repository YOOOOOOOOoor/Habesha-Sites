import {
  WebsiteCollectionSchema,
  WebsiteDetailSchema,
  WebsiteRecordSchema,
  type CreateWebsiteInput,
  type UpdateWebsiteSettingsInput,
  type WebsiteCollection,
  type WebsiteDetail,
  type WebsiteRecord,
  WebsiteEditorDataSchema,
  WebsiteMediaCollectionSchema,
  WebsiteMediaAssetSchema,
  type WebsiteEditorData,
  type WebsiteMediaAsset,
  type UpdateWebsiteEditorInput,
  WebsitePublicationSchema,
  type WebsitePublication,
  WebsiteProductEditorDataSchema,
  ProductSchema,
  ProductInputSchema,
  ProductCategorySchema,
  ProductCategoryInputSchema,
  WebsiteEditorAccessSchema,
  type Product,
  type ProductInput,
  type ProductCategory,
  type ProductCategoryInput,
  type WebsiteEditorAccess,
} from "@habesha/contracts";
import { apiClient, ApiError } from "@/lib/apiClient";
import { z } from "zod";

function responseData<T>(value: unknown): T {
  const response = value as { data?: unknown };
  return response.data as T;
}

export async function fetchWebsites(params: {
  search?: string;
  status?: "all" | "active" | "suspended" | "expired";
  page?: number;
  pageSize?: number;
}): Promise<WebsiteCollection> {
  const response = await apiClient.get("/websites", { params });
  return WebsiteCollectionSchema.parse(responseData(response.data));
}

export async function fetchWebsite(websiteId: string): Promise<WebsiteDetail> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}`);
  return WebsiteDetailSchema.parse(responseData(response.data));
}

export async function createWebsite(input: CreateWebsiteInput): Promise<WebsiteDetail> {
  let response;
  try { response = await apiClient.post("/websites", input); }
  catch (error) {
    if (error instanceof ApiError && error.status === undefined) throw new WebsiteCreationResponseError();
    throw error;
  }
  const raw = responseData(response.data);
  const parsed = WebsiteDetailSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const id = raw && typeof raw === "object" ? (raw as { id?: unknown }).id : undefined;
  if (typeof id === "string" && z.uuid().safeParse(id).success) {
    try { return await fetchWebsite(id); }
    catch { /* The POST may have committed even though its response could not be recovered. */ }
  }
  throw new WebsiteCreationResponseError();
}

export class WebsiteCreationResponseError extends Error {
  constructor() {
    super("The website may have been created, but its response could not be verified. Check your website list before trying again.");
    this.name = "WebsiteCreationResponseError";
  }
}

export async function updateWebsiteSettings(websiteId: string, input: UpdateWebsiteSettingsInput): Promise<WebsiteDetail> {
  const response = await apiClient.patch(`/websites/${encodeURIComponent(websiteId)}/settings`, input);
  return WebsiteDetailSchema.parse(responseData(response.data));
}

export async function updateWebsiteStatus(websiteId: string, status: "active" | "suspended", reason?: string): Promise<WebsiteRecord> {
  const response = await apiClient.patch(`/websites/${encodeURIComponent(websiteId)}/status`, { status, ...(reason ? { reason } : {}) });
  return WebsiteRecordSchema.parse(responseData(response.data));
}

export async function fetchWebsiteEditorData(websiteId: string, signal?: AbortSignal): Promise<WebsiteEditorData> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/content`, { signal });
  return WebsiteEditorDataSchema.parse(responseData(response.data));
}

export async function fetchWebsiteEditorAccess(websiteId: string, signal?: AbortSignal): Promise<WebsiteEditorAccess> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/access`, { signal });
  return WebsiteEditorAccessSchema.parse(responseData(response.data));
}

export async function updateWebsiteEditorContent(websiteId: string, input: UpdateWebsiteEditorInput): Promise<WebsiteEditorData> {
  const response = await apiClient.put(`/websites/${encodeURIComponent(websiteId)}/content`, input);
  return WebsiteEditorDataSchema.parse(responseData(response.data));
}

export async function fetchWebsitePublication(websiteId: string, signal?: AbortSignal): Promise<WebsitePublication> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/publication`, { signal });
  return WebsitePublicationSchema.parse(responseData(response.data));
}

export async function publishWebsite(websiteId: string, expectedRevision: number): Promise<WebsitePublication | { approvalRequired: true; requestId: string; status: "pending" }> {
  const response = await apiClient.post(`/websites/${encodeURIComponent(websiteId)}/publish`, { expectedRevision });
  const data = responseData(response.data);
  const queued = z.object({ approvalRequired: z.literal(true), requestId: z.uuid(), status: z.literal("pending") }).safeParse(data);
  return queued.success ? queued.data : WebsitePublicationSchema.parse(data);
}

export async function fetchWebsiteMedia(websiteId: string, signal?: AbortSignal): Promise<WebsiteMediaAsset[]> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/media`, { signal });
  return WebsiteMediaCollectionSchema.parse(responseData(response.data));
}

export async function uploadWebsiteMedia(websiteId: string, file: File): Promise<WebsiteMediaAsset> {
  const response = await apiClient.post(`/websites/${encodeURIComponent(websiteId)}/media`, file, {
    headers: { "Content-Type": file.type || "application/octet-stream", "X-Original-Filename": file.name },
    transformRequest: [(data) => data],
  });
  return WebsiteMediaAssetSchema.parse(responseData(response.data));
}

export async function deleteWebsiteMedia(websiteId: string, assetId: string): Promise<void> {
  await apiClient.delete(`/websites/${encodeURIComponent(websiteId)}/media/${encodeURIComponent(assetId)}`);
}

export async function fetchWebsiteProducts(websiteId: string, signal?: AbortSignal): Promise<{ products: Product[]; categories: ProductCategory[] }> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/products`, { signal });
  return WebsiteProductEditorDataSchema.parse(responseData(response.data));
}
export async function createWebsiteProduct(websiteId: string, product: ProductInput, expectedRevision: number) {
  const response = await apiClient.post(`/websites/${encodeURIComponent(websiteId)}/products`, { product: ProductInputSchema.parse(product), expectedRevision });
  return responseData(response.data) as { product: Product; revision: number };
}
export async function updateWebsiteProduct(websiteId: string, productId: string, product: ProductInput, expectedRevision: number) {
  const response = await apiClient.put(`/websites/${encodeURIComponent(websiteId)}/products/${encodeURIComponent(productId)}`, { product: ProductInputSchema.parse(product), expectedRevision });
  return responseData(response.data) as { product: Product; revision: number };
}
export async function deleteWebsiteProduct(websiteId: string, productId: string, expectedRevision: number): Promise<number> {
  const response = await apiClient.delete(`/websites/${encodeURIComponent(websiteId)}/products/${encodeURIComponent(productId)}`, { data: { expectedRevision } });
  return (responseData(response.data) as { revision: number }).revision;
}
export async function createWebsiteProductCategory(websiteId: string, category: ProductCategoryInput, expectedRevision: number) {
  const response = await apiClient.post(`/websites/${encodeURIComponent(websiteId)}/product-categories`, { category: ProductCategoryInputSchema.parse(category), expectedRevision });
  return responseData(response.data) as { category: ProductCategory; revision: number };
}
export async function deleteWebsiteProductCategory(websiteId: string, categoryId: string, expectedRevision: number): Promise<number> {
  const response = await apiClient.delete(`/websites/${encodeURIComponent(websiteId)}/product-categories/${encodeURIComponent(categoryId)}`, { data: { expectedRevision } });
  return (responseData(response.data) as { revision: number }).revision;
}
