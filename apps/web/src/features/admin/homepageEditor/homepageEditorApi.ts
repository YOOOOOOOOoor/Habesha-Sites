import { z } from "zod";
import {
  AdminHomepageDraftStateSchema,
  AdminHomepageMediaSchema,
  type AdminHomepageDraftState,
  type AdminHomepageMedia,
  type HomepageContent,
} from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

const BASE = "/admin/homepage";

export async function fetchHomepageDraft(signal?: AbortSignal): Promise<AdminHomepageDraftState> {
  const response = await apiClient.get(`${BASE}/draft`, { signal });
  return AdminHomepageDraftStateSchema.parse(apiSuccessDataOf(response.data));
}
export async function saveHomepageDraft(content: HomepageContent, revision: number): Promise<AdminHomepageDraftState> {
  const response = await apiClient.put(`${BASE}/draft`, { content, revision });
  return AdminHomepageDraftStateSchema.parse(apiSuccessDataOf(response.data));
}
export async function publishHomepageDraft(revision: number): Promise<AdminHomepageDraftState> {
  const response = await apiClient.post(`${BASE}/publish`, { revision });
  return AdminHomepageDraftStateSchema.parse(apiSuccessDataOf(response.data));
}
export async function discardHomepageDraft(revision: number): Promise<AdminHomepageDraftState> {
  const response = await apiClient.post(`${BASE}/draft/discard`, { revision });
  return AdminHomepageDraftStateSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchHomepageMedia(signal?: AbortSignal): Promise<AdminHomepageMedia[]> {
  const response = await apiClient.get(`${BASE}/media`, { signal });
  return z.array(AdminHomepageMediaSchema).parse(apiSuccessDataOf(response.data));
}
export async function deleteHomepageMedia(id: string): Promise<void> {
  await apiClient.delete(`${BASE}/media/${encodeURIComponent(id)}`);
}
export async function uploadHomepageMedia(file: File): Promise<AdminHomepageMedia> {
  const prepared = await prepareHomepageUpload(file);
  const response = await apiClient.post(`${BASE}/media`, prepared.blob, {
    headers: { "Content-Type": prepared.blob.type, "X-Original-Filename": encodeURIComponent(prepared.name) },
  });
  return AdminHomepageMediaSchema.parse(apiSuccessDataOf(response.data));
}

/* ---------- Preparing an upload in the browser ---------- */

export const HOMEPAGE_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** The largest file the editor accepts before preparing it; the server's own limit is 5 MB. */
export const HOMEPAGE_UPLOAD_MAX_INPUT_BYTES = 20 * 1024 * 1024;
const SERVER_MAX_BYTES = 5 * 1024 * 1024;
/** Homepage images never need more than this; larger ones are scaled down. */
export const HOMEPAGE_UPLOAD_MAX_SIDE = 2400;

/** What the browser does with a file before upload: keep it, or redraw it as JPEG or PNG. */
export function uploadPlan(file: { type: string; size: number }, size: { width: number; height: number }) {
  const longest = Math.max(size.width, size.height);
  const scale = longest > HOMEPAGE_UPLOAD_MAX_SIDE ? HOMEPAGE_UPLOAD_MAX_SIDE / longest : 1;
  // JPEG, PNG and WebP upload as they are; oversized images are scaled down (a redrawn WebP becomes JPEG,
  // which every browser can encode).
  const redraw = scale < 1 || file.size > SERVER_MAX_BYTES;
  const type = file.type === "image/png" ? "image/png" : file.type === "image/webp" && !redraw ? "image/webp" : "image/jpeg";
  return { redraw, type, width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}
export const uploadFileName = (name: string, type: string) => type === "image/jpeg" ? name.replace(/\.(webp|png)$/iu, ".jpg") : name;

async function prepareHomepageUpload(file: File): Promise<{ blob: Blob; name: string }> {
  if (!(HOMEPAGE_UPLOAD_TYPES as readonly string[]).includes(file.type)) throw new Error("Choose a JPEG, PNG or WebP image.");
  if (file.size > HOMEPAGE_UPLOAD_MAX_INPUT_BYTES) throw new Error("Choose an image smaller than 20 MB.");
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("That image couldn't be read. Try another file."); }
  try {
    const plan = uploadPlan(file, bitmap);
    if (!plan.redraw) return { blob: file, name: file.name };
    const canvas = document.createElement("canvas");
    canvas.width = plan.width; canvas.height = plan.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("That image couldn't be prepared in this browser.");
    if (plan.type === "image/jpeg") { context.fillStyle = "#ffffff"; context.fillRect(0, 0, plan.width, plan.height); }
    context.drawImage(bitmap, 0, 0, plan.width, plan.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, plan.type, 0.88));
    if (!blob) throw new Error("That image couldn't be prepared in this browser.");
    if (blob.size > SERVER_MAX_BYTES) throw new Error("The image is still larger than 5 MB after resizing. Try a smaller file.");
    return { blob, name: uploadFileName(file.name, plan.type) };
  } finally { bitmap.close(); }
}
