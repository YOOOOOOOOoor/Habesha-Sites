import type { Response } from "express";
import { ApiError } from "../errors/apiError.js";
import type { CloudinaryFolder, CloudinaryFormat, CloudinaryImageRef } from "./cloudinary.js";
import type { InspectedWebsiteImage } from "./imageValidation.js";
import type { MediaStorage } from "./mediaStorage.js";

/**
 * Public website images live either in MEDIA_STORAGE (read by storage_key) or on Cloudinary (served by a
 * redirect to its delivery URL). Every table that holds them records which, with these columns.
 */
export interface StoredImageRow {
  provider?: string | null;
  storage_key: string;
  media_type: string;
  cloudinary_public_id?: string | null;
  cloudinary_version?: string | number | null;
  cloudinary_format?: string | null;
}

/** The location columns, for SELECT lists (`alias` is the table alias, if the query uses one). */
export function imageLocationColumns(alias?: string): string {
  const prefix = alias ? `${alias}.` : "";
  return ["provider", "cloudinary_public_id", "cloudinary_version", "cloudinary_format"].map((column) => `${prefix}${column}`).join(",");
}

export function cloudinaryRefOf(row: StoredImageRow): CloudinaryImageRef | undefined {
  if (row.provider !== "cloudinary") return undefined;
  const version = Number(row.cloudinary_version);
  const format = row.cloudinary_format;
  if (!row.cloudinary_public_id || !Number.isSafeInteger(version) || version < 1 || (format !== "jpg" && format !== "png" && format !== "webp")) {
    throw new Error("A Cloudinary image record is incomplete.");
  }
  return { publicId: row.cloudinary_public_id, version, format: format as CloudinaryFormat };
}

export type LoadedImage =
  | { kind: "bytes"; bytes: Buffer; mediaType: string }
  | { kind: "cloudinary"; ref: CloudinaryImageRef; mediaType: string };

function notFound(): ApiError {
  return new ApiError(404, "MEDIA_NOT_FOUND", "The requested image was not found.");
}

function cloudinaryUnavailable(): ApiError {
  return new ApiError(503, "IMAGE_PROVIDER_UNAVAILABLE", "This image is hosted on Cloudinary, which is not configured.");
}

/** Bytes for a storage image, or where Cloudinary holds it. A missing storage file is a 404. */
export async function loadImage(row: StoredImageRow, storage: MediaStorage): Promise<LoadedImage> {
  const ref = cloudinaryRefOf(row);
  if (ref) return { kind: "cloudinary", ref, mediaType: row.media_type };
  try { return { kind: "bytes", bytes: await storage.read(row.storage_key), mediaType: row.media_type }; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw notFound();
    throw error;
  }
}

/** The image's original bytes from either provider (for copying a template image or re-checking it). */
export async function imageBytes(row: StoredImageRow, storage: MediaStorage): Promise<Buffer> {
  const loaded = await loadImage(row, storage);
  if (loaded.kind === "bytes") return loaded.bytes;
  if (!storage.cloudinary) throw cloudinaryUnavailable();
  return storage.cloudinary.fetchOriginal(loaded.ref);
}

/**
 * Sends an image: storage bytes as before, Cloudinary images as a redirect to an f_auto,q_auto delivery URL
 * (`width` is snapped to a fixed list). The redirect carries the same Cache-Control as the bytes would, so
 * access checks such as a website's lifecycle keep applying to every request.
 */
export function sendImage(response: Response, storage: MediaStorage, image: LoadedImage, options: { cacheControl: string; width?: number; contentDisposition?: string }): void {
  if (image.kind === "cloudinary") {
    if (!storage.cloudinary) throw cloudinaryUnavailable();
    response.set("Cache-Control", options.cacheControl).redirect(302, storage.cloudinary.deliveryUrl(image.ref, options.width));
    return;
  }
  response.type(image.mediaType).set("Cache-Control", options.cacheControl).set("X-Content-Type-Options", "nosniff").set("Content-Disposition", options.contentDisposition ?? "inline");
  response.send(image.bytes);
}

/** Reads ?w= for a delivery width (only used for Cloudinary images). */
export function requestedWidth(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^[0-9]{2,4}$/u.test(value)) return undefined;
  return Number(value);
}

export interface StoredImage {
  provider: "storage" | "cloudinary";
  /** `<asset id>.<ext>`: the storage file name, or the Cloudinary asset's name. */
  storageKey: string;
  cloudinary?: CloudinaryImageRef;
}

/** True when new public images go to Cloudinary (IMAGE_UPLOAD_PROVIDER=cloudinary on this storage). */
export function uploadsToCloudinary(storage: MediaStorage): boolean {
  return storage.cloudinary?.uploadsEnabled === true;
}

/**
 * Stores an already validated public image under `assetId`. On Cloudinary the server-chosen folder decides the
 * public_id; nothing from the request is involved.
 */
export async function storeImage(storage: MediaStorage, folder: CloudinaryFolder, assetId: string, bytes: Buffer, image: InspectedWebsiteImage): Promise<StoredImage> {
  const storageKey = `${assetId}.${image.extension}`;
  if (uploadsToCloudinary(storage)) {
    return { provider: "cloudinary", storageKey, cloudinary: await storage.cloudinary!.upload(folder, assetId, bytes, image) };
  }
  await storage.write(storageKey, bytes);
  return { provider: "storage", storageKey };
}

/** Removes a stored image. Used after its record is deleted, and to undo an upload whose record was not saved. */
export async function discardImage(storage: MediaStorage, stored: StoredImage | StoredImageRow): Promise<void> {
  const ref = "storageKey" in stored ? stored.cloudinary : cloudinaryRefOf(stored);
  if (ref) {
    if (!storage.cloudinary) throw cloudinaryUnavailable();
    await storage.cloudinary.destroy(ref);
    return;
  }
  await storage.remove("storageKey" in stored ? stored.storageKey : stored.storage_key);
}

/**
 * Removes an image whose record is already deleted. A Cloudinary failure is logged rather than reported:
 * the record is gone, so the app no longer serves or lists the image.
 */
export async function discardDeletedImage(storage: MediaStorage, stored: StoredImageRow): Promise<void> {
  const ref = cloudinaryRefOf(stored);
  if (!ref) { await storage.remove(stored.storage_key); return; }
  try { await discardImage(storage, stored); }
  catch (error) { console.error(JSON.stringify({ event: "cloudinary_destroy_failed", publicId: ref.publicId, message: error instanceof Error ? error.message : "unknown" })); }
}

/** Values for the location columns of a new row. media_assets keeps its existing 'local' for storage images. */
export function locationValues(stored: StoredImage, storageProviderValue: "local" | "storage"): [string, string | null, number | null, string | null] {
  if (stored.cloudinary) return ["cloudinary", stored.cloudinary.publicId, stored.cloudinary.version, stored.cloudinary.format];
  return [storageProviderValue, null, null, null];
}
