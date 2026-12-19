import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { CloudinarySettings } from "../config/env.js";
import { ApiError } from "../errors/apiError.js";
import type { InspectedWebsiteImage } from "./imageValidation.js";

/**
 * Cloudinary for public website images, over its REST API (no SDK).
 *
 * Uploads are proxied through this API rather than signed for the browser: the API has already checked the
 * user's access, quotas and the image bytes, and it alone chooses the public_id (which fixes the folder),
 * signs the request with the secret and sends the bytes. The browser never sees a signature, so it cannot
 * aim an upload at another customer's folder or a platform folder. The upload response is then checked
 * against Cloudinary's response signature and against what was sent before any record is saved.
 */

export type CloudinaryFormat = "jpg" | "png" | "webp";
export interface CloudinaryImageRef { publicId: string; version: number; format: CloudinaryFormat }

/**
 * Where an image belongs. Each kind maps to one fixed folder; nothing in a request can change it.
 * Customer images never carry account or website ids: website images sit under an opaque per-website key (see
 * cloudinaryFolderKey) and account library images (review photos, which may appear on several of an owner's
 * websites) in one shared folder, so no URL shows which websites share an owner.
 */
export type CloudinaryFolder =
  | { kind: "website"; websiteId: string }
  | { kind: "customer-library" }
  | { kind: "template"; templateId: string }
  | { kind: "homepage" };

