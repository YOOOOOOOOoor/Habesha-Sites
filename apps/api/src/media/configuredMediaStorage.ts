import { resolve } from "node:path";
import { env, type ImageHostingSettings, type MediaStorageSettings } from "../config/env.js";
import { createCloudinaryImages, type CloudinaryImages } from "./cloudinary.js";
import { createLocalMediaStorage, type MediaStorage } from "./mediaStorage.js";
import { createS3Client, createS3MediaStorage, type S3MediaClient } from "./s3MediaStorage.js";

/**
 * Media is kept in three separate namespaces. Locally they are MEDIA_STORAGE_DIR
 * and two subfolders; in a bucket each has its own key prefix.
 */
export type MediaNamespace = "media" | "template-defaults" | "payment-receipts";

export const MEDIA_NAMESPACES: readonly MediaNamespace[] = ["media", "template-defaults", "payment-receipts"];

/** Local subfolder for a namespace ("" for the root media namespace). */
export function localNamespaceDirectory(rootDirectory: string, namespace: MediaNamespace): string {
  return namespace === "media" ? resolve(rootDirectory) : resolve(rootDirectory, namespace);
}

/** Bucket key prefix for a namespace, under the configured S3_KEY_PREFIX. */
export function s3NamespacePrefix(keyPrefix: string, namespace: MediaNamespace): string {
  return `${keyPrefix}${namespace}/`;
}

let sharedS3Client: S3MediaClient | undefined;

function s3ClientFor(settings: Extract<MediaStorageSettings, { driver: "s3" }>): S3MediaClient {
  sharedS3Client ??= createS3Client(settings);
  return sharedS3Client;
}

export function createMediaStorageFromSettings(
  namespace: MediaNamespace,
  settings: MediaStorageSettings,
  localRootDirectory: string,
  client?: S3MediaClient,
): MediaStorage {
  if (settings.driver === "local") return createLocalMediaStorage(localNamespaceDirectory(localRootDirectory, namespace));
  return createS3MediaStorage({
    client: client ?? s3ClientFor(settings),
    bucket: settings.bucket,
    keyPrefix: s3NamespacePrefix(settings.keyPrefix, namespace),
  });
}

/** Namespaces holding public website images, which may use Cloudinary. payment-receipts is never one of them. */
export const PUBLIC_IMAGE_NAMESPACES: readonly MediaNamespace[] = ["media", "template-defaults"];

let sharedCloudinary: CloudinaryImages | undefined;

/** Adds Cloudinary (IMAGE_UPLOAD_PROVIDER / CLOUDINARY_*) to a public image namespace; others are returned as they are. */
export function withImageHosting(namespace: MediaNamespace, storage: MediaStorage, settings: ImageHostingSettings, cloudinary?: CloudinaryImages): MediaStorage {
  if (!PUBLIC_IMAGE_NAMESPACES.includes(namespace)) return storage;
  const images = cloudinary ?? (settings.cloudinary ? createCloudinaryImages(settings.cloudinary, { uploadsEnabled: settings.uploadProvider === "cloudinary" }) : undefined);
  if (!images) return storage;
  return { write: storage.write.bind(storage), read: storage.read.bind(storage), remove: storage.remove.bind(storage), cloudinary: images };
}

/** The storage provider selected by MEDIA_STORAGE_DRIVER for one namespace, with Cloudinary for public images when configured. */
export function createConfiguredMediaStorage(namespace: MediaNamespace): MediaStorage {
  const storage = createMediaStorageFromSettings(namespace, env.MEDIA_STORAGE, env.MEDIA_STORAGE_DIR);
  const hosting = env.IMAGE_HOSTING;
  if (hosting.cloudinary) sharedCloudinary ??= createCloudinaryImages(hosting.cloudinary, { uploadsEnabled: hosting.uploadProvider === "cloudinary" });
  return withImageHosting(namespace, storage, hosting, sharedCloudinary);
}