export interface CloudinaryImages {
  readonly cloudName: string;
  /** True when IMAGE_UPLOAD_PROVIDER=cloudinary: new public images are uploaded here. */
  readonly uploadsEnabled: boolean;
  upload(folder: CloudinaryFolder, assetId: string, bytes: Buffer, image: InspectedWebsiteImage): Promise<CloudinaryImageRef>;
  destroy(ref: Pick<CloudinaryImageRef, "publicId">): Promise<void>;
  /** The original bytes, for copying a template image into a new website. */
  fetchOriginal(ref: CloudinaryImageRef): Promise<Buffer>;
  /** A signed URL for one of the fixed delivery transformations (works with Strict transformations on). */
  deliveryUrl(ref: CloudinaryImageRef, width?: number): string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const REQUEST_TIMEOUT_MS = 30_000;
/** Widths /media/:assetId?w= may ask for; anything else snaps to the next one up, so transformations stay few. */
export const DELIVERY_WIDTHS = [320, 480, 640, 960, 1280, 1600, 2000] as const;
export const DEFAULT_DELIVERY_WIDTH = 1600;

/**
 * The opaque folder name for a website: an HMAC-SHA256 of the website id under a key derived from the API
 * secret, cut to 128 bits. Image URLs therefore show neither the website id nor its owner, and nobody without
 * the secret can map a key back to a website. Each asset stores its full public_id, so a later change of secret
 * only moves new uploads to a new folder; existing images keep working.
 */
export function cloudinaryFolderKey(websiteId: string, apiSecret: string): string {
  if (!UUID.test(websiteId)) throw new Error("Invalid Cloudinary website id.");
  return createHmac("sha256", `cloudinary-folder-key:${apiSecret}`).update(`website:${websiteId}`).digest("hex").slice(0, 32);
}

function folderPath(folder: CloudinaryFolder, apiSecret: string): string {
  switch (folder.kind) {
    case "website":
      return `sites/${cloudinaryFolderKey(folder.websiteId, apiSecret)}`;
    case "customer-library":
      return "library";
    case "template":
      if (!SEGMENT.test(folder.templateId) || folder.templateId.length > 120) throw new Error("Invalid Cloudinary template folder.");
      return `platform/templates/${folder.templateId}`;
    case "homepage":
      return "platform/homepage";
  }
}

/** The public_id the server assigns to an asset: <prefix>/<folder>/<asset id>. */
export function cloudinaryPublicId(folder: CloudinaryFolder, assetId: string, settings: Pick<CloudinarySettings, "apiSecret" | "folderPrefix">): string {
  if (!UUID.test(assetId)) throw new Error("Invalid Cloudinary asset id.");
  return `${settings.folderPrefix ? `${settings.folderPrefix}/` : ""}${folderPath(folder, settings.apiSecret)}/${assetId}`;
}

/** The fixed delivery transformation for a width. Only these few strings are ever signed. */
export function deliveryTransformation(width: number | undefined): string {
  return `f_auto,q_auto,c_limit,w_${snapDeliveryWidth(width)}`;
}

/**
 * Cloudinary's delivery URL signature ("s--XXXXXXXX--"): the first 8 characters of the URL-safe base64 SHA-1
 * of "<transformation>/<public_id>" followed by the API secret (the version is not signed). With "Strict
 * transformations" on, Cloudinary serves a transformation only from a correctly signed URL.
 */
export function signDeliveryPath(transformation: string, publicId: string, apiSecret: string): string {
  const digest = createHash("sha1").update(`${transformation}/${publicId}${apiSecret}`, "utf8").digest("base64").replace(/\+/gu, "-").replace(/\//gu, "_");
  return `s--${digest.slice(0, 8)}--`;
}

/** Cloudinary's request signature: sorted key=value pairs joined by &, followed by the secret. */
export function signCloudinaryParams(params: Record<string, string>, apiSecret: string, algorithm: "sha1" | "sha256" = "sha1"): string {
  const payload = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join("&");
  return createHash(algorithm).update(payload + apiSecret).digest("hex");
}

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checks the signature Cloudinary puts on an upload response (public_id and version, signed with our secret). */
export function verifyCloudinaryResponseSignature(publicId: string, version: number, signature: unknown, apiSecret: string): boolean {
  if (typeof signature !== "string" || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u.test(signature)) return false;
  const params = { public_id: publicId, version: String(version) };
  return safeEqualHex(signature, signCloudinaryParams(params, apiSecret, "sha1")) || safeEqualHex(signature, signCloudinaryParams(params, apiSecret, "sha256"));
}

export function snapDeliveryWidth(width: number | undefined): number {
  if (width === undefined || !Number.isFinite(width)) return DEFAULT_DELIVERY_WIDTH;
  return DELIVERY_WIDTHS.find((allowed) => allowed >= width) ?? DELIVERY_WIDTHS[DELIVERY_WIDTHS.length - 1]!;
}

function providerUnavailable(cause?: unknown): ApiError {
  return new ApiError(502, "IMAGE_PROVIDER_UNAVAILABLE", "The image could not be stored right now. Try again in a moment.", cause === undefined ? undefined : { cause });
}

interface UploadResponse {
  public_id?: unknown; version?: unknown; signature?: unknown; format?: unknown; resource_type?: unknown;
  type?: unknown; bytes?: unknown; width?: unknown; height?: unknown; error?: { message?: unknown };
}

export function createCloudinaryImages(settings: CloudinarySettings, options: { uploadsEnabled: boolean; fetch?: FetchLike; now?: () => number }): CloudinaryImages {
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? Date.now;
  const apiBase = `https://api.cloudinary.com/v1_1/${encodeURIComponent(settings.cloudName)}/image`;
  const timestamp = () => String(Math.floor(now() / 1000));

  const signedForm = (params: Record<string, string>): FormData => {
    const form = new FormData();
    for (const [key, value] of Object.entries(params)) form.append(key, value);
    form.append("api_key", settings.apiKey);
    form.append("signature", signCloudinaryParams(params, settings.apiSecret));
    return form;
  };

  const images: CloudinaryImages = {
    cloudName: settings.cloudName,
    uploadsEnabled: options.uploadsEnabled,

    async upload(folder, assetId, bytes, image) {
      const publicId = cloudinaryPublicId(folder, assetId, settings);
      const params = {
        allowed_formats: "jpg,png,webp",
        overwrite: "false",
        public_id: publicId,
        timestamp: timestamp(),
        unique_filename: "false",
      };
      const form = signedForm(params);
      form.append("file", new Blob([new Uint8Array(bytes)], { type: image.mediaType }), `${assetId}.${image.extension}`);
      let response: Response;
      let body: UploadResponse;
      try {
        response = await fetchImpl(`${apiBase}/upload`, { method: "POST", body: form, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        body = await response.json() as UploadResponse;
      } catch (error) { throw providerUnavailable(error); }
      if (!response.ok) {
        console.error(JSON.stringify({ event: "cloudinary_upload_failed", status: response.status, message: typeof body.error?.message === "string" ? body.error.message.slice(0, 300) : undefined }));
        throw providerUnavailable();
      }
      const version = typeof body.version === "number" && Number.isSafeInteger(body.version) && body.version > 0 ? body.version : undefined;
      const verified = version !== undefined
        && body.public_id === publicId
        && verifyCloudinaryResponseSignature(publicId, version, body.signature, settings.apiSecret)
        && body.resource_type === "image" && body.type === "upload"
        && body.format === image.extension
        // Width and height may be reported in either orientation for EXIF-rotated photos.
        && ((body.width === image.width && body.height === image.height) || (body.width === image.height && body.height === image.width))
        && body.bytes === bytes.length;
      if (!verified) {
        // Never keep an asset the response does not vouch for; it is removed if it exists at the expected id.
        console.error(JSON.stringify({ event: "cloudinary_upload_unverified", publicIdMatches: body.public_id === publicId }));
        await images.destroy({ publicId }).catch(() => undefined);
        throw providerUnavailable();
      }
      return { publicId, version: version!, format: image.extension };
    },

    async destroy(ref) {
      const params = { invalidate: "true", public_id: ref.publicId, timestamp: timestamp() };
      let response: Response;
      let body: { result?: unknown };
      try {
        response = await fetchImpl(`${apiBase}/destroy`, { method: "POST", body: signedForm(params), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        body = await response.json() as { result?: unknown };
      } catch (error) { throw providerUnavailable(error); }
      if (!response.ok || (body.result !== "ok" && body.result !== "not found")) throw providerUnavailable();
    },

    async fetchOriginal(ref) {
      let response: Response;
      try { response = await fetchImpl(`https://res.cloudinary.com/${encodeURIComponent(settings.cloudName)}/image/upload/v${ref.version}/${ref.publicId}.${ref.format}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }); }
      catch (error) { throw providerUnavailable(error); }
      if (!response.ok) throw providerUnavailable();
      return Buffer.from(await response.arrayBuffer());
    },

    deliveryUrl(ref, width) {
      const transformation = deliveryTransformation(width);
      return `https://res.cloudinary.com/${encodeURIComponent(settings.cloudName)}/image/upload/${signDeliveryPath(transformation, ref.publicId, settings.apiSecret)}/${transformation}/v${ref.version}/${ref.publicId}`;
    },
  };
  return images;
}
